import { FaceLandmarker, FilesetResolver, GestureRecognizer, HandLandmarker, ObjectDetector, type ObjectDetectorResult } from '@mediapipe/tasks-vision'
import { FACE_POINTS, RECOGNIZED, SHAPES, type RecFrame } from '../../shared/recording'
import type { CameraStatus, VisionFrame, VisionRates } from '../../shared/signals'
import { THINGS, type ThingKind } from '../../shared/signals'
import { ThingTracker } from '../../engine/things'
import { gazeOf, lipsOf, rayOf } from './features'
import { Calm, FineHand } from './fine'
import { FineLook } from './look'
import { FineSpot, HEIGHT, WIDTH, type Area, type Kind, type Spotted } from './spot'
import { record } from './mic'
import { drawPicture, ran, setView, type Box } from './view'

/** Owns the camera. Frames are looked at and dropped here; only numbers leave this window. */
const RES = 'iris://app/res'
let rates: VisionRates = { camera: false, face: 0, hands: 0, phone: 0, look: 0, deviceId: '', record: false, extra: '' }
let stream: MediaStream | null = null
let opened = ''
let epoch = 0
let status: CameraStatus | null = null
let retry: ReturnType<typeof setTimeout> | undefined

const files = FilesetResolver.forVisionTasks(`${RES}/wasm`)
type Closable = { close(): void | Promise<void> }

/** Loads a model when it is first needed and frees it when no active feature uses it. */
class Lazy<T extends Closable> {
  value: T | null = null
  private loading = false
  private failed = 0
  constructor(private readonly make: () => Promise<T>, private readonly turn: <R>(f: () => Promise<R>) => Promise<R> = (f) => f()) {}
  want(on: boolean): T | null {
    if (!on) {
      const old = this.value
      if (old) void this.turn(async () => old.close())
      this.value = null
      this.failed = 0
    } else if (!this.value && !this.loading && this.failed < 3) {
      this.loading = true
      this.turn(this.make).then((v) => (this.value = v), (e: unknown) => {
        this.failed++
        console.error('model failed', e)
      }).finally(() => (this.loading = false))
    }
    return this.value
  }
  /** It does not run on this computer. */
  get hopeless(): boolean {
    return this.failed >= 3
  }
}
const base = (name: string) => ({ baseOptions: { modelAssetPath: `${RES}/models/${name}`, delegate: 'GPU' as const }, runningMode: 'VIDEO' as const })
const face = new Lazy(async () => FaceLandmarker.createFromOptions(await files, { ...base('face_landmarker.task'), numFaces: 3, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true }))
const hands = new Lazy(async () => HandLandmarker.createFromOptions(await files, { ...base('hand_landmarker.task'), numHands: 4, minHandDetectionConfidence: 0.4, minTrackingConfidence: 0.5 }))
const detector = (name: string, also: string[] = []) => new Lazy(async () => ObjectDetector.createFromOptions(await files, { ...base(name), scoreThreshold: 0.1, maxResults: also.length > 0 ? 12 : 3, categoryAllowlist: ['cell phone', ...also] }))
const runtime = async () => {
  const ort = await import('onnxruntime-web/webgpu')
  ort.env.wasm.wasmPaths = `${RES}/ort/`
  ort.env.wasm.numThreads = 1
  return ort
}
/**
 * The runtime does one thing at a time. A network that is set up or freed while another one works breaks all of them, so it
 * waits for the work, and meanwhile the frames do without.
 */
