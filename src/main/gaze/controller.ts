import { calibrate, DriftWatch, GazeModel, robustMean, type GazeProfile, type ScreenDot } from '../../engine/gaze'
import { OneEuro } from '../../engine/oneEuro'
import type { Point, Rect, VisionFrame } from '../../shared/signals'
import type { CalibrationView } from '../../shared/state'
import type { Core } from '../core'
import type { WindowInfo } from '../guard/rules'
import type { Store } from '../store'
import { rectToDip, toDip, toPhysical } from '../win32/coords'

type ZoneName = 'tablet' | 'paper' | 'phone'
const SETTLE_MS = 550
const RECORD_MS = 850
const ZONE_READY_MS = 3000
const ZONE_RECORD_MS = 3000
const GRID = [0.06, 0.5, 0.94]

interface Run {
  kind: 'full' | 'touchup'
  name: string
  screen: Rect
  steps: ({ type: 'dot'; at: Point; check: boolean } | { type: 'zone'; zone: ZoneName })[]
  index: number
  since: number
  rows: number[][]
  dots: ScreenDot[]
  checks: ScreenDot[]
  zones: { zone: ZoneName; rows: number[][] }[]
}

/** Finds the window the eyes point at. Never clicks, types or closes anything. */
export class GazeController {
  private model: GazeModel | null = null
  private profiles: GazeProfile[]
  private fx = new OneEuro(0.7, 0.004)
  private fy = new OneEuro(0.7, 0.004)
  private drift = new DriftWatch()
  private candidate: { hwnd: number; since: number } | null = null
  private lost = 0
  private run: Run | null = null
  private last: { f: number[]; at: number } | null = null
  private scrollSince: number | null = null
  highlight: WindowInfo | null = null

  constructor(
    private readonly core: Core,
    private readonly store: Store,
    private readonly dragging: () => boolean,
    private readonly pxPerCm: () => number,
    private readonly calibrating: (on: boolean) => void
  ) {
    this.profiles = store.gaze()
    this.use(core.settings.gaze.profile)
  }

  private use(id: string): void {
    const p = this.profiles.find((x) => x.id === id) ?? this.profiles.at(-1)
    this.model = p ? new GazeModel(p) : null
    this.drift.reset()
    this.publish()
  }
  useProfile(id: string): void {
    this.use(id)
    this.core.settings.gaze.profile = id
  }
  removeProfile(id: string): void {
    this.profiles = this.profiles.filter((p) => p.id !== id)
    this.store.saveGaze(this.profiles)
    this.use(this.core.settings.gaze.profile)
  }
  /** Used by the simulator. */
  install(p: GazeProfile): void {
    this.profiles = [p]
    this.use(p.id)
  }

  private publish(): void {
    const p = this.model?.profile
    this.core.state.gaze = {
      calibrated: p !== undefined, errorCm: p?.errorCm ?? null, touchUp: p ? this.drift.needsTouchUp(p.errorCm) : false,
      profiles: this.profiles.map(({ id, name, errorCm }) => ({ id, name, errorCm })), zones: p?.zones.map((z) => z.zone) ?? []
    }
    this.core.changed()
  }

  get active(): boolean {
    const s = this.core.state
    return this.core.settings.features.gaze && !s.paused && !s.suspended && !s.recorder && !this.run && this.model !== null
  }

  // Calibration -------------------------------------------------------------

  start(kind: 'full' | 'touchup', zones: ZoneName[], name: string): void {
    const d = this.core.displays[0]
    if (!d || (kind === 'touchup' && !this.model)) return
    const at = (x: number, y: number): Point => ({ x: Math.round(d.dip.x + x * d.dip.width), y: Math.round(d.dip.y + y * d.dip.height) })
    const full = GRID.flatMap((y, r) => (r % 2 ? [...GRID].reverse() : GRID).map((x) => ({ type: 'dot' as const, at: at(x, y), check: false })))
    const check = [[0.28, 0.3], [0.72, 0.28], [0.5, 0.55], [0.76, 0.74], [0.24, 0.72]].map(([x, y]) => ({ type: 'dot' as const, at: at(x!, y!), check: true }))
    const touch = [[0.12, 0.15], [0.88, 0.15], [0.88, 0.85], [0.12, 0.85]].map(([x, y]) => ({ type: 'dot' as const, at: at(x!, y!), check: false }))
    this.run = {
      kind, name: name.trim() || 'Desk', screen: d.dip, index: 0, since: this.core.now(), rows: [], dots: [], checks: [], zones: [],
      steps: kind === 'full' ? [...full, ...check, ...zones.map((zone) => ({ type: 'zone' as const, zone }))] : touch
    }
    this.clear()
    this.calibrating(true)
    this.show()
  }

