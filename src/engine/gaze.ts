import type { Point, Rect } from '../shared/signals'

/**
 * Feature order: iris x/y in the left and right eye socket, blendshape look x/y left and right,
 * head yaw/pitch/roll, head x/y/z, lid opening and iris to lids for both eyes, where the nose
 * points to, and the angles times the distance to the screen.
 */
export const GAZE_FEATURES = 28
/** Behind them, on pictures that the network for the line of sight looked at, the six numbers of `rayOf` in renderer/vision/features.ts. */
export const RAY_FEATURES = 6
export const hasRay = (f: number[]) => f.length === GAZE_FEATURES + RAY_FEATURES
const rayIn = (f: number[]) => f.slice(GAZE_FEATURES)
export const plain = (f: number[]) => (hasRay(f) ? f.slice(0, GAZE_FEATURES) : f)

export type SurfaceKind = 'display' | 'tablet' | 'paper' | 'phone'
export interface GazeSample { f: number[]; target: Point }
/** Something that can be looked at. Displays use DIP, everything else centimetres from its top left corner. */
export interface Surface {
  id: string
  kind: SurfaceKind
  name: string
  rect: Rect
  pxPerCm: number
  samples: GazeSample[]
  /** Learned from real clicks. */
  clicks: GazeSample[]
  /** Mean error on dots the fit never saw. */
  errorCm: number
}
export interface GazeProfile { id: string; name: string; createdAt: number; /** Which displays were connected, see `arrangement`. */ displays: string; surfaces: Surface[] }
export interface GazeResult { surface: Surface | null; point: Point; /** 0 to 1: how clearly it is this surface and no other. */ sure: number }

export const arrangement = (rects: Rect[]) => rects.map((r) => `${r.width}x${r.height}@${r.x},${r.y}`).sort().join(' ')

/** Median half per feature: one blink during a dot must not bend the fit. */
export function robustMean(rows: number[][]): number[] {
  return rows[0]!.map((_, i) => {
    const c = rows.map((r) => r[i]!).sort((a, b) => a - b)
    const keep = c.slice(Math.floor(c.length * 0.25), Math.ceil(c.length * 0.75))
    return keep.reduce((s, x) => s + x, 0) / keep.length
  })
}

/** Solves A·X = B for symmetric positive definite A by Cholesky decomposition. */
export function solve(a: number[][], b: number[][]): number[][] {
  const n = a.length
  const l = a.map((r) => [...r])
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = l[i]![j]!
    for (let k = 0; k < j; k++) s -= l[i]![k]! * l[j]![k]!
    if (i !== j) l[i]![j] = s / l[j]![j]!
    else if (s <= 1e-12) throw new Error('singular matrix')
    else l[i]![i] = Math.sqrt(s)
  }
  const x = b.map((r) => [...r])
  for (let c = 0; c < b[0]!.length; c++) {
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < i; k++) x[i]![c]! -= l[i]![k]! * x[k]![c]!
      x[i]![c]! /= l[i]![i]!
    }
    for (let i = n - 1; i >= 0; i--) {
      for (let k = i + 1; k < n; k++) x[i]![c]! -= l[k]![i]! * x[k]![c]!
      x[i]![c]! /= l[i]![i]!
    }
  }
  return x
}

/** Chosen on the MPIIFaceGaze recordings: half of the people to pick the values, the other half to check them. */
const LINEAR = 0.5
const CURVED = 60
const LENGTH = 7
const NOISE = 12

