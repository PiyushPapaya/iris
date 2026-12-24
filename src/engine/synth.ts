import type { HandPoints, VisionFrame } from '../shared/signals'

/** Synthetic landmarks for the simulator and the tests. They go through the same engines as real ones. */

export interface HandPose {
  pose: 'palm' | 'point' | 'fist' | 'two'
  pinch?: 'index' | 'middle' | 'ring'
  /** Thumb to finger distance in hand sizes while pinching. */
  gap?: number
  /** Position of the knuckles, in units of the image height. */
  x?: number
  y?: number
  /** Distance from wrist to middle knuckle. */
  scale?: number
}

export function synthHand(h: HandPose): HandPoints {
  const s = h.scale ?? 0.15
  const cx = h.x ?? 0.8
  const cy = h.y ?? 0.6
  const open = { palm: [1, 1, 1, 1], point: [1, 0, 0, 0], two: [1, 1, 0, 0], fist: [0, 0, 0, 0] }[h.pose]
  const spread = h.pose === 'two' ? 0.02 : 0.1
  const pts: [number, number][] = [[0.05, 1]]
  // Thumb: out to the side when open, across the palm in a fist.
  if (h.pose === 'fist') pts.push([-0.2, 0.75], [-0.3, 0.5], [-0.15, 0.35], [0.05, 0.3])
  else pts.push([-0.3, 0.75], [-0.55, 0.5], [-0.75, 0.3], [-0.95, 0.1])
  for (let f = 0; f < 4; f++) {
    const bx = -0.25 + f * 0.24
    const by = f === 3 ? 0.12 : 0
    const lean = (f - 1.2) * spread
    if (open[f]) pts.push([bx, by], [bx + lean, by - 0.45], [bx + lean * 1.6, by - 0.7], [bx + lean * 2, by - 0.95])
    else pts.push([bx, by], [bx, by - 0.28], [bx, by - 0.02], [bx, by + 0.18])
  }
  if (h.pinch) {
    const tip = { index: 8, middle: 12, ring: 16 }[h.pinch]
    const gap = h.gap ?? 0.18
    const t = { index: [-0.55, -0.35], middle: [-0.3, -0.45], ring: [-0.1, -0.4] }[h.pinch] as [number, number]
    pts[4] = t
    pts[tip] = [t[0] + gap, t[1]]
    pts[tip - 1] = [t[0] + gap + 0.1, t[1] - 0.2]
    if (h.pinch !== 'index') pts[8] = [-0.75, -0.95]
  }
  return pts.map(([x, y]) => [cx + (x + 0.13) * s, cy + y * s, 0])
}

export type SynthFace = NonNullable<VisionFrame['face']>
export function synthFace(over: Partial<SynthFace> = {}): SynthFace {
  return { confidence: 0.95, x: 0.8, y: 0.4, size: 0.3, gaze: gazeFeatures(0.5, 0.5), lips: new Array<number>(30).fill(0), blink: 0.05, browRaise: 0, jawOpen: 0, ...over }
}

/** Eye and head features for a look at screen position x/y (0 to 1; outside is off screen). */
export function gazeFeatures(x: number, y: number, rng?: () => number): number[] {
  const n = (a: number) => (rng ? (rng() - 0.5) * a : 0)
  const h = Math.max(-1.6, Math.min(1.6, x - 0.5))
  const v = Math.max(-1.6, Math.min(1.8, y - 0.5))
  // The eyes do most of the work on screen, the head takes over beyond it.
  const eh = Math.tanh(h * 1.2) / 1.2
  const ev = Math.tanh(v * 1.2) / 1.2
  return [
    eh * 0.22 + n(0.012), ev * 0.1 + n(0.012), eh * 0.21 + n(0.012), ev * 0.1 + n(0.012),
    eh * 0.8 + n(0.05), ev * 0.6 + n(0.05), eh * 0.78 + n(0.05), ev * 0.6 + n(0.05),
    h * 0.5 + n(0.02), v * 0.35 + n(0.02), n(0.01),
    h * 0.05 + n(0.01), v * 0.02 + n(0.01), n(0.01)
  ]
}

/** A repeatable mouth movement for each word, with natural variation in speed and strength. */
export function lipFrames(word: string, rng: () => number, speed = 1): number[][] {
  let seed = 7
  for (const c of word) seed = (seed * 31 + c.charCodeAt(0)) % 2147483647
  const own = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const keys = Array.from({ length: 4 + Math.floor(own() * 3) }, () => Array.from({ length: 30 }, () => (own() - 0.5) * 0.5))
  const shape = [new Array<number>(30).fill(0), ...keys, new Array<number>(30).fill(0)]
  const frames = Math.round((26 * speed) * (0.92 + rng() * 0.16))
  const gain = 0.92 + rng() * 0.16
  const rest = Array.from({ length: 6 }, () => Array.from({ length: 30 }, () => (rng() - 0.5) * 0.004))
  const move = Array.from({ length: frames }, (_, i) => {
    const p = (i / (frames - 1)) * (shape.length - 1)
    const k = Math.min(shape.length - 2, Math.floor(p))
    const u = (1 - Math.cos((p - k) * Math.PI)) / 2
    return shape[k]!.map((a, d) => (a + (shape[k + 1]![d]! - a) * u) * gain + (rng() - 0.5) * 0.02)
  })
  return [...rest, ...move, ...rest]
}
