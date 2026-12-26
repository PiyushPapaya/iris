import { buildScript, DOT_MS, estimate, LEAD_MS, lengthOf } from '../../engine/script'
import { REC_FORMAT, type Mark, type RecCommand, type RecFrame, type RecorderView, type Recording, type Step } from '../../shared/recording'
import type { Core } from '../core'
import type { DisplayMap } from '../win32/coords'
import type { RecordingFiles } from './files'

export type Sound = 'start' | 'cue' | 'end'
export interface RecorderHost {
  sound(s: Sound): void
  /** Shows or removes the window with the dots. */
  target(display: number | null): void
  /** Called when other models or rates are needed. */
  changed(): void
  /** Pixels per centimetre of the main display, in DIP. Windows only tells it for that one. */
  pxPerCm(d: DisplayMap): number
}

const HANDS_SEEN = 0.7
const FACE_SEEN = 0.7

/** Leads through the script one step at a time. Nothing starts or moves on without the user. */
export class Recorder {
  private steps: Step[] = []
  private index = 0
  private phase: RecorderView['phase'] = 'ready'
  private since = 0
  private frames: Recording['frames'] = []
  private marks: Mark[] = []
  private problem: string | null = null
  /** The dot being recorded, or null while waiting for the key. */
  private dotSince: number | null = null
  private at = 0
  private done = new Set<string>()
  private shown = ''
  camera = ''

  constructor(private readonly core: Core, private readonly files: RecordingFiles, private readonly host: RecorderHost) {}

  get active(): boolean {
    return this.core.state.recorder !== null
  }
  get step(): Step | null {
    return this.steps[this.index] ?? null
  }

  private build(): void {
    const { displays, settings, state } = this.core
    const trained = settings.lips.commands.filter((c) => (state.lipStats.counts[c.id] ?? 0) >= 3)
    this.steps = buildScript(displays.map((d, i) => ({ id: d.id, dip: d.dip, scale: d.scale, primary: i === 0, pxPerCm: this.host.pxPerCm(d) })), trained.length > 0 ? trained : settings.lips.commands)
  }

  /** Displays were plugged in or out. */
  displaysChanged(): void {
    if (!this.active) return
    const id = this.step?.id
    this.reset()
    this.build()
    this.index = Math.max(0, this.steps.findIndex((s) => s.id === id))
    this.publish()
  }

  run(c: RecCommand): void {
    if (c === 'delete') {
      this.files.clear()
      this.done.clear()
      if (!this.active) return
      this.reset()
      this.index = 0
      return this.publish()
    }
    if (c === 'open') {
      if (this.active) return
      this.done = this.files.done()
      this.build()
      const next = this.steps.findIndex((s) => !this.done.has(s.id))
      this.index = next < 0 ? this.steps.length : next
      this.reset()
      this.publish()
      return this.host.changed()
    }
    if (!this.active) return
    if (c === 'close') return this.close()
    if (c === 'go' && this.phase === 'ready' && this.step) this.begin()
    else if (c === 'again' && this.phase === 'saved') this.begin()
    else if (c === 'stop' && (this.phase === 'lead' || this.phase === 'recording')) this.reset()
    else if ((c === 'next' || c === 'back') && (this.phase === 'ready' || this.phase === 'saved')) this.move(c === 'next' ? 1 : -1)
    else if (c === 'dot') this.press()
    else if (c === 'undo') this.undo()
    this.publish()
  }

  goTo(id: string): void {
    const i = this.steps.findIndex((s) => s.id === id)
    if (!this.active || i < 0 || this.phase === 'lead' || this.phase === 'recording') return
    this.index = i
    this.reset()
    this.publish()
    this.host.changed()
  }

  close(): void {
    if (!this.active) return
    this.reset()
    this.core.state.recorder = null
    this.core.changed()
    this.host.changed()
  }

  private reset(): void {
    this.phase = 'ready'
    this.problem = null
    this.frames = []
    this.marks = []
    this.dotSince = null
    this.at = 0
    this.host.target(null)
  }
  private move(by: number): void {
    this.index = Math.max(0, Math.min(this.steps.length, this.index + by))
    this.reset()
    this.host.changed()
  }

  private begin(): void {
    this.reset()
    if (this.core.state.camera !== 'on') {
      this.problem = 'The camera is not ready. Wait a moment and try again.'
      return
    }
    this.since = this.core.now()
    if (this.step!.kind === 'dots') {
      this.phase = 'recording'
      this.host.target(this.step!.display!.id)
    } else this.phase = 'lead'
  }