let before: Promise<unknown> = Promise.resolve()
let working: Promise<unknown> = Promise.resolve()
let setting = 0
const inTurn = <T>(f: () => Promise<T>): Promise<T> => {
  setting++
  const mine = before.then(() => working).then(f)
  before = mine.catch(() => {}).then(() => setting--)
  return mine
}
const work = <T>(f: () => Promise<T>): Promise<T> => {
  const mine = f()
  working = mine.catch(() => {})
  return mine
}
const fine = new Lazy(async () => FineHand.load(await runtime(), `${RES}/models/hand_fine.onnx`), inTurn)
const sight = new Lazy(async () => FineLook.load(await runtime(), `${RES}/models/gaze_fine.onnx`, `${RES}/models/gaze_fine.bin`), inTurn)
/** On a slow graphics chip the second look costs more than it gives. Gestures need the speed. */
const FINE_MS = 60
const SIGHT_MS = 150
const SPOT_MS = 300
/** With no hand in sight for a while, looking for one this often is enough. */
const SEARCH = 12
const SEARCH_AFTER_MS = 3000
/** The first runs compile a network and say nothing about its speed. */
const usual = (mean: number, ms: number) => Math.min(mean * 0.95 + ms * 0.05, mean + 1)
const spots = new Lazy(async () => FineSpot.load(await runtime(), `${RES}/models/things_fine.onnx`), inTurn)
/** Stands in where the larger network does not run. */
const phone = detector('efficientdet_lite2.tflite', Object.values(THINGS).flat())
// Only for recordings: other models look at the same moments, so they can be compared later without pictures.
const large = detector('efficientdet_lite2.tflite')
const handPhone = detector('efficientdet_lite0.tflite')
const ready = new Lazy(async () => GestureRecognizer.createFromOptions(await files, { ...base('gesture_recognizer.task'), numHands: 2 }))
const EXTRA_MS = 300

function report(s: CameraStatus, detail = ''): void {
  if (s === status) return
  status = s
  void window.iris.call('vision.status', { status: s, detail })
}

function close(): void {
  epoch++
  clearTimeout(retry)
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
  opened = ''
}

async function open(): Promise<void> {
  close()
  const mine = epoch
  opened = rates.deviceId || 'default'
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { ...(rates.deviceId ? { deviceId: { ideal: rates.deviceId } } : {}), width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } })
    if (mine !== epoch) return s.getTracks().forEach((t) => t.stop())
    stream = s
    const track = s.getVideoTracks()[0]!
    track.onended = () => mine === epoch && again('missing')
    void read(track, mine)
  } catch (e) {
    if (mine !== epoch) return
    const name = e instanceof DOMException ? e.name : ''
    again(name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'missing' : 'busy')
  }
}

/** Another app may hold the camera, or it was unplugged. Keep trying quietly. */
function again(s: CameraStatus): void {
  close()
  report(s)
  retry = setTimeout(() => rates.camera && void open(), 4000)
}

const small = new OffscreenCanvas(32, 24)
const pen = small.getContext('2d', { willReadFrequently: true })!
/** Mean brightness and contrast. A covered lens is dark and flat, a dark room still shows some structure. */
function light(frame: VideoFrame): { mean: number; spread: number; colour: number } {
  pen.drawImage(frame, 0, 0, 32, 24)
  const d = pen.getImageData(0, 0, 32, 24).data
  let sum = 0
  let sq = 0
  let tint = 0
  for (let i = 0; i < d.length; i += 4) {
    const v = (d[i]! + d[i + 1]! + d[i + 2]!) / 765
    sum += v
    sq += v * v
    tint += (Math.abs(d[i]! - d[i + 1]!) + Math.abs(d[i + 1]! - d[i + 2]!)) / 510
  }
  const n = d.length / 4
  return { mean: sum / n, spread: Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)), colour: tint / n }
}

/** Detections as boxes in mirrored units of the image height, best first. `part` is the cut-out they were found in. */
const PHONE = ['cell phone']
function boxes(r: ObjectDetectorResult, frame: VideoFrame, part = { x: 0, y: 0, k: 1 }, names: readonly string[] = PHONE): Box[] {
  const H = frame.displayHeight
  return r.detections.filter((d) => names.includes(d.categories[0]?.categoryName ?? '')).flatMap((d): Box[] => {
    const b = d.boundingBox
    if (!b) return []
    const w = b.width * part.k
    return [[(frame.displayWidth - part.x - b.originX * part.k - w) / H, (part.y + b.originY * part.k) / H, w / H, (b.height * part.k) / H, d.categories[0]?.score ?? 0]]
  }).sort((a, b) => b[4] - a[4])
}

