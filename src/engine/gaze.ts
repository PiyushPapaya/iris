import type { Point, Rect, Zone } from '../shared/signals'

/**
 * Feature order: iris x/y in the left and right eye socket, blendshape look x/y
 * left and right, head yaw/pitch/roll, head x/y/z.
 */
export const GAZE_FEATURES = 14

export interface GazeSample { f: number[]; target: Point; weight: number }
export interface ZoneSample { zone: 'tablet' | 'paper' | 'phone'; mean: number[] }
export interface GazeProfile {
  id: string
  name: string
  createdAt: number
  /** The display the dots were shown on, in DIP. */
  screen: Rect
  pxPerCm: number
  samples: GazeSample[]
  clicks: GazeSample[]
  zones: ZoneSample[]
  /** Mean error on the validation dots. */
  errorCm: number
}

const expand = (f: number[]): number[] => {
  const h = (f[0]! + f[2]!) / 2
  const v = (f[1]! + f[3]!) / 2
  return [...f, h * h, v * v, h * v]
}

export function mean(rows: number[][]): number[] {
  const n = rows.length
  return rows[0]!.map((_, i) => rows.reduce((s, r) => s + r[i]!, 0) / n)
}

/** Median per feature: one blink during a calibration dot must not bend the fit. */
export function robustMean(rows: number[][]): number[] {
  return rows[0]!.map((_, i) => {
    const c = rows.map((r) => r[i]!).sort((a, b) => a - b)
    const keep = c.slice(Math.floor(c.length * 0.25), Math.ceil(c.length * 0.75))
    return keep.reduce((s, x) => s + x, 0) / keep.length
  })
}

/** Solves A·X = B for symmetric positive definite A by Gaussian elimination with pivoting. */
export function solve(a: number[][], b: number[][]): number[][] {
  const n = a.length
  const m = a.map((row, i) => [...row, ...b[i]!])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[p]![c]!)) p = r
    ;[m[c], m[p]] = [m[p]!, m[c]!]
    const pivot = m[c]![c]!
    if (Math.abs(pivot) < 1e-12) throw new Error('singular matrix')
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const k = m[r]![c]! / pivot
      if (k !== 0) for (let j = c; j < m[r]!.length; j++) m[r]![j]! -= k * m[c]![j]!
    }
  }
  return m.map((row, i) => row.slice(n).map((v) => v / row[i]!))
}

export class GazeModel {
  private mu: number[] = []
  private sd: number[] = []
  private w: number[][] = []
  private screenCenters: number[][] = []

  constructor(readonly profile: GazeProfile, private readonly lambda = 0.02) {
    this.fit()
  }

