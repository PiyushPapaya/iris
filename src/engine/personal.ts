import type { HandPoints } from '../shared/signals'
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

/** The user's own hand: compares it with examples it was shown, and says how much that comparison is worth. */
export class OwnHand {
  constructor(readonly samples: HandSample[]) {}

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
