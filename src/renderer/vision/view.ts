import { FaceLandmarker } from '@mediapipe/tasks-vision'
import { SEEN_NAMES, THING_NAMES } from '../../shared/labels'
import { neck, SEEN } from '../../engine/body'
import type { Body, Thing, VisionFrame } from '../../shared/signals'
import { drawHand } from './skin'

/**
 * The live view is drawn in the window that owns the camera. A picture goes from the camera to the
 * canvas and is replaced by the next one. Copies only go to the threads of this window; it is never sent or stored.
 */
export type Box = [x: number, y: number, width: number, height: number, score: number]
type Model = 'camera' | 'face' | 'hands' | 'body' | 'look' | 'phone'
type P = { x: number; y: number }

export const stage: { canvas: HTMLCanvasElement | null; picture: boolean } = { canvas: null, picture: true }
let close: (() => void) | null = null
let open = false

/** scripts/speed.mjs asks for this list. `age` is that of the picture. Numbers only. */
export function trace(part: string, ms: number, age: number | null = null): void {
  ;(globalThis as { irisTrace?: unknown[] }).irisTrace?.push([part, performance.now(), ms, age])
}
const log: Record<Model, { t: number; ms: number; age: number }[]> = { camera: [], face: [], hands: [], body: [], look: [], phone: [] }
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

/** From ear to ear around the chin, its left and right corner, and what the outline needs over the forehead. */
const JAW = [454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234]
const CORNERS = [397, 172] as const
const FOREHEAD = [234, 127, 162, 21, 54, 103, 67, 109, 10, 338, 297, 332, 284, 251, 389, 356, 454]
/** Along the lower edge and back along the upper one. */
const BROWS = [[46, 53, 52, 65, 55, 107, 66, 105, 63, 70], [276, 283, 282, 295, 285, 336, 296, 334, 293, 300]]
const NOSE = [[168, 6, 197, 195, 5, 4], [129, 98, 97, 2, 326, 327, 358]]
const EYES = [[33, 160, 158, 133, 153, 144], [362, 385, 387, 263, 373, 380]]
const LIPS = [[61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146], [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95]]
/** The iris centre and four points on its edge. */
const IRIS = [468, 473]

/** Picture heights per millisecond. Slower points rest. */
const MOVING = 0.00012
const AHEAD_MS = 160
/** Models run at different rates, so the last result of each stays until the next one. `aim` is the line of sight, right and down, 0 into the camera. */
const seen: { face: P[] | null; plain: NonNullable<VisionFrame['face']> | null; aim: number[] | null; hands: NonNullable<VisionFrame['hands']>; phones: Box[]; things: Thing[]; around: NonNullable<VisionFrame['around']>; body: { at: number; now: Body; speed: [number, number][] } | null } = { face: null, plain: null, aim: null, hands: [], phones: [], things: [], around: [], body: null }

