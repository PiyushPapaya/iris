import { arrangement, buildSurface, DriftWatch, GazeModel, robustMean, Steady, type GazeProfile, type GazeResult, type Spot, type Surface } from '../../engine/gaze'
import type { DeviceKind } from '../../shared/settings'
import type { Point, Rect, VisionFrame, Zone } from '../../shared/signals'
import type { CalibrationView, SurfaceView } from '../../shared/state'
import type { Core } from '../core'
import type { WindowInfo } from '../guard/rules'
import type { Store } from '../store'
import { displayAt, rectToDip, toDip, toPhysical, type DisplayMap } from '../win32/coords'

/** The eyes stay on a dot for a moment after the key press. */
const RECORD_MS = 800
const FEWEST = 5
const FIT: [number, number][] = [[0.05, 0.06], [0.5, 0.06], [0.95, 0.06], [0.95, 0.5], [0.5, 0.5], [0.05, 0.5], [0.05, 0.94], [0.5, 0.94], [0.95, 0.94], [0.73, 0.72], [0.27, 0.72], [0.27, 0.28], [0.73, 0.28]]
const CHECK: [number, number][] = [[0.5, 0.28], [0.84, 0.36], [0.62, 0.62], [0.36, 0.86], [0.14, 0.62]]
const TOUCH: [number, number][] = [[0.12, 0.15], [0.88, 0.15], [0.5, 0.5], [0.88, 0.85], [0.12, 0.85]]
/** A tablet or a sheet of paper shows no dots, so its corners and its middle do the job. */
const CORNERS: [number, number][] = [[0, 0], [1, 0], [0.5, 0.5], [1, 1], [0, 1]]
/** Usual sizes in centimetres. */
const SIZE: Record<DeviceKind, [number, number]> = { tablet: [25, 18], paper: [21, 30], phone: [7, 15] }

interface Item { id: string; kind: Surface['kind']; name: string; rect: Rect; pxPerCm: number; display: DisplayMap | null }
interface Step { item: number; at: [number, number] | null; check: boolean }
interface Run {
  kind: 'full' | 'touchup'
  items: Item[]
  steps: Step[]
  index: number
  /** Set while the eyes are being recorded. */
  since: number | null
  rows: number[][]
  /** What each step recorded, so going back simply drops the last ones. */
  spots: (Spot | null)[]
  problem: string | null
  over: CalibrationView['step'] | null
}

/** Finds out what the eyes point at, on every display and beside them. Never clicks, types or closes anything. */
export class GazeController {
  private model: GazeModel | null = null
  private profiles: GazeProfile[]
  private steady = new Steady()
  private scores: number[] | null = null
  private drift = new DriftWatch()
  private candidate: { hwnd: number; since: number } | null = null
  private lost = 0
  private run: Run | null = null
  private last: { f: number[]; at: number } | null = null
  private scrollSince: number | null = null
  private learned = 0
  /** The latest place, also when it is not on a display. */
  private spot: { r: GazeResult; at: number } | null = null
  highlight: WindowInfo | null = null

  constructor(
    private readonly core: Core,
    private readonly store: Store,
    private readonly dragging: () => boolean,
    /** DIP per centimetre of a display. */
    private readonly pxPerCm: (d: DisplayMap) => number,
    /** Shows the calibration page on this display, or closes it. */
    private readonly page: (d: DisplayMap | null) => void
  ) {
    this.profiles = store.gaze()
    this.arrange()
  }

  /** Picks the calibration that belongs to the connected displays. */
  arrange(): void {
    if (this.run) this.cancel()
    const key = arrangement(this.core.displays.map((d) => d.dip))
    const p = this.profiles.find((x) => x.displays === key)
    this.model = p && p.surfaces.length > 0 ? new GazeModel(p) : null
    this.drift.reset()
    this.forget()
    this.publish()
  }
  private forget(): void {
    this.steady.reset()
    this.scores = null
    this.spot = null
  }
  /** Used by the simulator. */
  install(p: GazeProfile): void {
    this.profiles = [p]
    this.arrange()
  }
  remove(id: string): void {
    const p = this.model?.profile
    if (!p) return
    p.surfaces = p.surfaces.filter((s) => s.id !== id)
    this.store.saveGaze(this.profiles)
    this.arrange()
  }

