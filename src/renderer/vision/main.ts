import { FaceLandmarker, FilesetResolver, GestureRecognizer, HandLandmarker, ObjectDetector, type ObjectDetectorResult } from '@mediapipe/tasks-vision'
import { FACE_POINTS, RECOGNIZED, SHAPES, type RecFrame } from '../../shared/recording'
import type { CameraStatus, VisionFrame, VisionRates } from '../../shared/signals'
import { THINGS, type ThingKind } from '../../shared/signals'
import { gazeOf, lipsOf } from './features'
import { record } from './mic'
import { drawPicture, ran, setView, type Box } from './view'

/** Owns the camera. Frames are looked at and dropped here; only numbers leave this window. */
const RES = 'iris://app/res'
let rates: VisionRates = { camera: false, face: 0, hands: 0, phone: 0, deviceId: '', record: false, extra: '' }
let stream: MediaStream | null = null
let opened = ''
let epoch = 0
let status: CameraStatus | null = null
let retry: ReturnType<typeof setTimeout> | undefined

const files = FilesetResolver.forVisionTasks(`${RES}/wasm`)
type Closable = { close(): void }

/** Loads a model when it is first needed and frees it when no active feature uses it. */
class Lazy<T extends Closable> {
  value: T | null = null
  private loading = false
  constructor(private readonly make: () => Promise<T>) {}
  want(on: boolean): T | null {
    if (!on) {
      this.value?.close()
      this.value = null
    } else if (!this.value && !this.loading) {
      this.loading = true
      this.make().then((v) => (this.value = v), (e: unknown) => console.error('model failed', e)).finally(() => (this.loading = false))
    }
    return this.value
  }
}
const base = (name: string) => ({ baseOptions: { modelAssetPath: `${RES}/models/${name}`, delegate: 'GPU' as const }, runningMode: 'VIDEO' as const })
const face = new Lazy(async () => FaceLandmarker.createFromOptions(await files, { ...base('face_landmarker.task'), numFaces: 3, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true }))
const hands = new Lazy(async () => HandLandmarker.createFromOptions(await files, { ...base('hand_landmarker.task'), numHands: 4, minHandDetectionConfidence: 0.4, minTrackingConfidence: 0.5 }))
const detector = (name: string, also: string[] = []) => new Lazy(async () => ObjectDetector.createFromOptions(await files, { ...base(name), scoreThreshold: 0.1, maxResults: also.length > 0 ? 12 : 3, categoryAllowlist: ['cell phone', ...also] }))
/** Tells other things from a phone, and takes far fewer of them for one than the small model, see scripts/train/things.mjs. */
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

const short = (v: number) => Math.round(v * 1e5) / 1e5

async function read(track: MediaStreamTrack, mine: number): Promise<void> {
  // A queue of one: old frames are dropped, never worked off.
  const reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable.getReader()
  const last = { face: 0, hands: 0, phone: 0, light: 0, sent: 0 }
  const times: number[] = []
  let lum = { mean: 0.5, spread: 0.2, colour: 0.1 }
  let lastHands: number[][][] = []
  let turn = 0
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
    const due = (k: 'face' | 'hands' | 'phone', rate = rates[k]) => rate > 0 && t0 - last[k] >= 1000 / rate - 8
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
      const p = phone.want(rates.phone > 0)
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
      if (!h) lastHands = []
      if (h && due('hands')) {
        last.hands = t0
        any = true
        const from = performance.now()
        const r = h.detectForVideo(frame, stamp)
        ms.hands = performance.now() - from
        ran('hands', ms.hands)
        if (rates.record) raw.handsWorld = r.worldLandmarks.map((l) => l.map((q) => [short(q.x), short(q.y), short(q.z)] as [number, number, number]))
        out.hands = r.landmarks.map((l, i) => ({
          score: r.handedness[i]?.[0]?.score ?? 0, right: r.handedness[i]?.[0]?.categoryName === 'Left',
          points: l.map((q) => [flip(q.x), q.y, q.z] as [number, number, number])
        }))
        lastHands = out.hands.map((x) => x.points)
      }
      // A moving hand cannot wait. The face can, unless something needs it at full speed.
      const faceRate = lastHands.length > 0 && rates.face <= 20 ? Math.min(12, rates.face) : rates.face
      if (f && due('face', faceRate)) {
        last.face = t0
        any = true
        const from = performance.now()
        const r = f.detectForVideo(frame, stamp)
        ms.face = performance.now() - from
        ran('face', ms.face)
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
            confidence: Math.min(1, w / 0.12) * (Math.abs(Math.atan2(m.data[8]!, m.data[10]!)) > 1 ? 0.4 : 1),
            x: flip(best.l[1]!.x), y: best.l[1]!.y, size: w,
            gaze: gazeOf(l, s, m.data), lips: lipsOf(l, s),
            blink: Math.min(s['eyeBlinkLeft'] ?? 0, s['eyeBlinkRight'] ?? 0), browRaise: s['browInnerUp'] ?? 0, jawOpen: s['jawOpen'] ?? 0
          }
        } else out.face = null
      }
      if (p && due('phone')) {
        last.phone = t0
        any = true
        const from = performance.now()
        // A phone is small in the whole picture, so every second look goes closely at a hand.
        const hand = ++phoneTurn % 2 === 0 ? lastHands[(phoneTurn / 2) % Math.max(1, lastHands.length)] : undefined
        const part = hand && cut(frame, hand)
        const all = p.detectForVideo(part ? crop : frame, stamp)
        const found = boxes(all, frame, part || undefined)
        // Recordings keep the two apart.
        if (!part) raw.phones = found
        ms.phone = performance.now() - from
        ran('phone', ms.phone)
        const score = found[0]?.[4] ?? 0
        out.things = (Object.keys(THINGS) as ThingKind[]).flatMap((kind) => boxes(all, frame, part || undefined, THINGS[kind]).filter((b) => b[4] >= 0.3).slice(0, 2)
          .map((b) => ({ kind, score: b[4], held: lastHands.some((x) => touches(b, x)), box: [b[0], b[1], b[2], b[3]] as [number, number, number, number] })))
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
      drawPicture(frame, out, outline, raw.phones as Box[] | undefined)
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
    phone.want(false)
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