const view = new OffscreenCanvas(WIDTH, HEIGHT)
const viewer = view.getContext('2d', { willReadFrequently: true })!
/** Half of the picture around a hand given in mirrored height units, or more if the hand is large. A phone is small in the whole picture. */
function around(hand: number[][], W: number, H: number): Area {
  const xs = hand.map((p) => W - p[0]! * H)
  const ys = hand.map((p) => p[1]! * H)
  const h = Math.min(H, Math.max(H / 2, 2 * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))))
  const w = (h * W) / H
  const at = (v: number[], size: number, max: number) => Math.max(0, Math.min(max - size, (Math.min(...v) + Math.max(...v) - size) / 2))
  return { x: at(xs, w, W), y: at(ys, h, H), w, h }
}
/** What the smaller detector saw, in the words of the larger one. */
function plain(r: ObjectDetectorResult, area: Area): Spotted[] {
  const [kx, ky] = [area.w / WIDTH, area.h / HEIGHT]
  return r.detections.flatMap((d): Spotted[] => {
    const name = d.categories[0]?.categoryName ?? ''
    const kind = name === 'cell phone' ? 'phone' : (Object.keys(THINGS) as ThingKind[]).find((k) => (THINGS[k] as readonly string[]).includes(name))
    const b = d.boundingBox
    return kind && b ? [{ kind, score: d.categories[0]!.score, x: area.x + b.originX * kx, y: area.y + b.originY * ky, w: b.width * kx, h: b.height * ky }] : []
  })
}

const crop = new OffscreenCanvas(320, 320)
const cutter = crop.getContext('2d')!
/** Cuts out an enlarged square around a hand given in mirrored height units. Three hand sizes found the most phones, see scripts/train/phones.mjs. */
function cut(frame: VideoFrame, hand: number[][]): { x: number; y: number; k: number } {
  const W = frame.displayWidth
  const H = frame.displayHeight
  const xs = hand.map((p) => W - p[0]! * H)
  const ys = hand.map((p) => p[1]! * H)
  const side = Math.min(H, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 3)
  const x = Math.max(0, Math.min(W - side, (Math.min(...xs) + Math.max(...xs) - side) / 2))
  const y = Math.max(0, Math.min(H - side, (Math.min(...ys) + Math.max(...ys) - side) / 2))
  cutter.drawImage(frame, x, y, side, side, 0, 0, 320, 320)
  return { x, y, k: side / 320 }
}

/** A hand holds what it touches. Boxes are in mirrored height units like the hands. */
const touches = ([x, y, w, h]: Box, hand: number[][]) => hand.some((p) => p[0]! > x - w * 0.15 && p[0]! < x + w * 1.15 && p[1]! > y - h * 0.15 && p[1]! < y + h * 1.15)

/** Hands worth a second look: the one that is held up or largest, and another one only if it is held up too. */
function closer(hands: number[][][]): number[] {
  const size = (p: number[][]) => Math.hypot(p[0]![0]! - p[9]![0]!, p[0]![1]! - p[9]![1]!)
  const up = (p: number[][]) => p[0]![1]! - p[9]![1]! > size(p) * 0.4
  const order = hands.map((p, i) => ({ i, up: up(p), size: size(p) })).sort((a, b) => Number(b.up) - Number(a.up) || b.size - a.size)
  return order.filter((h, n) => n === 0 || (n === 1 && h.up)).map((h) => h.i)
}

/** Hand sizes per second. */
const FAST = 2.5
/** A swipe is blurred and over in a third of a second. It needs many pictures, not exact ones. */
function fast(hand: number[][], before: number[][][], ms: number): boolean {
  const size = Math.max(Math.hypot(hand[0]![0]! - hand[9]![0]!, hand[0]![1]! - hand[9]![1]!), 1e-3)
  const way = Math.min(...before.map((b) => Math.hypot(b[9]![0]! - hand[9]![0]!, b[9]![1]! - hand[9]![1]!))) / size
  // Further than two hands is another hand.
  return way < 2 && (way / Math.max(ms, 1)) * 1000 > FAST
}