/** Takes over what a network found. It is drawn on the pictures from now on. */
export function take(f: Partial<VisionFrame>, outline?: P[] | null, phones?: Box[]): void {
  if (outline !== undefined) seen.face = outline
  if (f.face !== undefined) seen.plain = f.face
  if (f.face === null) seen.aim = null
  const { sight } = f
  if (sight?.face.ray) seen.aim = [sight.face.ray[0]!, -sight.face.ray[1]!].map((cm) => cm / Math.hypot(cm, 50 - sight.face.gaze[13]! * 50))
  if (f.hands !== undefined) seen.hands = f.hands
  if (phones !== undefined) seen.phones = phones
  if (f.body !== undefined) {
    const now = performance.now()
    const old = seen.body
    // The body is looked at a few times per second. In between its points go on as they were moving.
    seen.body = f.body && { at: now, now: f.body, speed: f.body.map(([x, y], i) => {
      const before = old && now - old.at < 400 ? old.now[i]! : null
      const v: [number, number] = before ? [(x - before[0]) / (now - old!.at), (y - before[1]) / (now - old!.at)] : [0, 0]
      return Math.hypot(...v) > MOVING ? v : [0, 0]
    }) }
  }
  if (f.things !== undefined) seen.things = f.things
  if (f.around !== undefined) seen.around = f.around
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
  const path = (pts: [number, number][], shut: boolean, strength = 1) => {
    g.beginPath()
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    if (shut) g.closePath()
    // A dark edge keeps the white line readable on any picture.
    g.strokeStyle = `rgba(0,0,0,${0.45 * strength})`
    g.lineWidth = 4 * u
    g.stroke()
    g.strokeStyle = `rgba(255,255,255,${strength})`
    g.lineWidth = 1.5 * u
    g.stroke()
  }
  const dot = (x: number, y: number, r: number) => {
    g.beginPath()
    g.arc(x, y, r * u, 0, 7)
    g.fillStyle = '#fff'
    g.fill()
  }

  if (seen.body) drawBody(g, H, u)
  if (seen.face) {
    const at = (i: number): [number, number] => [(1 - seen.face![i]!.x) * W, seen.face![i]!.y * H]
    path(FOREHEAD.map(at), false, 0.35)
    path(JAW.map(at), false)
    for (const e of EYES) path(e.map(at), true)
    for (const b of BROWS) {
      path(b.map(at), true, 0.7)
      g.fillStyle = 'rgba(255,255,255,0.45)'
      g.fill()
    }
    for (const n of NOSE) path(n.map(at), false, 0.7)
    for (const l of LIPS) path(l.map(at), true)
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
  // A hand that is seen badly or only guessed is drawn faintly. Iris learns nothing from it.
  for (const h of seen.hands) drawHand(g, h.points, H, h.guessed ? 0 : h.sure === undefined ? 1 : 0.3 + h.sure)
  // What is only shown is only written, without a box over half the picture.
  g.font = `400 ${13 * u}px 'Geist Variable', sans-serif`
  for (const { name, box } of seen.around) {
    const text = SEEN_NAMES[name]
    const [x, y] = [(box[0] + box[2] / 2) * H - g.measureText(text).width / 2, (box[1] + Math.min(box[3] / 2, 0.12)) * H]
    g.fillStyle = 'rgba(0,0,0,0.6)'
    g.fillText(text, x + u, y + u)
    g.fillStyle = 'rgba(255,255,255,0.85)'
    g.fillText(text, x, y)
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
/** Shoulders, arms and the neck, as soft shapes with an edge. What was not seen is left out. */
function drawBody(g: CanvasRenderingContext2D, H: number, u: number): void {
  const b = seen.body!
  const ahead = Math.min(performance.now() - b.at, AHEAD_MS)
  const at = b.now.map(([x, y, v], i): [number, number, number] => [(x + b.speed[i]![0] * ahead) * H, (y + b.speed[i]![1] * ahead) * H, v])
  // The wrist of the body and that of the hand are one point, and the hand knows it better.
  for (const [i, side] of [[4, 'left'], [5, 'right']] as const) {
    const h = seen.hands.find((x) => x.side === side)
    if (h) at[i] = [h.points[0]![0] * H, h.points[0]![1] * H, 1]
  }
  const [l, r] = [at[0]!, at[1]!]
  const both = l[2] >= SEEN && r[2] >= SEEN
  const wide = both ? Math.hypot(l[0] - r[0], l[1] - r[1]) : 0.45 * H
  const fill = 'rgba(255,255,255,0.13)'
  const limb = (a: number[], c: number[], ra: number, rc: number) => {
    const n = Math.atan2(c[1]! - a[1]!, c[0]! - a[0]!)
    g.beginPath()
    g.arc(a[0]!, a[1]!, ra, n + Math.PI / 2, n - Math.PI / 2)
    g.arc(c[0]!, c[1]!, rc, n - Math.PI / 2, n + Math.PI / 2)
    g.closePath()
    g.fillStyle = fill
    g.fill()
    g.strokeStyle = 'rgba(0,0,0,0.35)'
    g.lineWidth = 3.5 * u
    g.stroke()
    g.strokeStyle = 'rgba(255,255,255,0.8)'
    g.lineWidth = 1.3 * u
    g.stroke()
  }
  for (const [s, e, w] of [[0, 2, 4], [1, 3, 5]] as const) {
    if (at[s]![2] >= SEEN && at[e]![2] >= SEEN) limb(at[s]!, at[e]!, wide * 0.13, wide * 0.095)
    if (at[e]![2] >= SEEN && at[w]![2] >= SEEN) limb(at[e]!, at[w]!, wide * 0.09, wide * 0.06)
  }
  if (!both || !seen.face) return
  const W = g.canvas.width
  const jaw = CORNERS.map((i): [number, number] => [(1 - seen.face![i]!.x) * W, seen.face![i]!.y * H]) as [[number, number], [number, number]]
  // Mirrored: the left shoulder is on the left of the picture, and so has to be its corner of the jaw.
  if ((jaw[0][0] < jaw[1][0]) !== (l[0] < r[0])) jaw.reverse()
  const [a, c] = neck(jaw, l, r) as [[number, number][], [number, number][]]
  const outer = (s: number[]): [number, number] => [s[0]!, s[1]! - wide * 0.13]
  g.beginPath()
  ;[...a, outer(l)].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.lineTo(...outer(r))
  ;[...c].reverse().forEach(([x, y]) => g.lineTo(x, y))
  g.closePath()
  g.fillStyle = fill
  g.fill()
  for (const [line, s] of [[a, l], [c, r]] as const) {
    g.beginPath()
    ;[...line, outer(s)].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.strokeStyle = 'rgba(0,0,0,0.35)'
    g.lineWidth = 3.5 * u
    g.stroke()
    g.strokeStyle = 'rgba(255,255,255,0.9)'
    g.lineWidth = 1.4 * u
    g.stroke()
  }
}
const circle = (x: number, y: number, a: number, b: number): [number, number][] => Array.from({ length: 32 }, (_, i) => [x + Math.cos((i * Math.PI) / 16) * a, y + Math.sin((i * Math.PI) / 16) * b])
