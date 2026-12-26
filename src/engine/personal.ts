import type { HandPoints } from '../shared/signals'
import { solve } from './gaze'
import type { Pose } from './nets'

/** Signs in the order they are taught. `other` is a hand that means nothing. */
export const TAUGHT = ['other', 'palm', 'fist', 'two', 'point', 'index', 'middle', 'pinky'] as const
export type Taught = (typeof TAUGHT)[number]
export type HandSample = { sign: Taught; x: number[] }

const NEAR = 5
/** How far two pictures of the same sign usually are apart, per coordinate, in hand sizes. */
const SPREAD = 0.14
const DEPTH = 0.5

/** Shape of a hand without its place, size and side. Depth helps where fingers cover each other. */
export function shapeOf(p: HandPoints, size: number): number[] {
  const cx = (p[5]![0] + p[9]![0]) / 2
  const cy = (p[5]![1] + p[9]![1]) / 2
  const side = p[5]![0] > p[17]![0] ? -1 : 1
  return p.flatMap((q) => [((q[0] - cx) / size) * side, (q[1] - cy) / size, (q[2] / size) * DEPTH])
}

type P3 = [number, number, number]
/** The hand as distances and bends with the tilt in the picture taken out, so a turned hand is still the same sign. */
function form(x: number[]): number[] {
  const raw = Array.from({ length: 21 }, (_, i): P3 => [x[i * 3]!, x[i * 3 + 1]!, x[i * 3 + 2]! / DEPTH])
  const a = -Math.atan2(raw[9]![0] - raw[0]![0], raw[0]![1] - raw[9]![1])
  const [c, s] = [Math.cos(a), Math.sin(a)]
  const p = raw.map(([u, v, z]): P3 => [u * c - v * s, u * s + v * c, z])
  const flat = (i: number, j: number) => Math.hypot(p[i]![0] - p[j]![0], p[i]![1] - p[j]![1])
  const deep = (i: number, j: number) => Math.hypot(flat(i, j), p[i]![2] - p[j]![2])
  const out = [8, 12, 16, 20].flatMap((t) => [flat(4, t), deep(4, t), flat(t, 0), flat(t, t - 3)])
  out.push(flat(4, 5), flat(4, 17), flat(4, 9))
  for (const b of [5, 9, 13, 17]) {
    const u = [0, 1, 2].map((i) => p[b + 1]![i]! - p[b]![i]!)
    const v = [0, 1, 2].map((i) => p[b + 3]![i]! - p[b + 1]![i]!)
    out.push(u.reduce((n, q, i) => n + q * v[i]!, 0) / (Math.hypot(...u) * Math.hypot(...v) || 1))
  }
  return [...out, ...p.flat()]
}

/** Examples of each sign that the reader is made from. More take longer and say nothing new. */
const PER_SIGN = 70
const WIDTH = 1.2
const NOISE = 0.1
/** A reader of the user's signs that weighs all examples at once, where the comparison only sees the nearest five. */
class Reader {
  private readonly mu: number[]
  private readonly sd: number[]
  private readonly x: number[][]
  private readonly w: number[][]
  constructor(samples: HandSample[]) {
    const rows = TAUGHT.flatMap((sign) => {
      const all = samples.filter((s) => s.sign === sign)
      const every = Math.max(1, all.length / PER_SIGN)
      return all.filter((_, i) => Math.floor(i / every) !== Math.floor((i - 1) / every))
    })
    const f = rows.map((r) => form(r.x))
    this.mu = f[0]!.map((_, i) => f.reduce((n, r) => n + r[i]!, 0) / f.length)
    this.sd = this.mu.map((m, i) => Math.sqrt(f.reduce((n, r) => n + (r[i]! - m) ** 2, 0) / f.length) + 0.02)
    this.x = f.map((r) => this.scale(r))
    this.w = solve(this.x.map((a, i) => this.x.map((b, j) => this.like(a, b) + (i === j ? NOISE : 0))), rows.map((r) => TAUGHT.map((s) => (s === r.sign ? 1 : 0))))
  }
  private scale(f: number[]): number[] {
    return f.map((v, i) => (v - this.mu[i]!) / this.sd[i]!)
  }
  private like(a: number[], b: number[]): number {
    let d = 0
    for (let i = 0; i < a.length; i++) d += (a[i]! - b[i]!) ** 2
    return Math.exp(-d / a.length / (2 * WIDTH * WIDTH))
  }
  /** `sure` falls to 0 for a hand unlike every example. */
  read(x: number[]): { pose: Pose; sure: number } {
    const q = this.scale(form(x))
    const out = TAUGHT.map(() => 0)
    this.x.forEach((r, i) => {
      const k = this.like(r, q)
      this.w[i]!.forEach((w, c) => (out[c]! += k * w))
    })
    const v = out.map((o) => Math.max(0, o) ** 2)
    const sum = v.reduce((a, b) => a + b, 0) || 1
    const pose = Object.fromEntries(TAUGHT.flatMap((s, i) => (s === 'other' ? [] : [[s, v[i]! / sum]]))) as Pose
    return { pose, sure: Math.min(1, Math.max(...out, 0) / 0.6) }
  }
}

/** The user's own hand: compares it with examples it was shown, and says how much that comparison is worth. */
export class OwnHand {
  private reader: Reader | null = null
  constructor(readonly samples: HandSample[]) {}

  /**
   * The network, corrected by the nearest examples and by the reader, half each. One round of the user's examples
   * against the other: 76 % of the signs right with the comparison alone, 82 % with both and the lower limits.
   */
  correct(net: Pose, x: number[]): { pose: Pose; trust: number } | null {
    const mine = this.look(x)
    if (!mine) return null
    this.reader ??= new Reader(this.samples)
    const r = this.reader.read(x)
    const w = r.sure / 2
    const pose = { ...net }
    for (const k of Object.keys(net) as (keyof Pose)[]) pose[k] = (net[k] * (1 - mine.trust) + mine.pose[k] * mine.trust) * (1 - w) + r.pose[k] * w
    return { pose, trust: Math.max(mine.trust, r.sure) }
  }

  /** Null when too little was taught. `trust` falls to 0 for shapes unlike everything taught. */
  look(x: number[]): { pose: Pose; trust: number } | null {
    if (this.samples.length < NEAR * TAUGHT.length) return null
    const best: { d: number; sign: Taught }[] = []
    for (const s of this.samples) {
      const limit = best.length < NEAR ? Infinity : best[NEAR - 1]!.d
      let d = 0
      for (let i = 0; i < x.length && d < limit; i++) d += (x[i]! - s.x[i]!) ** 2
      if (d >= limit) continue
      best.push({ d, sign: s.sign })
      best.sort((a, b) => a.d - b.d)
      best.length = Math.min(best.length, NEAR)
    }
    const pose: Pose = { palm: 0, fist: 0, two: 0, point: 0, index: 0, middle: 0, pinky: 0 }
    for (const b of best) if (b.sign !== 'other') pose[b.sign] += 1 / best.length
    const d = Math.sqrt(best.reduce((n, b) => n + b.d, 0) / best.length / x.length)
    return { pose, trust: Math.exp(-((d / SPREAD) ** 2)) }
  }
}