const short = (v: number) => Math.round(v * 1e5) / 1e5

async function read(track: MediaStreamTrack, mine: number): Promise<void> {
  // A queue of one: old frames are dropped, never worked off.
  const reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable.getReader()
  const last = { face: 0, hands: 0, phone: 0, look: 0, light: 0, sent: 0 }
  const times: number[] = []
  let lum = { mean: 0.5, spread: 0.2, colour: 0.1 }
  let lastHands: number[][][] = []
  let handsAt = 0
  let handSeen = performance.now()
  const tracker = new ThingTracker<Kind>()
  let turn = 0
  const calm = new Calm()
  let fineMs = 0
  let sightMs = 0
  let spotMs = 0
  let phoneTurn = 0
  let extraAt = 0
  let flatSince: number | null = null
  let stamp = 0
  let detail = ''
  for (;;) {
    const { value: frame, done } = await reader.read()
    if (done || mine !== epoch) {
      frame?.close()
      void reader.cancel().catch(() => {})
      return
    }
    const t0 = performance.now()
    const due = (k: 'face' | 'hands' | 'phone' | 'look', rate = rates[k]) => rate > 0 && t0 - last[k] >= 1000 / rate - 8
    try {
      if (t0 - last.light > 400) {
        last.light = t0
        lum = light(frame)
        if (lum.mean < 0.35 && lum.spread < 0.012) flatSince ??= t0
        else flatSince = null
        // An infrared camera delivers a picture without any colour.
        if (status !== 'on') {
          const s = track.getSettings()
          detail = `${track.label}, ${s.width}x${s.height}, ${Math.round(s.frameRate ?? 0)} fps${lum.colour < 0.004 ? ', no colour, probably infrared' : ''}`
        }
        report(flatSince !== null && t0 - flatSince > 1500 ? 'covered' : 'on', detail)
      }
      const f = face.want(rates.face > 0)
      const h = hands.want(rates.hands > 0)
      const exact = fine.want(rates.hands > 0 && fineMs < FINE_MS)
      const eyes = sight.want(rates.look > 0 && rates.face > 0 && sightMs < SIGHT_MS)
      const spotter = spots.want(rates.phone > 0 && spotMs < SPOT_MS)
      const p = phone.want(rates.phone > 0 && (spots.hopeless || spotMs >= SPOT_MS))
      const big = large.want(rates.extra === 'phone')
      const near = handPhone.want(rates.extra === 'phone')
      const g = ready.want(rates.extra === 'gesture')
      const arrived = Date.now()
      const ms: RecFrame['ms'] = {}
      const raw: Pick<RecFrame, 'faceRaw' | 'handsWorld' | 'phones' | 'extra'> = {}
      let outline: { x: number; y: number }[] | null | undefined
      const out: VisionFrame = { t: Date.now(), latency: 0, fps: 0, light: lum.mean }
      // MediaPipe wants strictly rising timestamps.
      stamp = Math.max(stamp + 1, Math.round(t0))
      // Mirrored, and in units of the image height, so distances are the same in both directions.
      const aspect = frame.displayWidth / frame.displayHeight
      const flip = (x: number) => (1 - x) * aspect
      let any = false
      let shown: Box[] | undefined
      if (!h) lastHands = []
      if (h && due('hands', t0 - handSeen > SEARCH_AFTER_MS ? Math.min(SEARCH, rates.hands) : rates.hands)) {
        last.hands = t0
        any = true
        const from = performance.now()
        const r = h.detectForVideo(frame, stamp)
        if (rates.record) raw.handsWorld = r.worldLandmarks.map((l) => l.map((q) => [short(q.x), short(q.y), short(q.z)] as [number, number, number]))
        out.hands = r.landmarks.map((l, i) => ({
          score: r.handedness[i]?.[0]?.score ?? 0, right: r.handedness[i]?.[0]?.categoryName === 'Left',
          points: l.map((q) => [flip(q.x), q.y, q.z] as [number, number, number])
        }))
        if (exact) {
          const W = frame.displayWidth
          const H = frame.displayHeight
          for (const i of closer(out.hands.map((x) => x.points))) {
            if (fast(out.hands[i]!.points, lastHands, t0 - handsAt)) continue
            const rough = r.landmarks[i]!.map((q) => [q.x * W, q.y * H] as const)
            let joints = calm.guess(rough, t0)
            if (!joints) {
              if (setting) continue
              const at = performance.now()
              joints = calm.add(await work(() => exact.look(frame, rough)), t0, rough)
              fineMs = usual(fineMs, performance.now() - at)
            }
            const x = out.hands[i]!
            x.points = joints.map(([u, v], j) => [flip(u / W), v / H, x.points[j]![2]] as [number, number, number])
            x.sure = joints.reduce((n, q) => n + q[2], 0) / joints.length
          }
        }
        lastHands = out.hands.map((x) => x.points)
        handsAt = t0
        if (lastHands.length > 0) handSeen = t0
        ms.hands = performance.now() - from
        ran('hands', ms.hands)
      }
      // A moving hand cannot wait. The face can, unless something needs it at full speed.
      const faceRate = lastHands.length > 0 && rates.face <= 20 ? Math.min(8, rates.face) : rates.face
      if (f && due('face', faceRate)) {
        last.face = t0
        any = true
        const from = performance.now()
        const r = f.detectForVideo(frame, stamp)
        outline = null
        const size = (l: { x: number }[]) => Math.abs(l[454]!.x - l[234]!.x) * aspect
        // The user is the large face near the middle.
        const best = r.faceLandmarks.map((l, i) => ({ l, i, score: size(l) - Math.abs(l[1]!.x - 0.5) * 0.5 })).sort((a, b) => b.score - a.score)[0]
        const m = best && r.facialTransformationMatrixes[best.i]
        if (best && m) {
          const s = Object.fromEntries((r.faceBlendshapes[best.i]?.categories ?? []).map((c) => [c.categoryName, c.score]))
          outline = best.l
          if (rates.record) raw.faceRaw = {
            points: FACE_POINTS.flatMap((i) => [flip(best.l[i]!.x), best.l[i]!.y, best.l[i]!.z].map(short)), matrix: [...m.data].map(short),
            shapes: Array.from({ length: SHAPES }, (_, i) => short(r.faceBlendshapes[best.i]?.categories[i]?.score ?? 0))
          }
          const w = size(best.l)
          const l = best.l.map((q) => ({ x: q.x * aspect, y: q.y, z: q.z }))
          out.face = {
            // Tiny or half visible faces are less trustworthy.
            confidence: Math.min(1, w / 0.12) * (Math.abs(Math.atan2(m.data[8]!, m.data[10]!)) > 1.25 ? 0.4 : 1),
            x: flip(best.l[1]!.x), y: best.l[1]!.y, size: w,
            gaze: gazeOf(l, s, m.data), lips: lipsOf(l, s),
            blink: Math.min(s['eyeBlinkLeft'] ?? 0, s['eyeBlinkRight'] ?? 0), browRaise: s['browInnerUp'] ?? 0, jawOpen: s['jawOpen'] ?? 0
          }
          // A hand that moves needs the graphics chip more.
          if (eyes && !setting && due('look', lastHands.length > 0 && rates.look <= 10 ? Math.min(3, rates.look) : rates.look)) {
            last.look = t0
            const at = performance.now()
            out.face.ray = rayOf(await work(() => eyes.look(frame, best.l, m.data, frame.displayWidth, frame.displayHeight)), m.data)
            sightMs = usual(sightMs, performance.now() - at)
          }
        } else out.face = null
        ms.face = performance.now() - from
        ran('face', ms.face)
      }
      if ((spotter ? !setting : p) && due('phone')) {
        last.phone = t0
        any = true
        const from = performance.now()
        // A phone is small in the whole picture, so every second look goes closely at a hand.
        const hand = ++phoneTurn % 2 === 0 ? lastHands[(phoneTurn / 2) % Math.max(1, lastHands.length)] : undefined
        const [W, H] = [frame.displayWidth, frame.displayHeight]
        const area = hand ? around(hand, W, H) : { x: 0, y: 0, w: W, h: H }
        viewer.imageSmoothingQuality = 'high'
        viewer.drawImage(frame, area.x, area.y, area.w, area.h, 0, 0, WIDTH, HEIGHT)
        const all = spotter ? await work(() => spotter.look(viewer, area)) : plain(p!.detectForVideo(view, stamp), area)
        const box = (a: Area): [number, number, number, number] => [(W - a.x - a.w) / H, a.y / H, a.w / H, a.h / H]
        const found = all.filter((x) => x.kind === 'phone').map((x): Box => [...box(x), x.score]).sort((a, b) => b[4] - a[4])
        // Recordings keep the two apart.
        if (!hand) raw.phones = found.slice(0, 5)
        ms.phone = performance.now() - from
        if (spotter) spotMs = usual(spotMs, ms.phone)
        ran('phone', ms.phone)
        const score = found[0]?.[4] ?? 0
        const now = all.filter((x) => x.score >= (spotter ? 0.4 : 0.3)).map((x) => ({ kind: x.kind, score: x.score, held: lastHands.some((h) => touches([...box(x), 0], h)), box: box(x) }))
        const calm = tracker.add(now, hand ? box(area) : null, t0)
        out.things = calm.flatMap(({ kind, ...x }) => (kind === 'phone' ? [] : [{ kind, ...x }])).slice(0, 12)
        shown = calm.filter((x) => x.kind === 'phone').map((x): Box => [...x.box, x.score])
        out.phone = { visible: score >= 0.5, confidence: score, ...(h && found[0] ? { inHand: lastHands.some((x) => touches(found[0]!, x)) } : {}) }
      }
      if (rates.extra && t0 - extraAt >= EXTRA_MS) {
        extraAt = t0
        turn++
        if (g) raw.extra = { gestures: g.recognizeForVideo(frame, stamp).gestures.map((c) => ({ name: RECOGNIZED.find((n) => n === c[0]?.categoryName) ?? 'None', score: short(c[0]?.score ?? 0) })) }
        else if (big && near) {
          const hand = lastHands[turn % Math.max(1, lastHands.length)]
          if (turn % 2 === 0 || !hand) raw.extra = { large: boxes(big.detectForVideo(frame, stamp), frame) }
          else {
            const part = cut(frame, hand)
            raw.extra = { hand: boxes(near.detectForVideo(crop, stamp), frame, part), handLarge: boxes(big.detectForVideo(crop, stamp), frame, part) }
          }
        }
      }
      drawPicture(frame, out, outline, shown)
      if (any || t0 - last.sent > 1000) {
        last.sent = t0
        times.push(t0)
        while (times[0]! < t0 - 1000) times.shift()
        out.fps = times.length
        out.latency = performance.now() - t0
        void window.iris.call('vision.frame', out)
        if (rates.record && any) void window.iris.call('vision.record', { ...out, ...raw, t: Date.now(), at: arrived, ms })
      }
    } catch (e) {
      console.error('frame failed', e)
    } finally {
      frame.close()
    }
  }
}

window.iris.on('vision.rates', (r: VisionRates) => {
  rates = r
  if (!r.camera) {
    if (stream || opened) close()
    face.want(false)
    hands.want(false)
    fine.want(false)
    sight.want(false)
    phone.want(false)
    spots.want(false)
    for (const m of [large, handPhone, ready]) m.want(false)
    report('off')
  } else if (opened !== (r.deviceId || 'default')) {
    status = null
    void open()
  }
})
window.iris.on('audio.record', record)
window.iris.on('view', setView)
void window.iris.call('vision.status', { status: 'starting', detail: '' })