  /** Everything that can be looked at: the connected displays and the devices of the setup page. */
  private items(): Item[] {
    const { displays, settings } = this.core
    return [
      ...displays.map((d, i): Item => ({ id: displayId(d), kind: 'display', name: displays.length > 1 ? `Display ${i + 1}` : 'Your display', rect: d.dip, pxPerCm: this.pxPerCm(d), display: d })),
      ...settings.gaze.devices.map((d): Item => ({ id: d.id, kind: d.kind, name: d.name, rect: { x: 0, y: 0, width: SIZE[d.kind][0], height: SIZE[d.kind][1] }, pxPerCm: 1, display: null }))
    ]
  }

  publish(): void {
    const p = this.model?.profile
    const shown = p?.surfaces.filter((s) => s.kind === 'display') ?? []
    const errorCm = shown.length ? shown.reduce((n, s) => n + s.errorCm, 0) / shown.length : null
    this.core.state.gaze = {
      calibrated: p !== undefined, errorCm, touchUp: errorCm !== null && this.drift.needsTouchUp(errorCm),
      surfaces: this.items().map((i): SurfaceView => {
        const device = this.core.settings.gaze.devices.find((d) => d.id === i.id)
        return { id: i.id, kind: i.kind, name: i.name, rect: i.display ? i.rect : { x: device!.x, y: device!.y, width: i.rect.width * 40, height: i.rect.height * 40 }, errorCm: p?.surfaces.find((s) => s.id === i.id)?.errorCm ?? null, distraction: this.core.settings.gaze.distractions.includes(i.id) }
      })
    }
    this.core.changed()
  }

  get active(): boolean {
    const s = this.core.state
    return this.core.settings.features.gaze && !s.paused && !s.suspended && !s.recorder && !this.run && this.model !== null
  }

  // Calibration -------------------------------------------------------------

  start(kind: 'full' | 'touchup', ids: string[]): void {
    const known = this.model?.profile.surfaces.map((s) => s.id) ?? []
    const items = this.items().filter((i) => (kind === 'full' ? ids.includes(i.id) : i.kind === 'display' && known.includes(i.id)))
    if (items.length === 0) return
    const dots = (list: [number, number][], item: number, check = false) => list.map((at): Step => ({ item, at, check }))
    const steps = items.flatMap((it, i) => [{ item: i, at: null, check: false }, ...(kind === 'touchup' ? dots(TOUCH, i) : it.display ? [...dots(FIT, i), ...dots(CHECK, i, true)] : dots(CORNERS, i))])
    this.run = { kind, items, steps, index: 0, since: null, rows: [], spots: [], problem: null, over: null }
    this.clear()
    this.forget()
    this.show()
  }

  cancel(): void {
    this.run = null
    this.core.state.calibration = null
    this.page(null)
    this.core.changed()
  }

  /** Nothing moves on by itself: every step waits for the person. */
  step(c: 'next' | 'back' | 'stop'): void {
    const r = this.run
    if (!r) return
    if (r.over) return void (c !== 'back' && this.cancel())
    if (c === 'stop') return this.finish()
    if (r.since !== null) return
    if (c === 'back') {
      if (r.index === 0) return
      r.index--
      r.spots.length = r.index
      r.problem = null
    } else if (r.steps[r.index]!.at === null) {
      r.spots[r.index] = null
      r.index++
    } else {
      r.since = this.core.now()
      r.rows = []
      r.problem = null
    }
    this.show()
  }

  private show(): void {
    const r = this.run!
    const step = r.steps[r.index]
    const item = r.items[step?.item ?? 0]!
    const mine = r.steps.filter((s) => s.item === step?.item && s.at)
    const [x, y] = step?.at ?? [0, 0]
    this.core.state.calibration = {
      kind: r.kind, name: item.name, surface: item.kind,
      step: r.over ?? (step!.at === null ? { type: 'intro', index: step!.item, total: r.items.length } : {
        type: 'dot', at: { x, y }, index: mine.indexOf(step!), total: mine.length, recording: r.since !== null
      }),
      progress: r.since === null ? 0 : Math.min(1, (this.core.now() - r.since) / RECORD_MS), problem: r.problem
    }
    // The result appears where the last dot was.
    if (!r.over) this.page(item.display ?? this.core.displays[0]!)
    this.core.changed()
  }