  cancel(): void {
    this.run = null
    this.core.state.calibration = null
    this.calibrating(false)
    this.core.changed()
  }

  private show(): void {
    const r = this.run!
    const step = r.steps[r.index]!
    const ran = this.core.now() - r.since
    let view: CalibrationView['step']
    let progress: number
    if (step.type === 'dot') {
      const dots = r.steps.filter((s) => s.type === 'dot').length
      view = { type: 'dot', at: { x: step.at.x - r.screen.x, y: step.at.y - r.screen.y }, index: r.index, total: dots, check: step.check }
      progress = Math.min(1, Math.max(0, (ran - SETTLE_MS) / RECORD_MS))
    } else {
      const recording = ran >= ZONE_READY_MS
      view = { type: 'zone', zone: step.zone, phase: recording ? 'recording' : 'ready' }
      progress = recording ? Math.min(1, (ran - ZONE_READY_MS) / ZONE_RECORD_MS) : ran / ZONE_READY_MS
    }
    this.core.state.calibration = { kind: r.kind, step: view, progress }
    this.core.changed()
  }

  private advance(): void {
    const r = this.run!
    const step = r.steps[r.index]!
    if (step.type === 'dot') (step.check ? r.checks : r.dots).push({ target: step.at, rows: r.rows })
    else r.zones.push({ zone: step.zone, rows: r.rows })
    r.rows = []
    r.index++
    r.since = this.core.now()
    if (r.index < r.steps.length) return this.show()
    this.finish(r)
  }

  private finish(r: Run): void {
    this.run = null
    try {
      let profile: GazeProfile
      if (r.kind === 'touchup') {
        profile = this.model!.profile
        const seen = r.dots.filter((d) => d.rows.length >= 3)
        if (seen.length < 3) throw new Error('Your eyes were not visible enough. Check the light and try again.')
        profile.clicks = [...profile.clicks.slice(-20), ...seen.map((d) => ({ f: robustMean(d.rows), target: d.target, weight: 4 }))]
      } else {
        profile = calibrate({ id: `g${this.core.now()}`, name: r.name, now: this.core.now(), screen: r.screen, pxPerCm: this.pxPerCm(), dots: r.dots, validation: r.checks, zones: r.zones })
        this.profiles = [...this.profiles.filter((p) => p.name !== r.name), profile]
      }
      this.store.saveGaze(this.profiles)
      this.useProfile(profile.id)
      this.core.state.calibration = { kind: r.kind, step: { type: 'done', errorCm: profile.errorCm }, progress: 1 }
    } catch (e) {
      this.core.state.calibration = { kind: r.kind, step: { type: 'failed', message: e instanceof Error ? e.message : String(e) }, progress: 0 }
    }
    this.core.changed()
  }

  /** Keeps the calibration moving even if the face is lost. */
  tick(): void {
    const r = this.run
    if (r) {
      const step = r.steps[r.index]!
      const len = step.type === 'dot' ? SETTLE_MS + RECORD_MS : ZONE_READY_MS + ZONE_RECORD_MS
      if (this.core.now() - r.since >= len) this.advance()
      else this.show()
    }
    if (this.last && this.core.now() - this.last.at > 1000 && this.highlight) this.clear()
  }

  // Live --------------------------------------------------------------------

  onFrame(f: VisionFrame): void {
    if (f.face === undefined) return
    const now = this.core.now()
    const live = this.core.live
    const face = f.face
    const usable = face !== null && face.confidence > 0.5 && f.light > 0.06
    if (!usable) {
      live.gaze = null
      live.look = null
      live.zone = null
      return
    }
    live.look = { x: clamp((face.gaze[4]! + face.gaze[6]!) / 1.4 + face.gaze[8]! * 1.2), y: clamp((face.gaze[5]! + face.gaze[7]!) / 1.2 + face.gaze[9]! * 1.2) }
    if (face.blink > 0.5) {
      // Eyes closed for longer than a blink look at nothing.
      if (this.last && now - this.last.at > 1500) live.zone = this.model ? 'none' : null
      return
    }
    this.last = { f: face.gaze, at: now }

    const r = this.run
    if (r) {
      const step = r.steps[r.index]!
      const ran = now - r.since
      if (ran >= (step.type === 'dot' ? SETTLE_MS : ZONE_READY_MS)) r.rows.push(face.gaze)
      return
    }
    if (!this.model) return
    const raw = this.model.predict(face.gaze)
    const p = { x: this.fx.filter(raw.x, now), y: this.fy.filter(raw.y, now) }
    live.gaze = p
    live.zone = this.model.zone(face.gaze, raw)
    if (this.active) this.aim(p, now)
  }