/** Gaussian process regression: a straight fit plus a smooth correction near the calibrated places. */
class Fit implements Guess {
  private readonly mu: number[]
  private readonly sd: number[]
  private readonly x: number[][]
  private readonly base: number[]
  private readonly w: number[][]
  constructor(rows: number[][], y: number[][], private readonly linear = LINEAR, private readonly curved = CURVED, noise = NOISE) {
    const n = rows.length
    this.mu = rows[0]!.map((_, i) => rows.reduce((s, r) => s + r[i]!, 0) / n)
    // The floor keeps a feature that barely moved during calibration from being blown up by noise.
    this.sd = this.mu.map((m, i) => Math.max(Math.sqrt(rows.reduce((s, r) => s + (r[i]! - m) ** 2, 0) / n), 0.01))
    this.x = rows.map((r) => this.scale(r))
    this.base = y[0]!.map((_, i) => y.reduce((s, r) => s + r[i]!, 0) / n)
    const k = this.x.map((a, i) => this.x.map((b, j) => this.kernel(a, b) + (i === j ? noise : 0)))
    this.w = solve(k, y.map((r) => r.map((v, i) => v - this.base[i]!)))
  }
  private scale(r: number[]): number[] {
    return r.map((v, i) => Math.max(-4, Math.min(4, (v - this.mu[i]!) / this.sd[i]!)))
  }
  private kernel(a: number[], b: number[]): number {
    const q = a.length / 14
    let dot = 0
    let d = 0
    for (let i = 0; i < a.length; i++) {
      dot += a[i]! * b[i]!
      d += (a[i]! - b[i]!) ** 2
    }
    return (this.linear * dot) / q + this.curved * Math.exp(-d / (2 * LENGTH * LENGTH * q))
  }
  at(row: number[]): number[] {
    const r = this.scale(row)
    const out = [...this.base]
    this.x.forEach((x, i) => {
      const k = this.kernel(r, x)
      this.w[i]!.forEach((w, c) => (out[c]! += k * w))
    })
    return out
  }
  /** Distance to the nearest calibrated moment: 1 is one normal step in every feature. */
  far(row: number[]): number {
    const r = this.scale(row)
    return Math.sqrt(Math.min(...this.x.map((x) => x.reduce((s, v, i) => s + (v - r[i]!) ** 2, 0) / r.length)))
  }
}

/** A fit from numbers to numbers. */
interface Guess { at(row: number[]): number[]; far(row: number[]): number }

/**
 * The same kind of fit on the line of sight. Its numbers are centimetres already, so nothing is scaled: a head that moves
 * further than it did in the calibration stays right. Pictures of 15 people who looked at known points of their laptop:
 * 1.8 to 2.0 cm off instead of 3.9 to 4.4, the right third of the screen in 82 to 89 % instead of 65 to 71 %.
 */
class RayFit implements Guess {
  private readonly mu: number[]
  private readonly low: number[]
  private readonly high: number[]
  private readonly x: number[][]
  private readonly base: number[]
  private readonly w: number[][]
  constructor(rows: number[][], y: number[][], private readonly linear = 0.05, private readonly curved = 8, private readonly length = 12, noise = 1) {
    this.mu = rows[0]!.map((_, i) => rows.reduce((s, r) => s + r[i]!, 0) / rows.length)
    this.low = this.mu.map((_, i) => Math.min(...rows.map((r) => r[i]!)))
    this.high = this.mu.map((_, i) => Math.max(...rows.map((r) => r[i]!)))
    this.x = rows.map((r) => this.move(r))
    this.base = y[0]!.map((_, i) => y.reduce((s, r) => s + r[i]!, 0) / y.length)
    this.w = solve(this.x.map((a, i) => this.x.map((b, j) => this.kernel(a, b) + (i === j ? noise : 0))), y.map((r) => r.map((v, i) => v - this.base[i]!)))
  }
  /** A head that is turned further than ever before counts as turned that far. The line of sight holds, a guess from the angle does not. */
  private move(r: number[]): number[] {
    return r.map((v, i) => (i < TURN ? v : Math.max(this.low[i]!, Math.min(this.high[i]!, v))) - this.mu[i]!)
  }
  private kernel(a: number[], b: number[]): number {
    let dot = 0
    let d = 0
    for (let i = 0; i < a.length; i++) {
      dot += a[i]! * b[i]!
      d += (a[i]! - b[i]!) ** 2
    }
    return this.linear * dot + this.curved * Math.exp(-d / (2 * this.length * this.length))
  }
  at(row: number[]): number[] {
    const r = this.move(row)
    const out = [...this.base]
    this.x.forEach((x, i) => {
      const k = this.kernel(r, x)
      this.w[i]!.forEach((w, c) => (out[c]! += k * w))
    })
    return out
  }
  /** In units of `STRANGE_CM` between the line of sight and the nearest calibrated one. */
  far(row: number[]): number {
    const r = this.move(row)
    return Math.min(...this.x.map((x) => Math.hypot(x[0]! - r[0]!, x[1]! - r[1]!))) / STRANGE_CM * TOO_FAR
  }
}
/** From here on the numbers of `rayOf` say how the head is turned. */
const TURN = 4
const front = (r: number[]) => r.slice(0, TURN)
/** A line of sight this far from every calibrated one looks at something else. */
const STRANGE_CM = 25
const TOO_FAR = 2

