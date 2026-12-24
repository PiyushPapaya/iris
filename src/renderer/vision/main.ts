import { FaceLandmarker, FilesetResolver, HandLandmarker, ObjectDetector } from '@mediapipe/tasks-vision'
import type { CameraStatus, VisionFrame, VisionRates } from '../../shared/signals'
import { gazeOf, lipsOf } from './features'
import { record } from './mic'

/** Owns the camera. Frames are looked at and dropped here; only numbers leave this window. */
const RES = 'iris://app/res'
let rates: VisionRates = { camera: false, face: 0, hands: 0, phone: 0, deviceId: '' }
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
const hands = new Lazy(async () => HandLandmarker.createFromOptions(await files, { ...base('hand_landmarker.task'), numHands: 4, minHandDetectionConfidence: 0.6, minTrackingConfidence: 0.6 }))
const phone = new Lazy(async () => ObjectDetector.createFromOptions(await files, { ...base('efficientdet_lite0.tflite'), scoreThreshold: 0.4, maxResults: 3, categoryAllowlist: ['cell phone'] }))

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
    const s = await navigator.mediaDevices.getUserMedia({ video: { ...(rates.deviceId ? { deviceId: { ideal: rates.deviceId } } : {}), width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } } })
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
function light(frame: VideoFrame): { mean: number; spread: number } {
  pen.drawImage(frame, 0, 0, 32, 24)
  const d = pen.getImageData(0, 0, 32, 24).data
  let sum = 0
  let sq = 0
  for (let i = 0; i < d.length; i += 4) {
    const v = (d[i]! + d[i + 1]! + d[i + 2]!) / 765
    sum += v
    sq += v * v
  }
  const n = d.length / 4
  return { mean: sum / n, spread: Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)) }
}

async function read(track: MediaStreamTrack, mine: number): Promise<void> {
  // A queue of one: old frames are dropped, never worked off.
  const reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable.getReader()
  const last = { face: 0, hands: 0, phone: 0, light: 0, sent: 0 }
  const times: number[] = []
  let lum = { mean: 0.5, spread: 0.2 }
  let flatSince: number | null = null
  let stamp = 0
  for (;;) {
    const { value: frame, done } = await reader.read()
    if (done || mine !== epoch) {
      frame?.close()
      void reader.cancel().catch(() => {})
      return
    }
    const t0 = performance.now()
    const due = (k: 'face' | 'hands' | 'phone') => rates[k] > 0 && t0 - last[k] >= 1000 / rates[k] - 8
    try {
      if (t0 - last.light > 400) {
        last.light = t0
        lum = light(frame)
        if (lum.mean < 0.35 && lum.spread < 0.012) flatSince ??= t0
        else flatSince = null
        report(flatSince !== null && t0 - flatSince > 1500 ? 'covered' : 'on')
      }
      const f = face.want(rates.face > 0)
      const h = hands.want(rates.hands > 0)
      const p = phone.want(rates.phone > 0)
      const out: VisionFrame = { t: Date.now(), latency: 0, fps: 0, light: lum.mean }
      // MediaPipe wants strictly rising timestamps.
      stamp = Math.max(stamp + 1, Math.round(t0))
      // Mirrored, and in units of the image height, so distances are the same in both directions.
      const aspect = frame.displayWidth / frame.displayHeight
      const flip = (x: number) => (1 - x) * aspect
      let any = false
      if (f && due('face')) {
        last.face = t0
        any = true
        const r = f.detectForVideo(frame, stamp)
        const size = (l: { x: number }[]) => Math.abs(l[454]!.x - l[234]!.x) * aspect
        // The user is the large face near the middle.
        const best = r.faceLandmarks.map((l, i) => ({ l, i, score: size(l) - Math.abs(l[1]!.x - 0.5) * 0.5 })).sort((a, b) => b.score - a.score)[0]
        const m = best && r.facialTransformationMatrixes[best.i]
        if (best && m) {
          const s = Object.fromEntries((r.faceBlendshapes[best.i]?.categories ?? []).map((c) => [c.categoryName, c.score]))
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
      if (h && due('hands')) {
        last.hands = t0
        any = true
        const r = h.detectForVideo(frame, stamp)
        out.hands = r.landmarks.map((l, i) => ({
          score: r.handedness[i]?.[0]?.score ?? 0, right: r.handedness[i]?.[0]?.categoryName === 'Left',
          points: l.map((q) => [flip(q.x), q.y, q.z] as [number, number, number])
        }))
      }
      if (p && due('phone')) {
        last.phone = t0
        any = true
        const c = p.detectForVideo(frame, stamp).detections[0]?.categories[0]
        out.phone = { visible: (c?.score ?? 0) >= 0.5, confidence: c?.score ?? 0 }
      }
      if (any || t0 - last.sent > 1000) {
        last.sent = t0
        times.push(t0)
        while (times[0]! < t0 - 1000) times.shift()
        out.fps = times.length
        out.latency = performance.now() - t0
        void window.iris.call('vision.frame', out)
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
    report('off')
  } else if (opened !== (r.deviceId || 'default')) {
    status = null
    void open()
  }
})
window.iris.on('audio.record', record)
void window.iris.call('vision.status', { status: 'starting', detail: '' })
