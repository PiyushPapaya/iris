import { FaceLandmarker } from '@mediapipe/tasks-vision'
import { THING_NAMES } from '../../shared/labels'
import type { Thing, VisionFrame } from '../../shared/signals'

/**
 * The live view is drawn in the window that owns the camera. A picture goes from the camera to the
 * canvas and is replaced by the next one. Copies only go to the threads of this window; it is never sent or stored.
 */
export type Box = [x: number, y: number, width: number, height: number, score: number]
type Model = 'camera' | 'face' | 'hands' | 'look' | 'phone'
type P = { x: number; y: number }

export const stage: { canvas: HTMLCanvasElement | null; picture: boolean } = { canvas: null, picture: true }
let close: (() => void) | null = null
let open = false

/** scripts/speed.mjs asks for this list. `age` is that of the picture. Numbers only. */
export function trace(part: string, ms: number, age: number | null = null): void {
  ;(globalThis as { irisTrace?: unknown[] }).irisTrace?.push([part, performance.now(), ms, age])
}
const log: Record<Model, { t: number; ms: number; age: number }[]> = { camera: [], face: [], hands: [], look: [], phone: [] }
/** `t0` is when the picture arrived. */
export function ran(m: Model, ms: number, t0: number): void {
  const now = performance.now()
  log[m] = [...log[m].filter((x) => now - x.t < 3000), { t: now, ms, age: now - t0 }]
  if (m !== 'camera') trace(m, ms, now - t0)
}
/** Real runs per second over the last three seconds, how long one takes and how old its picture is when the answer is there. */
export function stats(m: Model): { rate: number; ms: number; age: number } | null {
  const l = log[m].filter((x) => performance.now() - x.t < 3000)
  const mean = (k: 'ms' | 'age') => l.reduce((n, x) => n + x[k], 0) / l.length
  return l.length < 2 ? null : { rate: ((l.length - 1) * 1000) / (l.at(-1)!.t - l[0]!.t), ms: mean('ms'), age: mean('age') }
}

export function setView(on: boolean): void {
  if (on === open) return
  open = on
  if (!on) {
    close?.()
    close = null
    stage.canvas = null
    return
  }
  void import('./LiveView').then((m) => m.mount()).then((c) => {
    if (open) close = c
    else c()
  })
}

const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
const EYES = [[33, 160, 158, 133, 153, 144], [362, 385, 387, 263, 373, 380]]
const LIPS = [61, 39, 0, 269, 291, 405, 17, 181]
/** The iris centre and four points on its edge. */
const IRIS = [468, 473]
const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]]

/** Models run at different rates, so the last result of each stays until the next one. `aim` is the line of sight, right and down, 0 into the camera. */
const seen: { face: P[] | null; plain: NonNullable<VisionFrame['face']> | null; aim: number[] | null; hands: NonNullable<VisionFrame['hands']>; phones: Box[]; things: Thing[] } = { face: null, plain: null, aim: null, hands: [], phones: [], things: [] }

/** Takes over what a network found. It is drawn on the pictures from now on. */
export function take(f: Partial<VisionFrame>, outline?: P[] | null, phones?: Box[]): void {
  if (outline !== undefined) seen.face = outline
  if (f.face !== undefined) seen.plain = f.face
  if (f.face === null) seen.aim = null
  const { sight } = f
  if (sight?.face.ray) seen.aim = [sight.face.ray[0]!, -sight.face.ray[1]!].map((cm) => cm / Math.hypot(cm, 50 - sight.face.gaze[13]! * 50))
  if (f.hands !== undefined) seen.hands = f.hands
  if (phones !== undefined) seen.phones = phones
  if (f.things !== undefined) seen.things = f.things
}

