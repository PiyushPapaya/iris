import type { Point, Rect } from '../shared/signals'

/**
 * Feature order: iris x/y in the left and right eye socket, blendshape look x/y left and right,
 * head yaw/pitch/roll, head x/y/z, lid opening and iris to lids for both eyes, where the nose
 * points to, and the angles times the distance to the screen.
 */
export const GAZE_FEATURES = 28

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
class Fit {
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

const cm = (s: Surface, p: Point) => [(p.x - s.rect.x) / s.pxPerCm, (p.y - s.rect.y) / s.pxPerCm]
const fitOf = (s: Surface) => {
  const all = [...s.samples, ...s.clicks]
  return new Fit(all.map((a) => a.f), all.map((a) => cm(s, a.target)))
}
const pointOn = (s: Surface, fit: Fit, f: number[]): Point => {
  const [x, y] = fit.at(f) as [number, number]
  return { x: s.rect.x + x * s.pxPerCm, y: s.rect.y + y * s.pxPerCm }
}
/** How far beyond an edge a look still counts as being on the surface. */
const EDGE_CM = 5
const TOO_FAR = 2

export class GazeModel {
  private fits = new Map<string, Fit>()
  private which: Fit | null = null
  private near!: Fit

  constructor(readonly profile: GazeProfile) {
    for (const s of profile.surfaces) this.fits.set(s.id, fitOf(s))
    const rows = profile.surfaces.flatMap((s, i) => s.samples.map((a) => ({ f: a.f, y: profile.surfaces.map((_, k) => (k === i ? 1 : 0)) })))
    // One surface or many: this one also knows how far a look is from everything that was calibrated.
    this.near = new Fit(rows.map((r) => r.f), rows.map((r) => r.y), 0.05, 1, 0.15)
    if (profile.surfaces.length > 1) this.which = this.near
  }

  /** Scores per surface, so they can be averaged over a few pictures before one is chosen. */
  scores(f: number[]): number[] {
    return this.which ? this.which.at(f) : [1]
  }

  at(f: number[], scores = this.scores(f)): GazeResult {
    const best = scores.indexOf(Math.max(...scores))
    const surface = this.profile.surfaces[best]!
    const point = pointOn(surface, this.fits.get(surface.id)!, f)
    const second = Math.max(0, ...scores.filter((_, i) => i !== best))
    const sure = this.which ? Math.max(0, Math.min(1, 0.5 + (scores[best]! - second) / 2)) : 1
    const [x, y] = cm(surface, point) as [number, number]
    const off = Math.max(-x, -y, x - surface.rect.width / surface.pxPerCm, y - surface.rect.height / surface.pxPerCm)
    return { surface: off > EDGE_CM || this.near.far(f) > TOO_FAR ? null : surface, point, sure }
  }

  /** Learns from a real mouse click. Returns the error it saw, and null when the click does not look like it was being watched. */
  learn(f: number[], target: Point): { errorCm: number; used: boolean } | null {
    const s = this.profile.surfaces.find((x) => x.kind === 'display' && target.x >= x.rect.x && target.y >= x.rect.y && target.x < x.rect.x + x.rect.width && target.y < x.rect.y + x.rect.height)
    if (!s) return null
    const p = pointOn(s, this.fits.get(s.id)!, f)
    const errorCm = Math.hypot(p.x - target.x, p.y - target.y) / s.pxPerCm
    const used = errorCm <= Math.max(s.errorCm * 2.5, 4)
    if (used) {
      s.clicks = [...s.clicks.slice(-39), { f, target }]
      this.fits.set(s.id, fitOf(s))
    }
    return { errorCm, used }
  }
}

export interface Spot { target: Point; rows: number[][] }

/** Turns the recording of one surface into samples; the error is measured on spots the fit never saw. */
export function buildSurface(base: Pick<Surface, 'id' | 'kind' | 'name' | 'rect' | 'pxPerCm'>, spots: Spot[], checks: Spot[]): Surface {
  const seen = (d: Spot) => d.rows.length >= 3
  const usable = spots.filter(seen)
  if (usable.length < spots.length * 0.7) throw new Error('Your eyes were not visible often enough. Check the light and try again.')
  const from = (list: Spot[]) => list.flatMap((d) => {
    // Four robust means per spot keep the natural spread without the jitter of single pictures.
    const q = Math.max(1, Math.floor(d.rows.length / 4))
    return [0, 1, 2, 3].map((i) => d.rows.slice(i * q, (i + 1) * q)).filter((r) => r.length > 0).map((r) => ({ f: robustMean(r), target: d.target }))
  })
  const s: Surface = { ...base, samples: from(usable), clicks: [], errorCm: 0 }
  const test = checks.filter(seen)
  if (checks.length > 0 && test.length < 2) throw new Error('The check dots were not seen. Please try again.')
  const off = (fit: Fit, c: Spot) => {
    const p = pointOn(s, fit, robustMean(c.rows))
    return Math.hypot(p.x - c.target.x, p.y - c.target.y) / s.pxPerCm
  }
  const whole = fitOf(s)
  // Without check dots every spot is left out once and guessed from the others.
  const errs = test.length > 0 ? test.map((c) => off(whole, c)) : usable.length < 3 ? [] : usable.map((c) => off(fitOf({ ...s, samples: from(usable.filter((u) => u !== c)) }), c))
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
  add(raw: Point, pxPerCm: number): Point {
    this.rows = [...this.rows.slice(-4), raw]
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