const cm = (s: Surface, p: Point) => [(p.x - s.rect.x) / s.pxPerCm, (p.y - s.rect.y) / s.pxPerCm]
const rowsOf = (s: Surface, rays: boolean) => [...s.samples, ...s.clicks].filter((a) => !rays || hasRay(a.f))
const cut = (f: number[], rays: boolean) => (rays ? rayIn(f) : plain(f))
const fitOf = (s: Surface, rays: boolean): Guess => {
  const all = rowsOf(s, rays)
  const [x, y] = [all.map((a) => cut(a.f, rays)), all.map((a) => cm(s, a.target))]
  return rays ? new RayFit(x, y) : new Fit(x, y)
}
/** The two kinds cannot be compared. A display without the line of sight does without it everywhere. A tablet, a phone or paper only waits until it is set up again. */
export const byRay = (s: Surface) => s.samples.length > 0 && s.samples.every((a) => hasRay(a.f))
export const raysIn = (surfaces: Surface[]) => {
  const displays = surfaces.filter((s) => s.kind === 'display')
  return displays.length > 0 && displays.every(byRay)
}
const pointOn = (s: Surface, fit: Guess, f: number[], rays: boolean): Point => {
  const [x, y] = fit.at(cut(f, rays)) as [number, number]
  return { x: s.rect.x + x * s.pxPerCm, y: s.rect.y + y * s.pxPerCm }
}
/** How far beyond an edge a look still counts as being on the surface. */
const EDGE_CM = 5
/** Clicks kept per display. */
const CLICKS = 100
/** So many clicks in a row that are off by the same way within so many centimetres, and none further off than the last number. */
const SAME_WAY = 4
const SAME_CM = 3
const FAR_OFF_CM = 12
/** More pictures than one dot gives: the person moved while looking at it. */
const MOVED = 60

export class GazeModel {
  private fits = new Map<string, Guess>()
  private which: Guess | null = null
  private near!: Guess
  private fresh = 0
  private missed: { on: string; click: GazeSample; off: [number, number] }[] = []
  /** It was set up with the line of sight, so only pictures that have one say something. */
  readonly rays: boolean
  /** What it can tell apart, in the order of the scores. */
  readonly surfaces: Surface[]

  constructor(readonly profile: GazeProfile, rays = true) {
    this.rays = rays && raysIn(profile.surfaces)
    this.surfaces = this.rays ? profile.surfaces.filter(byRay) : profile.surfaces
    for (const s of this.surfaces) this.fits.set(s.id, fitOf(s, this.rays))
    this.choose()
  }

  /**
   * Clicks count here as well: a calibration is one way of sitting, clicks are all the others. On the user's own clicks
   * the second display was picked in 27 of 40 cases without them, and in 18 of 20 later ones with the first 20.
   */
  private choose(): void {
    const { surfaces } = this
    const rows = surfaces.flatMap((s, i) => rowsOf(s, this.rays).map((a) => ({ f: cut(a.f, this.rays), y: surfaces.map((_, k) => (k === i ? 1 : 0)) })))
    // One surface or many: this one also knows how far a look is from everything that was calibrated.
    const [x, y] = [rows.map((r) => r.f), rows.map((r) => r.y)]
    // How the head is turned says nothing about the display once the line of sight is known.
    this.near = this.rays ? new RayFit(x.map(front), y, 0.0005, 1, 12, 0.15) : new Fit(x, y, 0.05, 1, 0.15)
    if (surfaces.length > 1) this.which = this.near
  }

