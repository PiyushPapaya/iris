import type { HandPoints, VisionFrame } from '../shared/signals'
import raw from './hands.json' with { type: 'json' }

/** Synthetic landmarks for the simulator and the tests. They go through the same engines as real ones. */

export interface HandPose {
  pose: 'palm' | 'point' | 'fist' | 'two' | 'thumbUp' | 'thumbDown' | 'victory'
  pinch?: 'index' | 'middle' | 'pinky'
  /** Thumb to finger distance in hand sizes while pinching. */
  gap?: number
  /** Position of the knuckles, in units of the image height. */
  x?: number
  y?: number
  /** Distance from wrist to middle knuckle. */
  scale?: number
}

/** Average shape of many real hands per sign, see scripts/train. The origin lies between the index and middle knuckle. */
const HANDS = raw as unknown as Record<HandPose['pose'] | NonNullable<HandPose['pinch']>, [number, number][]>

export function synthHand(h: HandPose): HandPoints {
  const s = h.scale ?? 0.15
  const pts = HANDS[h.pinch ?? h.pose].map((p): [number, number] => [...p])
  if (h.pinch) {
    // The thumb closes the wanted gap or leaves it open.
    const tip = pts[{ index: 8, middle: 12, pinky: 20 }[h.pinch]]!
    const [x, y] = [pts[4]![0] - tip[0], pts[4]![1] - tip[1]]
    const k = (h.gap ?? 0.18) / Math.hypot(x, y)
    pts[4] = [tip[0] + x * k, tip[1] + y * k]
  }
  return pts.map(([x, y]) => [(h.x ?? 0.8) + x * s, (h.y ?? 0.6) + y * s, 0])
}

export type SynthFace = NonNullable<VisionFrame['face']>
export function synthFace(over: Partial<SynthFace> = {}): SynthFace {
  return { confidence: 0.95, x: 0.8, y: 0.4, size: 0.3, gaze: gazeFeatures(0.5, 0.5), lips: new Array<number>(30).fill(0), blink: 0.05, browRaise: 0, jawOpen: 0, signs: { brows: [0.05, 0.08, 0.08], lids: [0.1, 0.1], smile: 0.02, up: 0.05 }, ...over }
}

/** Eye and head features for a look at screen position x/y (0 to 1; outside is off screen). */
export function gazeFeatures(x: number, y: number, rng?: () => number): number[] {
  const n = (a: number) => (rng ? (rng() - 0.5) * a : 0)
  const h = Math.max(-1.6, Math.min(1.6, x - 0.5))
  const v = Math.max(-1.6, Math.min(1.8, y - 0.5))
  // The eyes do most of the work on screen, the head takes over beyond it.
  const eh = Math.tanh(h * 1.2) / 1.2
  const ev = Math.tanh(v * 1.2) / 1.2
  const lid = 0.3 - ev * 0.12
  const base = [
    eh * 0.22 + n(0.012), ev * 0.1 + n(0.012), eh * 0.21 + n(0.012), ev * 0.1 + n(0.012),
    eh * 0.8 + n(0.05), ev * 0.6 + n(0.05), eh * 0.78 + n(0.05), ev * 0.6 + n(0.05),
    h * 0.5 + n(0.02), v * 0.35 + n(0.02), n(0.01),
    h * 0.05 + n(0.01), v * 0.02 + n(0.01), n(0.01)
  ]
  const eye = () => [lid + n(0.01), lid / 2 + ev * 0.05 + n(0.01), lid / 2 - ev * 0.05 + n(0.01)]
  return [...base, ...eye(), ...eye(), h * 1.4 + n(0.05), v + n(0.05), (base[0]! + base[2]!) / 2, (base[1]! + base[3]!) / 2, (base[4]! + base[6]!) / 2, (base[5]! + base[7]!) / 2, base[8]!, base[9]!]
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