  private record(): void {
    const r = this.run!
    const step = r.steps[r.index]!
    const { rect } = r.items[step.item]!
    r.since = null
    if (r.rows.length < FEWEST) r.problem = this.core.live.light < 0.08 ? 'Too dark to see your eyes. Turn on a light and try this one again.' : 'Your eyes were not visible. Look at the camera side, then try this one again.'
    else {
      r.spots[r.index] = { target: { x: rect.x + step.at![0] * rect.width, y: rect.y + step.at![1] * rect.height }, rows: r.rows }
      r.index++
    }
    if (r.index >= r.steps.length) this.finish()
    else this.show()
  }

  /** Also after a stop: every display or device that was finished is kept. */
  private finish(): void {
    const r = this.run!
    const key = arrangement(this.core.displays.map((d) => d.dip))
    try {
      const of = (item: number, check: boolean) => r.steps.flatMap((s, i) => (s.item === item && s.check === check && r.spots[i] ? [r.spots[i]!] : []))
      const whole = r.items.filter((_, i) => r.steps.every((s, k) => s.item !== i || s.at === null || r.spots[k]))
      if (whole.length === 0) return this.cancel()
      const profile: GazeProfile = this.profiles.find((p) => p.displays === key) ?? { id: `g${this.core.now()}`, name: '', createdAt: this.core.now(), displays: key, surfaces: [] }
      let right: number | null = null
      if (r.kind === 'touchup') for (const it of whole) {
        const s = profile.surfaces.find((x) => x.id === it.id)!
        s.clicks = [...s.clicks.slice(-20), ...of(r.items.indexOf(it), false).flatMap((d) => [0, 1].map(() => ({ f: robustMean(d.rows), target: d.target })))]
      } else {
        const fresh = whole.map((it) => ({ it, fit: of(r.items.indexOf(it), false), check: of(r.items.indexOf(it), true) }))
        const kept = profile.surfaces.filter((s) => !whole.some((w) => w.id === s.id))
        const surface = ({ id, kind, name, rect, pxPerCm }: Item, fit: Spot[], check: Spot[]) => buildSurface({ id, kind, name, rect, pxPerCm }, fit, check)
        // First without the check dots, to measure honestly. Then they help as well.
        const measured = fresh.map((x) => surface(x.it, x.fit, x.check))
        const model = new GazeModel({ ...profile, surfaces: [...kept, ...measured] })
        const seen = fresh.flatMap((x) => x.check.flatMap((c) => c.rows.map((f) => model.at(f).surface?.id === x.it.id)))
        if (kept.length + fresh.length > 1 && seen.length > 0) right = seen.filter(Boolean).length / seen.length
        profile.surfaces = [...kept, ...fresh.map((x, i) => ({ ...surface(x.it, [...x.fit, ...x.check], []), errorCm: measured[i]!.errorCm }))]
        this.profiles = [...this.profiles.filter((p) => p !== profile), profile]
      }
      this.store.saveGaze(this.profiles)
      this.model = new GazeModel(profile)
      this.drift.reset()
      r.over = { type: 'done', results: profile.surfaces.filter((s) => whole.some((w) => w.id === s.id)).map((s) => ({ name: s.name, errorCm: s.errorCm })), right }
    } catch (e) {
      r.over = { type: 'failed', message: e instanceof Error ? e.message : String(e) }
    }
    this.publish()
    this.show()
  }