  /**
   * Clicks must earn their place: the older half has to make the newer half better, or at least not worse, than the
   * calibration alone. Otherwise somebody else sat there, or the camera stood elsewhere, and it is dropped.
   */
  audit(): boolean {
    let dropped = false
    for (const s of this.surfaces) {
      const all = s.clicks.filter((c) => !this.rays || hasRay(c.f))
      const half = all.length >> 1
      if (half < 10) continue
      const off = (clicks: GazeSample[]) => {
        const t = { ...s, clicks }
        const fit = fitOf(t, this.rays)
        const errs = all.slice(half).map((c) => { const p = pointOn(s, fit, c.f, this.rays); return Math.hypot(p.x - c.target.x, p.y - c.target.y) }).sort((a, b) => a - b)
        return errs[errs.length >> 1]!
      }
      if (off(all.slice(0, half)) <= off([]) * 1.1) continue
      s.clicks = all.slice(half)
      this.fits.set(s.id, fitOf(s, this.rays))
      dropped = true
    }
    if (dropped) this.choose()
    return dropped
  }

  private place(f: number[]): number[] {
    return this.rays ? front(rayIn(f)) : plain(f)
  }

  /** Scores per surface, so they can be averaged over a few pictures before one is chosen. */
  scores(f: number[]): number[] {
    return this.which ? this.which.at(this.place(f)) : [1]
  }

  at(f: number[], scores = this.scores(f)): GazeResult {
    const best = scores.indexOf(Math.max(...scores))
    const surface = this.surfaces[best]!
    const point = pointOn(surface, this.fits.get(surface.id)!, f, this.rays)
    const second = Math.max(0, ...scores.filter((_, i) => i !== best))
    const sure = this.which ? Math.max(0, Math.min(1, 0.5 + (scores[best]! - second) / 2)) : 1
    const [x, y] = cm(surface, point) as [number, number]
    const off = Math.max(-x, -y, x - surface.rect.width / surface.pxPerCm, y - surface.rect.height / surface.pxPerCm)
    return { surface: off > EDGE_CM || this.near.far(this.place(f)) > TOO_FAR ? null : surface, point, sure }
  }

  /** Learns from a real mouse click. Returns the error it saw, and null when the click does not look like it was being watched. */
  learn(f: number[], target: Point): { errorCm: number; used: boolean; want: string; got: string | null; /** Place on the display, 0 to 1. */ at: [number, number] } | null {
    const s = this.surfaces.find((x) => x.kind === 'display' && target.x >= x.rect.x && target.y >= x.rect.y && target.x < x.rect.x + x.rect.width && target.y < x.rect.y + x.rect.height)
    if (!s || (this.rays && !hasRay(f))) return null
    const p = pointOn(s, this.fits.get(s.id)!, f, this.rays)
    const errorCm = Math.hypot(p.x - target.x, p.y - target.y) / s.pxPerCm
    const used = errorCm <= Math.max(s.errorCm * 2.5, 4)
    const at: [number, number] = [(target.x - s.rect.x) / s.rect.width, (target.y - s.rect.y) / s.rect.height]
    const again = used ? [] : this.sameWay({ f, target }, s, [(p.x - target.x) / s.pxPerCm, (p.y - target.y) / s.pxPerCm])
    // Asked before it learns, so this is an honest measure.
    const got = this.at(f).surface?.id ?? null
    if (used || again.length > 0) {
      s.clicks = [...s.clicks, ...(used ? [{ f, target }] : again)].slice(-CLICKS)
      // Fitting again takes a moment, so a few clicks are learned together. A wrong display cannot wait.
      if (++this.fresh >= 5 || got !== s.id || again.length > 0) {
        this.fresh = 0
        this.fits.set(s.id, fitOf(s, this.rays))
        this.choose()
      }
    }
    return { errorCm, used: used || again.length > 0, want: s.id, got, at }
  }