  private fit(): void {
    const all = [...this.profile.samples, ...this.profile.clicks]
    const x = all.map((s) => expand(s.f))
    const wSum = all.reduce((s, a) => s + a.weight, 0)
    const dims = x[0]!.length
    this.mu = Array.from({ length: dims }, (_, i) => x.reduce((s, r, k) => s + r[i]! * all[k]!.weight, 0) / wSum)
    // The floor keeps a feature that barely moved during calibration from being blown up by noise.
    this.sd = Array.from({ length: dims }, (_, i) => Math.max(Math.sqrt(x.reduce((s, r, k) => s + all[k]!.weight * (r[i]! - this.mu[i]!) ** 2, 0) / wSum), 0.01))
    const z = x.map((r) => [1, ...r.map((v, i) => (v - this.mu[i]!) / this.sd[i]!)])
    const n = dims + 1
    const a = Array.from({ length: n }, () => new Array<number>(n).fill(0))
    const b = Array.from({ length: n }, () => [0, 0])
    z.forEach((r, k) => {
      const wt = all[k]!.weight
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) a[i]![j]! += wt * r[i]! * r[j]!
        b[i]![0]! += wt * r[i]! * all[k]!.target.x
        b[i]![1]! += wt * r[i]! * all[k]!.target.y
      }
    })
    for (let i = 1; i < n; i++) a[i]![i]! += this.lambda * wSum
    a[0]![0]! += 1e-9
    this.w = solve(a, b)

    const byDot = new Map<string, number[][]>()
    for (const s of this.profile.samples) {
      const k = `${s.target.x},${s.target.y}`
      byDot.set(k, [...(byDot.get(k) ?? []), s.f])
    }
    this.screenCenters = [...byDot.values()].map(mean)
  }

  predict(f: number[]): Point {
    const r = [1, ...expand(f).map((v, i) => (v - this.mu[i]!) / this.sd[i]!)]
    return { x: r.reduce((s, v, i) => s + v * this.w[i]![0]!, 0), y: r.reduce((s, v, i) => s + v * this.w[i]![1]!, 0) }
  }

  /** Which place the eyes rest on. Zones are compared in feature space, since they lie off screen. */
  zone(f: number[], point: Point): Zone {
    const s = this.profile.screen
    const m = 0.12
    const inside = point.x > s.x - s.width * m && point.x < s.x + s.width * (1 + m) && point.y > s.y - s.height * m && point.y < s.y + s.height * (1 + m)
    const zones = this.profile.zones
    if (zones.length === 0) return inside ? 'laptop' : 'none'
    const centers = [...this.screenCenters, ...zones.map((z) => z.mean)]
    const scale = f.map((_, i) => {
      const c = centers.map((r) => r[i]!)
      return Math.max(Math.max(...c) - Math.min(...c), 0.02)
    })
    const d = (c: number[]) => Math.sqrt(f.reduce((sum, v, i) => sum + ((v - c[i]!) / scale[i]!) ** 2, 0) / f.length)
    const screen = Math.min(...this.screenCenters.map(d))
    const best = zones.map((z) => ({ zone: z.zone, d: d(z.mean) })).reduce((a, b) => (b.d < a.d ? b : a))
    if (best.d < screen && best.d < 0.35) return best.zone
    return inside && screen < 0.45 ? 'laptop' : 'none'
  }

  /** Learns from a real mouse click. Returns false when the click does not look like it was being watched. */
  learn(f: number[], target: Point): boolean {
    const p = this.predict(f)
    const errCm = Math.hypot(p.x - target.x, p.y - target.y) / this.profile.pxPerCm
    if (errCm > Math.max(this.profile.errorCm * 2.5, 4)) return false
    this.profile.clicks = [...this.profile.clicks.slice(-59), { f, target, weight: 0.5 }]
    this.fit()
    return true
  }
}

export interface ScreenDot { target: Point; rows: number[][] }

/** Builds a profile from raw calibration recordings; error is measured on dots the fit never saw. */
export function calibrate(opts: { id: string; name: string; now: number; screen: Rect; pxPerCm: number; dots: ScreenDot[]; validation: ScreenDot[]; zones: { zone: ZoneSample['zone']; rows: number[][] }[] }): GazeProfile {
  const usable = opts.dots.filter((d) => d.rows.length >= 3)
  if (usable.length < 6) throw new Error('Not enough of the dots were seen. Check the light and try again.')
  const samples = usable.flatMap((d) => {
    // Four robust sub-means per dot keep the natural spread without raw jitter.
    const q = Math.max(1, Math.floor(d.rows.length / 4))
    return [0, 1, 2, 3].map((i) => d.rows.slice(i * q, (i + 1) * q)).filter((r) => r.length > 0).map((r) => ({ f: robustMean(r), target: d.target, weight: 1 }))
  })
  const profile: GazeProfile = {
    id: opts.id, name: opts.name, createdAt: opts.now, screen: opts.screen, pxPerCm: opts.pxPerCm, samples, clicks: [],
    zones: opts.zones.filter((z) => z.rows.length >= 3).map((z) => ({ zone: z.zone, mean: robustMean(z.rows) })),
    errorCm: 0
  }
  const model = new GazeModel(profile)
  const errs = opts.validation.filter((v) => v.rows.length > 0).map((v) => {
    const p = model.predict(robustMean(v.rows))
    return Math.hypot(p.x - v.target.x, p.y - v.target.y) / opts.pxPerCm
  })
  profile.errorCm = errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : NaN
  if (!Number.isFinite(profile.errorCm)) throw new Error('The check dots were not seen. Please try again.')
  return profile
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
