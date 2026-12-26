import { HAND_SIGNS, type HandSign } from '../shared/settings'
import type { HandPoints } from '../shared/signals'
import { limitAt } from './pace'
import { shapeOf, type OwnHand } from './personal'
import raw from './nets.json' with { type: 'json' }

/**
 * Two small networks trained on public recordings of real people, see scripts/train.
 * They get hand landmarks and nothing else, and run in well under a millisecond.
 */
type Tensor = { shape: number[]; v: Float32Array }
const unpack = (list: unknown): Tensor[] => (list as [number[], string][]).map(([shape, b]) => {
  const s = atob(b)
  return { shape, v: new Float32Array(Uint8Array.from(s, (c) => c.charCodeAt(0)).buffer) }
})
const POSE = unpack(raw.pose)
const SWIPE = unpack(raw.swipe)
const SIGNS = unpack(raw.signs)

function linear(x: Float32Array, w: Tensor, b: Tensor, relu: boolean): Float32Array {
  const [n, m] = w.shape as [number, number]
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let s = b.v[i]!
    for (let j = 0; j < m; j++) s += w.v[i * m + j]! * x[j]!
    out[i] = relu && s < 0 ? 0 : s
  }
  return out
}
/** One dimension over time, no padding, followed by a ReLU. */
function conv(x: Float32Array[], w: Tensor, b: Tensor): Float32Array[] {
  const [n, m, k] = w.shape as [number, number, number]
  return Array.from({ length: x.length - k + 1 }, (_, t) => {
    const out = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      let s = b.v[i]!
      for (let j = 0; j < m; j++) for (let q = 0; q < k; q++) s += w.v[(i * m + j) * k + q]! * x[t + q]![j]!
      out[i] = Math.max(0, s)
    }
    return out
  })
}
function softmax(x: Float32Array): number[] {
  const top = Math.max(...x)
  const e = [...x].map((v) => Math.exp(v - top))
  const sum = e.reduce((a, b) => a + b, 0)
  return e.map((v) => v / sum)
}

/** Both hands are looked at as if they were the same one, without their place and size. */
function flat(p: HandPoints, size: number): Float32Array {
  const cx = (p[5]![0] + p[9]![0]) / 2
  const cy = (p[5]![1] + p[9]![1]) / 2
  const side = p[5]![0] > p[17]![0] ? -1 : 1
  return Float32Array.from(p.flatMap((q) => [((q[0] - cx) / size) * side, (q[1] - cy) / size]))
}

export type Pose = Record<'palm' | 'fist' | 'two' | 'point' | 'index' | 'middle' | 'pinky', number>
/** How much a hand looks like each known shape, 0 to 1. `index`, `middle` and `pinky` are that finger touching the thumb. The rest is "something else". */
export function netPose(p: HandPoints, size: number): Pose {
  const o = layers(POSE, flat(p, size))
  return { palm: o[1]!, fist: o[2]!, two: o[3]!, point: o[4]!, index: o[5]!, middle: o[6]!, pinky: o[7]! }
}

const layers = (net: Tensor[], x: Float32Array): number[] => {
  const [w1, b1, w2, b2, w3, b3] = net as [Tensor, Tensor, Tensor, Tensor, Tensor, Tensor]
  return softmax(linear(linear(linear(x, w1, b1, true), w2, b2, true), w3, b3, false))
}

/** From here on a thumb or a victory sign counts. On HaGRID 94 to 97 % of them got here, and 2 of 10,000 other signs. */
export const SIGN_LIMIT = 0.9
/** Signs that need a network of their own, so that the shapes everything else depends on stay as they were measured. */
export function signOf(p: HandPoints, size: number): { id: HandSign; score: number } {
  const o = layers(SIGNS, flat(p, size)).slice(1)
  const score = Math.max(...o)
  return { id: HAND_SIGNS[o.indexOf(score)]!, score }
}

let own: OwnHand | null = null
/** The user's own examples, if there are any. */
export const ownHand = (): OwnHand | null => own
export const setOwnHand = (h: OwnHand | null): void => void (own = h)

/** The network, corrected by the user's own examples where the hand looks like one of them. */
export function poseOf(p: HandPoints, size: number): { pose: Pose; trust: number } {
  const net = netPose(p, size)
  return own?.correct(net, shapeOf(p, size)) ?? { pose: net, trust: 0 }
}