  private press(): void {
    if (this.step?.kind !== 'dots' || this.phase !== 'recording' || this.dotSince !== null) return
    this.dotSince = this.core.now()
    this.marks.push({ t: this.dotSince, index: this.at, label: 'dot' })
  }
  private undo(): void {
    if (this.step?.kind !== 'dots' || this.phase !== 'recording' || this.dotSince !== null || this.at === 0) return
    this.at--
    this.marks.pop()
  }

  onFrame(f: RecFrame): void {
    if (this.phase !== 'recording' || f.at < this.since) return
    // Between two dots nobody knows where the eyes are.
    if (this.step!.kind === 'dots' && this.dotSince === null) return
    const { room, spot } = this.core.live
    this.frames.push({ ...f, idle: this.core.idleMs(), ...(f.sight ? { room: { display: spot?.id ?? null, place: room.place, phone: room.phone } } : {}) })
  }

  tick(): void {
    const step = this.step
    if (!step || this.phase === 'ready' || this.phase === 'saved') return
    const now = this.core.now()
    if (this.phase === 'lead') {
      if (now - this.since >= LEAD_MS) {
        this.phase = 'recording'
        this.since = now
        this.host.sound('start')
      }
    } else if (step.kind === 'dots') {
      if (this.dotSince !== null && now - this.dotSince >= DOT_MS) {
        this.dotSince = null
        if (++this.at >= step.dots.length) this.finish(step, now)
      }
    } else {
      this.cue(step, now)
      if (now - this.since >= lengthOf(step)) this.finish(step, now)
    }
    this.publish()
  }

  private cue(step: Step, now: number): void {
    let end = 0
    for (const [i, c] of step.cues.entries()) {
      if (this.marks.length === i && now - this.since >= end) {
        this.marks.push({ t: now, index: i, label: c.label })
        if (i > 0) this.host.sound('cue')
      }
      end += c.ms
    }
  }

  private finish(step: Step, now: number): void {
    this.host.sound('end')
    this.host.target(null)
    this.phase = 'saved'
    if (this.frames.length < 5) {
      this.problem = 'No signals arrived from the camera, so nothing was saved.'
      return
    }
    this.problem = this.check(step)
    this.files.save({ format: REC_FORMAT, places: this.core.state.room.places.map(({ id, name }) => ({ id, name })), step, startedAt: this.since, endedAt: now, camera: this.camera, commands: this.core.settings.lips.commands.map(({ id, label }) => ({ id, label })), marks: this.marks, frames: this.frames })
    this.done.add(step.id)
    this.frames = []
  }

  /** A step that Iris could hardly see is still kept, but the user hears about it. */
  private check(step: Step): string | null {
    if (step.needs === 'face') {
      const looked = this.frames.filter((f) => f.face !== undefined)
      const seen = looked.filter((f) => f.face && f.face.confidence > 0.5).length / Math.max(1, looked.length)
      if (seen < FACE_SEEN) return `Your eyes were only visible ${Math.round(seen * 100)} % of the time. Better light or a different seat may help. Repeat it if you can.`
    }
    if (step.needs === 'hands') {
      const hit = this.marks.filter((m, i) => this.frames.some((f) => f.hands?.length && f.t >= m.t && f.t < (this.marks[i + 1]?.t ?? Infinity))).length
      if (hit < this.marks.length * HANDS_SEEN) return `Your hand was found in ${hit} of ${this.marks.length} tries. Keep it if you did all of them: that is what has to get better. Repeat it if you missed some.`
    }
    return null
  }

  private publish(): void {
    const step = this.step
    const now = this.core.now()
    const ran = now - this.since
    const rec = this.phase === 'recording'
    const last = this.marks.at(-1)
    const view: RecorderView = {
      steps: this.steps.map((s) => ({ id: s.id, group: s.group, title: s.title, done: this.done.has(s.id) })),
      index: this.index, step: step && { id: step.id, group: step.group, title: step.title, how: step.how, kind: step.kind }, phase: this.phase,
      progress: !step || !rec ? 0 : step.kind === 'dots' ? this.at / step.dots.length : Math.min(1, ran / lengthOf(step)),
      lead: this.phase === 'lead' ? Math.max(1, Math.ceil((LEAD_MS - ran) / 1000)) : 0,
      cue: step?.kind === 'cues' && rec && last ? { text: step.cues[last.index]!.text, index: last.index, total: step.cues.length } : null,
      dot: step?.kind === 'dots' && rec ? { display: step.display!.id, x: step.dots[this.at]![0], y: step.dots[this.at]![1], recording: this.dotSince !== null } : null,
      problem: this.problem,
      minutesLeft: Math.ceil(this.steps.filter((s) => !this.done.has(s.id)).reduce((n, s) => n + estimate(s), 0) / 60_000)
    }
    const json = JSON.stringify(view)
    if (json === this.shown && this.active) return
    this.shown = json
    this.core.state.recorder = view
    this.core.changed()
  }
}