  private aim(p: Point, now: number): void {
    const front = this.core.front
    if (live(this.core) !== 'laptop' || front?.maximized) return this.clear()
    const at = toPhysical(this.core.displays, p)
    const w = this.core.windows.find((x) => x.visible > 0 && x.state !== 'minimized' && at.x >= x.rect.x && at.y >= x.rect.y && at.x < x.rect.x + x.rect.width && at.y < x.rect.y + x.rect.height)
    if (this.core.settings.gaze.readingScroll) this.read(w ?? null, at, now)
    if (!w || w.hwnd === front?.hwnd || w.maximized) {
      // A short glance back does not drop the target.
      this.lost ||= now
      if (now - this.lost > 200) this.clear()
      return
    }
    this.lost = 0
    if (this.candidate?.hwnd !== w.hwnd) {
      this.candidate = { hwnd: w.hwnd, since: now }
      this.highlight = null
    }
    if (now - this.candidate.since < this.core.settings.gaze.dwellMs) return
    this.highlight = w
    if (this.core.settings.gaze.autoFocus && now - this.core.lastKey > 1500 && !this.dragging()) {
      this.core.actuator.focus(w.hwnd)
      this.clear()
    }
  }

  private read(w: WindowInfo | null, at: Point, now: number): void {
    const low = w && w.hwnd === this.core.front?.hwnd && at.y > w.rect.y + w.rect.height * 0.88
    if (!low || now - this.core.lastPhysical < 1000) {
      this.scrollSince = null
      return
    }
    this.scrollSince ??= now
    if (now - this.scrollSince > 800) this.core.actuator.wheel(-16)
  }

  clear(): void {
    this.candidate = null
    this.highlight = null
    this.lost = 0
  }

  /** A pinch confirms the highlighted window. Returns where the cursor should go, in physical pixels. */
  confirm(): Point | null {
    const w = this.highlight
    if (!w || !this.active || this.core.now() - this.core.lastKey < 1500) return null
    this.clear()
    if (!this.core.actuator.focus(w.hwnd)) {
      this.core.hint('Windows did not let this window come forward')
      return null
    }
    const g = this.core.live.gaze ? toPhysical(this.core.displays, this.core.live.gaze) : { x: w.rect.x + w.rect.width / 2, y: w.rect.y + w.rect.height / 2 }
    const m = 24
    return { x: Math.round(Math.min(w.rect.x + w.rect.width - m, Math.max(w.rect.x + m, g.x))), y: Math.round(Math.min(w.rect.y + w.rect.height - m, Math.max(w.rect.y + m, g.y))) }
  }

  /** The window under the eyes, for spoken commands such as "minimize". */
  get lookedAt(): number | null {
    return this.active ? (this.highlight?.hwnd ?? null) : null
  }

  /** Real clicks show where the user looks. */
  onClick(physical: Point): void {
    const now = this.core.now()
    if (!this.model || !this.last || now - this.last.at > 150 || this.run || !this.core.settings.gaze.learnFromClicks) return
    const at = toDip(this.core.displays, physical)
    const s = this.model.profile.screen
    if (at.x < s.x || at.y < s.y || at.x > s.x + s.width || at.y > s.y + s.height) return
    const p = this.model.predict(this.last.f)
    const before = this.core.state.gaze.touchUp
    this.drift.add(Math.hypot(p.x - at.x, p.y - at.y) / this.model.profile.pxPerCm)
    if (this.model.learn(this.last.f, at) && this.model.profile.clicks.length % 10 === 0) this.store.saveGaze(this.profiles)
    if (this.drift.needsTouchUp(this.model.profile.errorCm) !== before) this.publish()
  }

  frameRect(): Rect | null {
    return this.highlight ? rectToDip(this.core.displays, this.highlight.rect) : null
  }
}

const clamp = (v: number) => Math.max(-1, Math.min(1, v))
const live = (c: Core) => c.live.zone