/** Draws every picture of the camera, with the last answer of each network. */
export function drawPicture(frame: VideoFrame | null): void {
  if (frame) ran('camera', 0, performance.now())
  const c = stage.canvas
  const g = c?.getContext('2d')
  if (!c || !g) return
  const W = frame?.displayWidth ?? 640
  const H = frame?.displayHeight ?? 480
  if (c.width !== W || c.height !== H) Object.assign(c, { width: W, height: H })
  g.fillStyle = '#0b0b0c'
  g.fillRect(0, 0, W, H)
  if (frame && stage.picture) {
    g.save()
    g.translate(W, 0)
    g.scale(-1, 1)
    g.drawImage(frame, 0, 0, W, H)
    g.restore()
  }
  const u = H / 480
  g.lineCap = g.lineJoin = 'round'
  const path = (pts: [number, number][], shut: boolean) => {
    g.beginPath()
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    if (shut) g.closePath()
    // A dark edge keeps the white line readable on any picture.
    g.strokeStyle = 'rgba(0,0,0,0.45)'
    g.lineWidth = 4 * u
    g.stroke()
    g.strokeStyle = '#fff'
    g.lineWidth = 1.5 * u
    g.stroke()
  }
  const dot = (x: number, y: number, r: number) => {
    g.beginPath()
    g.arc(x, y, r * u, 0, 7)
    g.fillStyle = '#fff'
    g.fill()
  }

  if (seen.face) {
    const at = (i: number): [number, number] => [(1 - seen.face![i]!.x) * W, seen.face![i]!.y * H]
    path(OVAL.map(at), true)
    for (const e of EYES) path(e.map(at), true)
    path(LIPS.map(at), true)
    g.beginPath()
    for (const { start, end } of FaceLandmarker.FACE_LANDMARKS_TESSELATION) {
      g.moveTo(...at(start))
      g.lineTo(...at(end))
    }
    g.strokeStyle = 'rgba(255,255,255,0.28)'
    g.lineWidth = 0.6 * u
    g.stroke()
    for (const i of IRIS) {
      const [x, y] = at(i)
      dot(x, y, 1.5)
      const r = [1, 2, 3, 4].reduce((n, k) => n + Math.hypot(at(i + k)[0] - x, at(i + k)[1] - y) / 4, 0)
      path(circle(x, y, r, r), true)
    }
    if (seen.aim) for (const i of IRIS) {
      const [x, y] = at(i)
      path([[x, y], [x + seen.aim[0]! * 160 * u, y + seen.aim[1]! * 160 * u]], false)
    }
  } else if (!frame && seen.plain) path(circle(seen.plain.x * H, seen.plain.y * H, (seen.plain.size * H) * 0.4, (seen.plain.size * H) / 2), true)
  for (const h of seen.hands) {
    const at = (i: number): [number, number] => [h.points[i]![0] * H, h.points[i]![1] * H]
    // A hand that is seen badly is drawn faintly. Iris learns nothing from it.
    g.globalAlpha = h.sure === undefined ? 1 : Math.min(1, 0.3 + h.sure)
    for (const b of BONES) path(b.map(at), false)
    for (let i = 0; i < 21; i++) dot(...at(i), 2.5)
    g.globalAlpha = 1
  }
  const p = seen.phones[0]
  const named: [string, number, number[]][] = [...seen.things.map((x): [string, number, number[]] => [THING_NAMES[x.kind], x.score, x.box]), ...(p && p[4] >= 0.35 ? [['Phone', p[4], p] as [string, number, number[]]] : [])]
  for (const [name, score, box] of named) {
    const [x, y, w, h] = box.map((v) => v * H) as unknown as Box
    path([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true)
    const text = `${name} ${Math.round(score * 100)} %`
    g.font = `500 ${14 * u}px 'Geist Variable', sans-serif`
    const wide = g.measureText(text).width + 12 * u
    const top = Math.max(0, y - 24 * u)
    g.fillStyle = '#fff'
    g.fillRect(x, top, wide, 22 * u)
    g.fillStyle = '#000'
    g.fillText(text, x + 6 * u, top + 16 * u)
  }
}
const circle = (x: number, y: number, a: number, b: number): [number, number][] => Array.from({ length: 32 }, (_, i) => [x + Math.cos((i * Math.PI) / 16) * a, y + Math.sin((i * Math.PI) / 16) * b])