  /** One click far off was not watched. Several that are off by the same way mean that the person sits differently now. */
  private sameWay(click: GazeSample, s: Surface, off: [number, number]): GazeSample[] {
    if (Math.hypot(...off) > FAR_OFF_CM) return []
    this.missed = [...this.missed.filter((m) => m.on === s.id), { on: s.id, click, off }].slice(-SAME_WAY)
    const mean = [0, 1].map((k) => this.missed.reduce((n, m) => n + m.off[k]!, 0) / this.missed.length)
    if (this.missed.length < SAME_WAY || this.missed.some((m) => Math.hypot(m.off[0] - mean[0]!, m.off[1] - mean[1]!) > SAME_CM)) return []
    const all = this.missed.map((m) => m.click)
    this.missed = []
    return all
  }
}

export interface Spot { target: Point; rows: number[][] }

/** Turns the recording of one surface into samples; the error is measured on spots the fit never saw. */
export function buildSurface(base: Pick<Surface, 'id' | 'kind' | 'name' | 'rect' | 'pxPerCm'>, spots: Spot[], checks: Spot[]): Surface {
  const seen = (d: Spot) => d.rows.length >= 3
  const usable = spots.filter(seen)
  if (usable.length < spots.length * 0.7) throw new Error('Your eyes were not visible often enough. Check the light and try again.')
  const from = (list: Spot[]) => list.flatMap((d) => {
    // Four robust means per spot keep the natural spread without the jitter of single pictures. Moving gives one for every short moment.
    const n = d.rows.length > MOVED ? Math.floor(d.rows.length / 12) : 4
    const q = Math.max(1, Math.floor(d.rows.length / n))
    return Array.from({ length: n }, (_, i) => i).map((i) => d.rows.slice(i * q, (i + 1) * q)).filter((r) => r.length > 0).map((r) => ({ f: robustMean(r), target: d.target }))
  })
  const s: Surface = { ...base, samples: from(usable), clicks: [], errorCm: 0 }
  const test = checks.filter(seen)
  if (checks.length > 0 && test.length < 2) throw new Error('The check dots were not seen. Please try again.')
  const rays = byRay(s)
  const off = (fit: Guess, c: Spot) => {
    const p = pointOn(s, fit, robustMean(c.rows), rays)
    return Math.hypot(p.x - c.target.x, p.y - c.target.y) / s.pxPerCm
  }
  const whole = fitOf(s, rays)
  // Without check dots every spot is left out once and guessed from the others.
  const still = usable.filter((u) => u.rows.length <= MOVED)
  const errs = test.length > 0 ? test.map((c) => off(whole, c)) : still.length < 3 ? [] : still.map((c) => off(fitOf({ ...s, samples: from(usable.filter((u) => u !== c)) }, rays), c))
  s.errorCm = errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : 0
  return s
}

/** Calms the point while the eyes rest and follows at once when they jump. */
export class Steady {
  private rows: Point[] = []
  private p: Point | null = null
  reset(): void {
    this.rows = []
    this.p = null
  }
  /** `few`: the pictures come slowly, but each one says more. */
  add(raw: Point, pxPerCm: number, few = false): Point {
    this.rows = [...this.rows.slice(few ? -2 : -4), raw]
    const mid = (k: 'x' | 'y') => {
      const c = this.rows.map((r) => r[k]).sort((a, b) => a - b)
      return c[Math.floor(c.length / 2)]!
    }
    const m = { x: mid('x'), y: mid('y') }
    const jump = this.p ? Math.hypot(m.x - this.p.x, m.y - this.p.y) / pxPerCm : Infinity
    // Below two centimetres it is mostly noise, above five it is a new place.
    const k = jump > 5 ? 1 : 0.12 + 0.4 * Math.max(0, (jump - 1) / 4)
    this.p = this.p ? { x: this.p.x + k * (m.x - this.p.x), y: this.p.y + k * (m.y - this.p.y) } : m
    return this.p
  }
}

/** Watches click errors and says when a short touch-up is worth it. */
export class DriftWatch {
  private errs: number[] = []
  add(errCm: number): void {
    this.errs = [...this.errs.slice(-19), errCm]
  }
  reset(): void {
    this.errs = []
  }
  needsTouchUp(baseCm: number): boolean {
    if (this.errs.length < 12) return false
    const m = [...this.errs].sort((a, b) => a - b)[Math.floor(this.errs.length / 2)]!
    return m > Math.max(baseCm * 2, 3)
  }
}
