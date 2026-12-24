/** Turns MediaPipe face landmarks into the small feature lists the engines use. */
type P = { x: number; y: number; z: number }
type Shapes = Record<string, number>

const mid = (a: P, b: P) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const len = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

/** Position of the iris between the eye corners, independent of head size and tilt. */
function iris(l: P[], centre: number, inner: number, outer: number): [number, number] {
  const a = l[outer]!
  const b = l[inner]!
  const m = mid(a, b)
  const w = len(a, b) || 1e-6
  const ux = (b.x - a.x) / w
  const uy = (b.y - a.y) / w
  const c = l[centre]!
  const dx = (c.x - m.x) / w
  const dy = (c.y - m.y) / w
  return [dx * ux + dy * uy, -dx * uy + dy * ux]
}

/** `m` is MediaPipe's column-major head pose matrix; its translation is in centimetres. */
export function gazeOf(l: P[], s: Shapes, m: ArrayLike<number>): number[] {
  const g = (k: string) => s[k] ?? 0
  const left = iris(l, 473, 362, 263)
  const right = iris(l, 468, 133, 33)
  const yaw = Math.atan2(m[8]!, m[10]!)
  const pitch = Math.asin(Math.max(-1, Math.min(1, -m[9]!)))
  const roll = Math.atan2(m[1]!, m[5]!)
  return [
    -left[0], left[1], right[0], right[1],
    g('eyeLookOutRight') - g('eyeLookInRight'), g('eyeLookDownRight') - g('eyeLookUpRight'),
    g('eyeLookInLeft') - g('eyeLookOutLeft'), g('eyeLookDownLeft') - g('eyeLookUpLeft'),
    yaw, pitch, roll, m[12]! / 50, m[13]! / 50, (m[14]! + 50) / 50
  ]
}

const LIPS = [61, 291, 0, 17, 13, 14, 39, 269, 181, 405]
const MOUTH = ['jawOpen', 'mouthClose', 'mouthFunnel', 'mouthPucker', 'mouthStretchLeft', 'mouthStretchRight', 'mouthSmileLeft', 'mouthRollLower', 'mouthRollUpper', 'mouthUpperUpLeft']

/** Lip outline relative to the nose, scaled by eye distance and levelled, plus mouth blendshapes. */
export function lipsOf(l: P[], s: Shapes): number[] {
  const nose = l[1]!
  const a = l[33]!
  const b = l[263]!
  const size = len(a, b) || 1e-6
  const c = (b.x - a.x) / size
  const n = (b.y - a.y) / size
  const pts = LIPS.flatMap((i) => {
    const x = (l[i]!.x - nose.x) / size
    const y = (l[i]!.y - nose.y) / size
    return [x * c + y * n, -x * n + y * c]
  })
  return [...pts, ...MOUTH.map((k) => (s[k] ?? 0) * 0.6)]
}
