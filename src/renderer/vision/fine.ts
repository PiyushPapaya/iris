import type { InferenceSession } from 'onnxruntime-web/webgpu'
import { Pace } from '../../engine/pace'
import { onChip, type Chip } from './chip'

/**
 * RTMPose for hands (Apache-2.0). MediaPipe finds and follows a hand, this network then looks closely at it.
 * On 715 pictures with measured joints its points were 31 % closer than MediaPipe's, see scripts/train/README.md.
 */
type Ort = Pick<typeof import('onnxruntime-web/webgpu'), 'InferenceSession' | 'Tensor'>
type XY = readonly [x: number, y: number, ...rest: number[]]
/** Place in the picture and how sure the network is of this joint, 0 to 1. */
export type Joint = [x: number, y: number, sure: number]

const SIZE = 256
/** The network answers in half pixels. */
const BINS = 512
/** The hand with some air around it. */
const AIR = 1.3
const MEAN = [123.675, 116.28, 103.53]
const STD = [58.395, 57.12, 57.375]

/** A square around the hand, turned so that the wrist is below the middle knuckle. */
export interface Cut { x: number; y: number; zoom: number; cos: number; sin: number }
export function cutOf(hand: readonly XY[]): Cut {
  const [wrist, knuckle] = [hand[0]!, hand[9]!]
  const a = Math.atan2(knuckle[0] - wrist[0], wrist[1] - knuckle[1])
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  const xs = hand.map(([x, y]) => x * cos + y * sin)
  const ys = hand.map(([x, y]) => y * cos - x * sin)
  const [l, r, t, b] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  return { x: (l + r) / 2, y: (t + b) / 2, zoom: SIZE / (Math.max(r - l, b - t, 1) * AIR), cos, sin }
}

/** The peak of one row, between the bins. */
function peak(d: ArrayLike<number>, from: number): [at: number, height: number] {
  let m = from
  for (let i = from + 1; i < from + BINS; i++) if (d[i]! > d[m]!) m = i
  let sum = 0
  let at = 0
  for (let i = Math.max(from, m - 3); i <= Math.min(from + BINS - 1, m + 3); i++) {
    const w = Math.max(0, d[i]!)
    sum += w
    at += w * (i - from)
  }
  return [sum > 0 ? at / sum : m - from, d[m]!]
}

export function joints(x: ArrayLike<number>, y: ArrayLike<number>, c: Cut): Joint[] {
  return Array.from({ length: 21 }, (_, j): Joint => {
    const [px, sx] = peak(x, j * BINS)
    const [py, sy] = peak(y, j * BINS)
    const u = (px / 2 - SIZE / 2) / c.zoom + c.x
    const v = (py / 2 - SIZE / 2) / c.zoom + c.y
    return [u * c.cos - v * c.sin, u * c.sin + v * c.cos, Math.min(1, Math.max(0, Math.min(sx, sy)))]
  })
}

/** A hand seen this long ago says nothing about where its joints are now. */
const OLD_MS = 150
const place = (h: readonly XY[]): { at: XY; size: number } => ({
  at: [(h[5]![0] + h[9]![0]) / 2, (h[5]![1] + h[9]![1]) / 2],
  size: Math.max(Math.hypot(h[0]![0] - h[9]![0], h[0]![1] - h[9]![1]), Math.hypot(h[5]![0] - h[17]![0], h[5]![1] - h[17]![1]), 1)
})
/** Joints that are surer than this on average are no guess. */
export const CLEAR = 0.35
/**
 * Whether these are the joints of the hand that was there a picture ago. `near`: clearly seen, about as large and about where
 * it was. `far`: the same hand, but it moved so much that it was only half inside the cut-out. Null: a guess of the network.
 */
export function same(before: readonly XY[], now: readonly Joint[]): 'near' | 'far' | null {
  const [a, b] = [place(before), place(now)]
  const sure = now.reduce((n, q) => n + q[2], 0) / now.length
  if (sure <= CLEAR || b.size < a.size * 0.7 || b.size > a.size * 1.4) return null
  const way = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) / a.size
  return way < 0.3 ? 'near' : way < 1.3 ? 'far' : null
}