  tick(): void {
    const r = this.run
    if (r?.since) {
      if (this.core.now() - r.since >= RECORD_MS) this.record()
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
      Object.assign(live, { gaze: null, look: null, zone: null, spot: null })
      this.forget()
      return
    }
    live.look = { x: clamp((face.gaze[4]! + face.gaze[6]!) / 1.4 + face.gaze[8]! * 1.2), y: clamp((face.gaze[5]! + face.gaze[7]!) / 1.2 + face.gaze[9]! * 1.2) }
    if (face.blink > 0.5) {
      // Eyes closed for longer than a blink look at nothing.
      if (this.last && now - this.last.at > 1500) Object.assign(live, { zone: this.model ? 'none' : null, spot: null })
      return
    }
    this.last = { f: face.gaze, at: now }

    const r = this.run
    if (r && !r.over) {
      // The first moment still belongs to the key press.
      if (r.since !== null && now - r.since > 80) r.rows.push(face.gaze)
      return
    }
    if (!this.model) return
    // One picture alone may pick the wrong display, so the choice is averaged over about a fifth of a second.
    const fresh = this.model.scores(face.gaze)
    this.scores = this.scores?.length === fresh.length ? fresh.map((v, i) => this.scores![i]! * 0.65 + v * 0.35) : fresh
    const raw = this.model.at(face.gaze, this.scores)
    if (raw.surface?.id !== this.spot?.r.surface?.id) this.steady.reset()
    const at = raw.surface ?? this.model.profile.surfaces[0]!
    const p = this.steady.add(raw.point, at.pxPerCm)
    // Just beside a display still means its edge.
    const { x, y, width, height } = at.rect
    const point = raw.surface ? { x: Math.max(x, Math.min(x + width - 1, p.x)), y: Math.max(y, Math.min(y + height - 1, p.y)) } : p
    this.spot = { r: { ...raw, point }, at: now }
    live.zone = this.zone(raw)
    const s = raw.surface
    live.spot = s && { id: s.id, x: (point.x - x) / width, y: (point.y - y) / height }
    live.gaze = s?.kind === 'display' ? point : null
    if (this.active) this.aim(live.gaze, now)
  }

  /** A display without a calibration makes every look beside the known places unclear, not wrong. */
  private zone(r: GazeResult): Zone | null {
    const s = r.surface
    if (!s) return this.core.state.gaze.surfaces.every((x) => x.errorCm !== null) ? 'none' : null
    if (this.core.settings.gaze.distractions.includes(s.id)) return s.kind === 'phone' ? 'phone' : 'none'
    return s.kind === 'display' ? 'laptop' : s.kind
  }

  /** For the live eye tracker: the place in DIP and the usual error as a radius. */
  marker(): { x: number; y: number; r: number } | null {
    const m = this.spot
    const done = this.run?.over?.type === 'done'
    if (!m || m.r.surface?.kind !== 'display' || this.core.now() - m.at > 400 || !(done || (this.active && this.core.settings.gaze.tracker))) return null
    return { ...m.r.point, r: Math.max(0.8, Math.min(6, m.r.surface.errorCm)) * m.r.surface.pxPerCm }
  }

  private aim(p: Point | null, now: number): void {
    const front = this.core.front
    if (!p) return this.clear()
    const at = toPhysical(this.core.displays, p)
    const w = this.core.windows.find((x) => x.visible > 0 && x.state !== 'minimized' && at.x >= x.rect.x && at.y >= x.rect.y && at.x < x.rect.x + x.rect.width && at.y < x.rect.y + x.rect.height)
    if (this.core.settings.gaze.readingScroll) this.read(w ?? null, at, now)
    // A maximized window has its display for itself. On another display it can still be picked.
    const alone = w && front && (front.maximized || w.maximized) && this.on(w) === this.on(front)
    if (!w || w.hwnd === front?.hwnd || alone) {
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
  private on(w: WindowInfo): number {
    return displayAt(this.core.displays, { x: w.rect.x + w.rect.width / 2, y: w.rect.y + w.rect.height / 2 }, 'physical').id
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
    const seen = this.model.learn(this.last.f, toDip(this.core.displays, physical))
    if (!seen) return
    const before = this.core.state.gaze.touchUp
    this.drift.add(seen.errorCm)
    if (seen.used && ++this.learned % 10 === 0) this.store.saveGaze(this.profiles)
    if (this.drift.needsTouchUp(this.core.state.gaze.errorCm ?? 0) !== before) this.publish()
  }

  frameRect(): Rect | null {
    return this.highlight ? rectToDip(this.core.displays, this.highlight.rect) : null
  }
}

const clamp = (v: number) => Math.max(-1, Math.min(1, v))
/** Windows gives displays new numbers now and then; their size and place stay. */
export const displayId = (d: DisplayMap) => `d${arrangement([d.dip])}`
