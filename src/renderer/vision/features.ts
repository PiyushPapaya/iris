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

/** Lid opening and the way from the upper lid to the iris to the lower lid, in eye widths. Most of looking up and down shows here. */
function lids(l: P[], centre: number, outer: number, inner: number, up: number[], low: number[]): number[] {
  const a = l[outer]!
  const b = l[inner]!
  const w = len(a, b) || 1e-6
  let nx = -(b.y - a.y) / w
  let ny = (b.x - a.x) / w
  if (ny < 0) [nx, ny] = [-nx, -ny]
  const on = (p: { x: number; y: number }) => (p.x * nx + p.y * ny) / w
  const avg = (ids: number[]) => ids.reduce((s, i) => s + on(l[i]!), 0) / ids.length
  const [u, d, c] = [avg(up), avg(low), on(l[centre]!)]
  return [d - u, c - u, d - c]
}

/** `m` is MediaPipe's column-major head pose matrix; its translation is in centimetres. */
export function gazeOf(l: P[], s: Shapes, m: ArrayLike<number>): number[] {
  const g = (k: string) => s[k] ?? 0
  const left = iris(l, 473, 362, 263)
  const right = iris(l, 468, 133, 33)
  const yaw = Math.atan2(m[8]!, m[10]!)
  const pitch = Math.asin(Math.max(-1, Math.min(1, -m[9]!)))
  const roll = Math.atan2(m[1]!, m[5]!)
  const look = [
    g('eyeLookOutRight') - g('eyeLookInRight'), g('eyeLookDownRight') - g('eyeLookUpRight'),
    g('eyeLookInLeft') - g('eyeLookOutLeft'), g('eyeLookDownLeft') - g('eyeLookUpLeft')
  ] as const
  // The nose line meets the plane of the camera here, in units of 20 cm.
  const reach = Math.abs(m[10]!) > 0.2 ? m[14]! / m[10]! : 0
  const far = -m[14]! / 50
  return [
    -left[0], left[1], right[0], right[1], ...look,
    yaw, pitch, roll, m[12]! / 50, m[13]! / 50, (m[14]! + 50) / 50,
    ...lids(l, 468, 33, 133, [159, 158, 160], [145, 153, 144]), ...lids(l, 473, 263, 362, [386, 385, 387], [374, 380, 373]),
    (m[12]! - m[8]! * reach) / 20, (m[13]! - m[9]! * reach) / 20,
    ((right[0] - left[0]) / 2) * far, ((left[1] + right[1]) / 2) * far, ((look[0] + look[2]) / 2) * far, ((look[1] + look[3]) / 2) * far, yaw * far, pitch * far
  ]
}

/** MediaPipe's head pose assumes a camera that sees this many degrees from top to bottom. */
export const LENS = 2 * Math.tan((31.5 * Math.PI) / 180)
/** How wide the face would be from the front, in picture heights. */
export const headWidth = (m: ArrayLike<number>): number => HEAD_CM / LENS / Math.max(5, -m[14]!)
const HEAD_CM = 14

const flat = (a: number) => Math.tan(Math.max(-1.2, Math.min(1.2, a)))
/**
 * The line of sight that `look.ts` found, followed to the plane of the camera, in centimetres from the camera: the network
 * measures from the line between face and camera, so moving the head hardly changes it. Then where the
 * head is and how it is turned, scaled so that the fit in engine/gaze.ts can weigh all six alike.
 */
export function rayOf([pitch, yaw]: readonly [number, number], m: ArrayLike<number>): number[] {
  // The face was levelled for the network.
  const roll = -Math.atan2(m[1]!, m[5]!)
  const [c, s] = [Math.cos(roll), Math.sin(roll)]
  const z = -m[14]!
  const deg = 180 / Math.PI
  return [
    z * flat(yaw * c - pitch * s), z * flat(yaw * s + pitch * c), m[12]! * 0.3, m[13]! * 0.3,
    Math.atan2(m[8]!, m[10]!) * deg * 0.2, Math.asin(Math.max(-1, Math.min(1, -m[9]!))) * deg * 0.2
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