/**
 * A joint that is hidden jumps between two places that are both likely. It follows slower the less surely it was seen, within
 * the hand, so a hand that moves as a whole is not held back. A joint that is seen clearly is taken as it is.
 */
export class Calm {
  private readonly pace = new Pace()
  private last: { t: number; at: XY; form: [number, number][]; off: Joint[]; used: boolean }[] = []

  /**
   * Every second picture does without the network: its last correction is put on MediaPipe's points of this moment. That
   * doubles the pictures per second, which the cursor and the gestures need. Null when it is the network's turn.
   */
  guess(rough: readonly XY[], t: number): Joint[] | null {
    const { at, size } = place(rough)
    const l = this.last.find((x) => t - x.t < this.pace.limit(OLD_MS) && Math.hypot(x.at[0] - at[0], x.at[1] - at[1]) < size)
    if (!l || l.used) return null
    l.used = true
    return rough.map(([x, y], i): Joint => [x + l.off[i]![0] * size, y + l.off[i]![1] * size, l.off[i]![2]])
  }

  add(now: Joint[], t: number, rough: readonly XY[]): Joint[] {
    this.pace.see(t)
    const { at, size } = place(now)
    this.last = this.last.filter((l) => t - l.t < this.pace.limit(OLD_MS))
    const same = this.last.find((l) => l.t < t && Math.hypot(l.at[0] - at[0], l.at[1] - at[1]) < size)
    const form = now.map(([x, y, sure], i): [number, number] => {
      const p: [number, number] = [(x - at[0]) / size, (y - at[1]) / size]
      const b = same?.form[i]
      const k = Math.min(1, 0.3 + sure)
      return b ? [b[0] + (p[0] - b[0]) * k, b[1] + (p[1] - b[1]) * k] : p
    })
    const out = form.map(([x, y], i): Joint => [at[0] + x * size, at[1] + y * size, now[i]![2]])
    const k = place(rough).size
    const off = out.map(([x, y, sure], i): Joint => [(x - rough[i]![0]) / k, (y - rough[i]![1]) / k, sure])
    this.last = [...this.last.filter((l) => l !== same), { t, at, form, off, used: false }]
    return out
  }
}

export class FineHand {
  private readonly pen = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true })!
  private readonly input = new Float32Array(3 * SIZE * SIZE)
  private constructor(private readonly ort: Ort, private readonly net: InferenceSession, readonly chip: Chip) {}

  static async load(ort: Ort, url: string): Promise<FineHand> {
    const { net, chip } = await onChip(ort, url, { freeDimensionOverrides: { batch: 1 } }, 15, (n) => n.run({ input: new ort.Tensor('float32', new Float32Array(3 * SIZE * SIZE), [1, 3, SIZE, SIZE]) }))
    return new FineHand(ort, net, chip)
  }

  /** `hand` is where the hand roughly is, in pixels of the picture. */
  async look(picture: CanvasImageSource, hand: readonly XY[]): Promise<Joint[]> {
    const c = cutOf(hand)
    const g = this.pen
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = '#7b746a'
    g.fillRect(0, 0, SIZE, SIZE)
    g.setTransform(c.cos * c.zoom, -c.sin * c.zoom, c.sin * c.zoom, c.cos * c.zoom, SIZE / 2 - c.x * c.zoom, SIZE / 2 - c.y * c.zoom)
    g.drawImage(picture, 0, 0)
    const d = g.getImageData(0, 0, SIZE, SIZE).data
    const n = SIZE * SIZE
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) this.input[k * n + i] = (d[i * 4 + k]! - MEAN[k]!) / STD[k]!
    const tensor = new this.ort.Tensor('float32', this.input, [1, 3, SIZE, SIZE])
    const o = await this.net.run({ input: tensor })
    return joints(o['simcc_x']!.data as Float32Array, o['simcc_y']!.data as Float32Array, c)
  }

  close(): Promise<void> {
    return this.net.release()
  }
}