/** How sure a sign and a pinch have to be. Whoever taught the own hand is read well enough for less. */
const STRICT = { sign: 0.8, pinch: 0.6 }
const TAUGHT_LIMITS = { sign: 0.6, pinch: 0.5 }
export const limits = (taught = own !== null): { sign: number; pinch: number } => (taught ? TAUGHT_LIMITS : STRICT)

export const SWIPES = ['swipeUp', 'swipeDown', 'swipeLeft', 'swipeRight'] as const
export type Swipe = (typeof SWIPES)[number]
const N = 20
const STEP_MS = 1000 / 30
const LIMIT = 0.85
const REST_MS = 600
/** The hand comes back after a swipe. That is not a swipe the other way. */
const BACK_MS = 1200
const OPPOSITE: Record<Swipe, Swipe> = { swipeUp: 'swipeDown', swipeDown: 'swipeUp', swipeLeft: 'swipeRight', swipeRight: 'swipeLeft' }

/** Watches the last two thirds of a second of one hand and says when it swiped. */
export class SwipeDetector {
  /** The strongest direction right now, for the live view. */
  best: { id: Swipe; score: number } | null = null
  private seen: { t: number; p: HandPoints | null }[] = []
  private streak = { id: null as Swipe | null, n: 0 }
  private last = { id: null as Swipe | null, at: -1e9 }

  reset(): void {
    this.seen = []
    this.streak = { id: null, n: 0 }
    this.best = null
  }

  add(p: HandPoints | null, size: (p: HandPoints) => number, t: number): Swipe | null {
    const gap = t - (this.seen.at(-1)?.t ?? t)
    this.seen = [...this.seen.filter((s) => t - s.t < (N + 4) * STEP_MS), { t, p }]
    const x = this.input(size, t)
    if (!x) {
      this.best = null
      this.streak = { id: null, n: 0 }
      return null
    }
    const [wa, ba, wb, bb, wc, bc, wd, bd] = SWIPE as [Tensor, Tensor, Tensor, Tensor, Tensor, Tensor, Tensor, Tensor]
    const h = conv(conv(x.map((r) => linear(r, wa, ba, true)), wb, bb), wc, bc)
    const top = h[0]!.map((_, i) => Math.max(...h.map((r) => r[i]!)))
    const o = softmax(linear(Float32Array.from([...top, ...h.at(-1)!]), wd, bd, false)).slice(1)
    const k = o.indexOf(Math.max(...o))
    const id = SWIPES[k]!
    this.best = { id, score: o[k]! }
    if (o[k]! < LIMIT) {
      this.streak = { id: null, n: 0 }
      return null
    }
    this.streak = { id, n: this.streak.id === id ? this.streak.n + 1 : 1 }
    // Two pictures in a row, or one when the camera is slow.
    return this.streak.n < (gap > 50 ? 1 : 2) ? null : this.take(id, t)
  }

  /** One swipe at a time, and none for the way back. Also for swipes that the user taught. */
  take(id: Swipe, t: number): Swipe | null {
    if (t - this.last.at < REST_MS) return null
    if (this.last.id === OPPOSITE[id] && t - this.last.at < BACK_MS) return null
    this.last = { id, at: t }
    return id
  }

  /** The hand on an even time grid: shape, way to its present place, speed, and whether it was seen at all. */
  private input(size: (p: HandPoints) => number, now: number): Float32Array[] | null {
    const hole = limitAt(90, this.seen.map((s) => s.t))
    const grid = Array.from({ length: N }, (_, i) => {
      const t = now - (N - 1 - i) * STEP_MS
      const s = this.seen.findLast((q) => q.t <= t + 8)
      return s && t - s.t < hole ? s.p : null
    })
    if (grid.slice(-4).every((p) => p === null)) return null
    let hold = grid.find((p) => p !== null)!
    const hands = grid.map((p) => (hold = p ?? hold))
    const sizes = hands.map(size).sort((a, b) => a - b)
    const m = Math.max((sizes[N / 2 - 1]! + sizes[N / 2]!) / 2, 1e-3)
    const at = hands.map((p) => [(p[5]![0] + p[9]![0]) / 2, (p[5]![1] + p[9]![1]) / 2] as const)
    const end = at[N - 1]!
    return hands.map((p, i) => {
      const [ax, ay] = at[i]!
      const [bx, by] = at[Math.max(0, i - 1)]!
      return Float32Array.from([...p.flatMap((q) => [(q[0] - ax) / m, (q[1] - ay) / m]), (ax - end[0]) / m, (ay - end[1]) / m, ((ax - bx) / m) * 4, ((ay - by) / m) * 4, grid[i] ? 1 : 0])
    })
  }
}
