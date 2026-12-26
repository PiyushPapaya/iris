import { FilesetResolver, GestureRecognizer, ObjectDetector, type ObjectDetectorResult } from '@mediapipe/tasks-vision'
import { FACE_POINTS, RECOGNIZED, SHAPES, type RecFrame } from '../../shared/recording'
import type { CameraStatus, VisionFrame, VisionRates } from '../../shared/signals'
import { SEEN_THINGS, STILL, THINGS, type SeenThing, type ThingKind } from '../../shared/signals'
import { CalmBody, POSE_POINTS, SEEN, Sides } from '../../engine/body'
import { Keep } from '../../engine/keep'
import { ThingTracker } from '../../engine/things'
import { gazeOf, lipsOf, rayOf } from './features'
import { Calm, CLEAR, same, type Joint } from './fine'
import { Aside } from './aside'
import type { Bodies, Faces, Hands } from './aside.worker'
import { HEIGHT, WIDTH, type Area, type Kind, type Spotted } from './spot'
import { record } from './mic'
import { drawPicture, ran, setView, take, trace, type Box } from './view'

/** Owns the camera. Frames are looked at and dropped here; only numbers leave this window. */
const RES = 'iris://app/res'
let rates: VisionRates = { camera: false, face: 0, hands: 0, phone: 0, body: 0, look: 0, deviceId: '', crisp: false, record: false, extra: '' }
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
  constructor(private readonly make: () => Promise<T>) {}
  want(on: boolean): T | null {
    if (!on) {
      void this.value?.close()
      this.value = null
      this.failed = 0
    } else if (!this.value && !this.loading && this.failed < 3) {
      this.loading = true
      this.make().then((v) => (this.value = v), (e: unknown) => {
        this.failed++
        console.error('model failed', e)
      }).finally(() => (this.loading = false))
    }
    return this.value
  }
}
const base = (name: string) => ({ baseOptions: { modelAssetPath: `${RES}/models/${name}`, delegate: 'GPU' as const }, runningMode: 'VIDEO' as const })
const detector = (name: string, also: string[] = []) => new Lazy(async () => ObjectDetector.createFromOptions(await files, { ...base(name), scoreThreshold: 0.1, maxResults: also.length > 0 ? 12 : 3, categoryAllowlist: ['cell phone', ...also] }))
const face = new Aside('face')
/** MediaPipe: finds the hands. */
const hands = new Aside('find')
const fine = new Aside('hand')
const body = new Aside('body')
const sight = new Aside('look')
const spots = new Aside('spot')
/** On a slow graphics chip the second look costs more than it gives. Gestures need the speed. */
const FINE_MS = 60
/** How often MediaPipe looks for hands while the finer network follows the known ones. */
const FIND_MS = 150
const SIGHT_MS = 150
const SPOT_MS = 300
/** A sofa does not walk away: this many looks at the whole picture have to miss it, about half a minute. */
const STILL_MISSES = 40
/** With no hand in sight for a while, looking for one this often is enough. */
const SEARCH = 12
const SEARCH_AFTER_MS = 3000
/** The first runs compile a network and say nothing about its speed. */
const usual = (mean: number, ms: number) => Math.min(mean * 0.95 + ms * 0.05, mean + 1)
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
    const s = await navigator.mediaDevices.getUserMedia({ video: { ...(rates.deviceId ? { deviceId: { ideal: rates.deviceId } } : {}), width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } } })
    if (mine !== epoch) return s.getTracks().forEach((t) => t.stop())
    stream = s
    const track = s.getVideoTracks()[0]!
    track.onended = () => mine === epoch && again('missing')
    await expose(track)
    if (mine !== epoch) return
    void read(track, mine)
  } catch (e) {
    if (mine !== epoch) return
    const name = e instanceof DOMException ? e.name : ''
    again(name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'missing' : 'busy')
  }
}

/** Counted in tenths of a millisecond: 10 ms, one beat of the lamps, so the picture does not flicker. */
const SHORT = 100
/** A short exposure blurs less and takes light away. Cameras keep this setting, so it is always put back to automatic otherwise. */
async function expose(track: MediaStreamTrack): Promise<void> {
  const can = track.getCapabilities() as { exposureMode?: string[]; exposureTime?: { min: number; max: number } }
  if (!can.exposureMode?.includes('continuous')) return
  const t = can.exposureTime
  const short = rates.crisp && t && can.exposureMode.includes('manual')
  const want = short ? { exposureMode: 'manual', exposureTime: Math.max(t.min, Math.min(t.max, SHORT)) } : { exposureMode: 'continuous' }
  await track.applyConstraints({ advanced: [want as MediaTrackConstraintSet] }).catch((e: unknown) => console.error('exposure', String(e)))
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

/** What MediaPipe found a moment ago, with the joints that were followed since. A hand it does not see is gone, a new one is added. */
function merge<T extends { points: number[][]; sure?: number | undefined }>(known: T[], found: T[]): T[] {
  const left = [...known]
  return found.map((f) => {
    const [a, b] = [f.points[0]!, f.points[9]!]
    const size = Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)
    const far = (k: T) => Math.hypot(k.points[9]![0]! - b[0]!, k.points[9]![1]! - b[1]!) / size
    const best = left.sort((x, y) => far(x) - far(y))[0]
    if (!best || far(best) > 2) return f
    left.shift()
    return (best.sure ?? 0) > CLEAR ? { ...f, points: best.points, sure: best.sure } : f
  })
}

const short = (v: number) => Math.round(v * 1e5) / 1e5

/** One picture of the camera. `t0` is when it was there, on the clock of this page, and `at` the same moment on the wall clock. */
interface Picture { frame: VideoFrame; t0: number; at: number; stamp: number }
type Raw = Pick<RecFrame, 'faceRaw' | 'handsWorld' | 'phones' | 'extra'>

/** While a hand moves fast, the slow networks wait this long for the graphics chip to be free of it. */
const QUICK_MS = 250
/** But never longer than this many of their turns. */
const PATIENCE = 2.5
/** With a hand in sight, more than this only takes speed from the hand, unless it has a chip of its own. */
const LOOK_BESIDE = 7
/** Someone who looked away or is covered by their own hand for this long is still where they were. */
const USER_MS = 1000

/**
 * Takes every picture of the camera, draws it, and hands it to whichever network is free. The hands come first and wait for
 * nobody, the face runs between them, and the larger networks work on copies in aside.worker.ts.
 */
async function read(track: MediaStreamTrack, mine: number): Promise<void> {
  // A queue of one: old frames are dropped, never worked off.
  const reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable.getReader()
  const last = { face: 0, hands: 0, find: 0, phone: 0, look: 0, body: 0, light: 0, sent: 0 }
  let times: number[] = []
  let lum = { mean: 0.5, spread: 0.2, colour: 0.1 }
  let lastHands: number[][][] = []
  let handsAt = 0
  let handSeen = performance.now()
  let quickAt = -1e9
  const tracker = new ThingTracker<Kind>()
  const seenThings = new ThingTracker<SeenThing>()
  const stillThings = new ThingTracker<SeenThing>(STILL_MISSES)
  /** Something might be a phone, or a hand just came up: the next look goes there. */
  let hint = false
  let handThere = false
  let turn = 0
  const calm = new Calm()
  const keep = new Keep()
  const sides = new Sides()
  const still = new CalmBody()
  let wide = 16 / 9
  let fineMs = 0
  let sightMs = 0
  let spotMs = 0
  let phoneTurn = 0
  let extraAt = 0
  let flatSince: number | null = null
  let stamp = 0
  let detail = ''
  let quickest = Infinity

  /** Every network reports on its own, with the time of its picture. */
  const send = (p: Picture, found: Partial<VisionFrame>, raw: Raw = {}, ms: RecFrame['ms'] = {}): void => {
    if (mine !== epoch) return
    const now = performance.now()
    last.sent = now
    if (!times.includes(p.t0)) times.push(p.t0)
    times = times.filter((t) => t >= now - 1000)
    const out: VisionFrame = { t: p.at, latency: now - p.t0, fps: times.length, light: lum.mean, ...found }
    void window.iris.call('vision.frame', out)
    // Checks ask for this list, like irisTrace.
    ;(globalThis as { irisFrames?: VisionFrame[] }).irisFrames?.push(out)
    if (rates.record) void window.iris.call('vision.record', { ...out, ...raw, t: Date.now(), at: p.at, ms })
  }
  const failed = (e: unknown) => console.error('frame failed', e)

  type Hand = NonNullable<VisionFrame['hands']>[number]
  /** The hands with their newest joints. */
  let known: Hand[] = []
  /** The finer network does not see the hand clearly any more, so MediaPipe has to say where it is. */
  let lost = true
  /** Seen by MediaPipe, but not clearly enough to be followed. They wait for its next look. */
  const unclear = new WeakSet<Hand>()
  let finding = false
  let following: Promise<void> | null = null

  let user: { t: number; x: number; y: number; size: number } | null = null
  const tell = (p: Picture, found: Hand[], ms: number, raw: Raw = {}): void => {
    const main = closer(found.map((x) => x.points))
    if (main.some((i) => fast(found[i]!.points, lastHands, p.t0 - handsAt))) quickAt = p.t0
    known = found
    lastHands = found.map((x) => x.points)
    handsAt = p.t0
    if (found.length > 0) handSeen = p.t0
    ran('hands', ms, p.t0)
    const all = keep.add(sides.hands(found, p.t0), p.t0, wide)
    take({ hands: all })
    send(p, { hands: all, ...(user && p.t0 - user.t < USER_MS ? { user: { x: user.x, y: user.y, size: user.size } } : {}) }, raw, { hands: ms })
  }
  type Spots = (readonly [x: number, y: number])[]
  const pixels = ({ points }: Hand, { displayWidth: W, displayHeight: H }: VideoFrame): Spots => points.map(([u, v]) => [W - u! * H, v! * H])
  /** A close look at one hand. `seen` is false when it is not clearly there. */
  const closeLook = async (frame: VideoFrame, x: Hand): Promise<{ rough: Spots; joints: Joint[]; seen: boolean }> => {
    let rough: Spots = pixels(x, frame)
    for (let again = false; ; again = true) {
      const { value: joints, ms } = await fine.run<Joint[]>({ do: 'hand', frame: frame.clone(), rough })
      fineMs = usual(fineMs, ms)
      trace(`hands.fine ${fine.chip}`, ms)
      const is = same(rough, joints)
      if (is !== 'far' || again || fine.chip !== 'npu') return { rough, joints, seen: is === 'near' }
      rough = joints.map(([u, v]) => [u, v])
    }
  }
  const set = (x: Hand, joints: Joint[], { displayWidth: W, displayHeight: H }: VideoFrame): Hand => ({ ...x, points: x.points.map((q, j) => [(W - joints[j]![0]) / H, joints[j]![1] / H, q[2]]), sure: joints.reduce((n, q) => n + q[2], 0) / joints.length })

  /**
   * On the neural processor the finer network is quick enough to follow a hand from picture to picture by itself. MediaPipe
   * takes four times as long and needs the graphics chip, so it only checks now and then which hands there are.
   */
  const follow = async (p: Picture): Promise<void> => {
    const from = performance.now()
    const frame = p.frame.clone()
    try {
      const were = known
      const out = [...were]
      for (const [n, i] of closer(were.map((x) => x.points)).entries()) {
        if (unclear.has(were[i]!)) continue
        const { rough, joints, seen } = await closeLook(frame, were[i]!)
        if (seen) out[i] = set(were[i]!, calm.add(joints, p.t0, rough), frame)
        else if (n === 0 || (were[i]!.sure ?? 0) > CLEAR) {
          lost = true
          return
        } else unclear.add(were[i]!)
      }
      if (mine === epoch && known === were) tell(p, out, performance.now() - from)
    } finally {
      frame.close()
    }
  }

  const find = async (p: Picture, exact: boolean): Promise<void> => {
    const from = performance.now()
    const frame = p.frame.clone()
    try {
      const { value: r, ms } = await hands.run<Hands>({ do: 'find', frame: frame.clone(), stamp: p.stamp })
      trace('hands.find', ms)
      await following
      if (mine !== epoch) return
      const [W, H] = [frame.displayWidth, frame.displayHeight]
      const out = r.landmarks.map((l, i): Hand => ({
        score: r.handedness[i]?.[0]?.score ?? 0, right: r.handedness[i]?.[0]?.categoryName === 'Left',
        points: l.map((q) => [((1 - q.x) * W) / H, q.y, q.z] as [number, number, number])
      }))
      // While the hands are followed, their joints are newer than this. Only hands that came or went are news.
      if (!lost && p.t0 < handsAt) {
        known = merge(known, out)
        lost = known.length === 0
        if (lost) tell(p, [], performance.now() - from)
        return
      }
      const raw: Raw = rates.record ? { handsWorld: r.worldLandmarks.map((l) => l.map((q) => [short(q.x), short(q.y), short(q.z)] as [number, number, number])) } : {}
      const npu = fine.chip === 'npu'
      if (exact) for (const i of closer(out.map((x) => x.points))) {
        // A swipe is blurred. On the graphics chip the finer network also takes too long for it.
        if (!npu && fast(out[i]!.points, lastHands, p.t0 - handsAt)) {
          quickAt = p.t0
          continue
        }
        const guess = npu ? null : calm.guess(pixels(out[i]!, frame), p.t0)
        if (guess) out[i] = set(out[i]!, guess, frame)
        else {
          const { rough, joints, seen } = await closeLook(frame, out[i]!)
          if (!npu || seen) out[i] = set(out[i]!, calm.add(joints, p.t0, rough), frame)
        }
      }
      if (mine !== epoch) return
      lost = !exact || !npu || out.length === 0
      tell(p, out, performance.now() - from, raw)
    } finally {
      frame.close()
    }
  }

  /** The face of the user, and what the line of sight needs from the same picture. */
  const lookAtFace = (p: Picture, r: Faces, ms: number): { face: NonNullable<VisionFrame['face']>; l: { x: number; y: number }[]; m: number[] } | null => {
    const aspect = p.frame.displayWidth / p.frame.displayHeight
    const flip = (x: number) => (1 - x) * aspect
    const size = (l: { x: number }[]) => Math.abs(l[454]!.x - l[234]!.x) * aspect
    // The user is the large face near the middle.
    const best = r.faceLandmarks.map((l, i) => ({ l, i, score: size(l) - Math.abs(l[1]!.x - 0.5) * 0.5 })).sort((a, b) => b.score - a.score)[0]
    const m = best && r.facialTransformationMatrixes[best.i]
    let face: VisionFrame['face'] = null
    const raw: Raw = {}
    if (best && m) {
      const s = Object.fromEntries((r.faceBlendshapes[best.i]?.categories ?? []).map((c) => [c.categoryName, c.score]))
      if (rates.record) raw.faceRaw = {
        points: FACE_POINTS.flatMap((i) => [flip(best.l[i]!.x), best.l[i]!.y, best.l[i]!.z].map(short)), matrix: [...m.data].map(short),
        shapes: Array.from({ length: SHAPES }, (_, i) => short(r.faceBlendshapes[best.i]?.categories[i]?.score ?? 0))
      }
      const w = size(best.l)
      const l = best.l.map((q) => ({ x: q.x * aspect, y: q.y, z: q.z }))
      face = {
        // Tiny or half visible faces are less trustworthy.
        confidence: Math.min(1, w / 0.12) * (Math.abs(Math.atan2(m.data[8]!, m.data[10]!)) > 1.25 ? 0.4 : 1),
        x: flip(best.l[1]!.x), y: best.l[1]!.y, size: w,
        gaze: gazeOf(l, s, m.data), lips: lipsOf(l, s),
        blink: Math.min(s['eyeBlinkLeft'] ?? 0, s['eyeBlinkRight'] ?? 0), browRaise: s['browInnerUp'] ?? 0, jawOpen: s['jawOpen'] ?? 0,
        signs: { brows: [s['browInnerUp'] ?? 0, s['browOuterUpLeft'] ?? 0, s['browOuterUpRight'] ?? 0], lids: [s['eyeBlinkLeft'] ?? 0, s['eyeBlinkRight'] ?? 0], smile: ((s['mouthSmileLeft'] ?? 0) + (s['mouthSmileRight'] ?? 0)) / 2, up: ((s['eyeLookUpLeft'] ?? 0) + (s['eyeLookUpRight'] ?? 0)) / 2 }
      }
    }
    if (face) user = { t: p.t0, x: face.x, y: face.y, size: face.size }
    ran('face', ms, p.t0)
    take({ face }, best && m ? best.l : null)
    send(p, { face }, raw, { face: ms })
    return face && { face, l: best!.l, m: [...m!.data] }
  }

  /** Shoulders and arms of the user, and with them whose hands these are. */
  const lookAtBody = (p: Picture, r: Bodies, ms: number): void => {
    const [W, H] = [p.frame.displayWidth, p.frame.displayHeight]
    const l = r[0]
    let b = l ? POSE_POINTS.map((i): [number, number, number] => [((1 - l[i]!.x) * W) / H, l[i]!.y, l[i]!.visibility]) : null
    // Somebody else's shoulders are not under the face of the user.
    if (b && user && p.t0 - user.t < USER_MS && b[0]![2] >= SEEN && b[1]![2] >= SEEN && Math.abs((b[0]![0] + b[1]![0]) / 2 - user.x) > user.size * 1.6) b = null
    if (b) b = still.add(b, p.t0)
    else still.reset()
    // Without the user's face above both shoulders nobody knows whose body it is, so it says nothing about hands.
    sides.body(b && user && p.t0 - user.t < USER_MS && b[0]![2] >= SEEN && b[1]![2] >= SEEN ? b : null, p.t0)
    ran('body', ms, p.t0)
    take({ body: b })
    send(p, { body: b })
  }

  const lookAtThings = (p: Picture, all: Spotted[], area: Area, closely: boolean, hands: number[][][] | null, ms: number): void => {
    const [W, H] = [p.frame.displayWidth, p.frame.displayHeight]
    const box = (a: Area): [number, number, number, number] => [(W - a.x - a.w) / H, a.y / H, a.w / H, a.h / H]
    const found = all.filter((x) => x.kind === 'phone').map((x): Box => [...box(x), x.score]).sort((a, b) => b[4] - a[4])
    ran('phone', ms, p.t0)
    const score = found[0]?.[4] ?? 0
    const now = all.filter((x) => x.score >= (spots.hopeless || spotMs >= SPOT_MS ? 0.3 : 0.4)).map((x) => ({ kind: x.kind, score: x.score, held: (hands ?? []).some((h) => touches([...box(x), 0], h)), box: box(x) }))
    const where = closely ? box(area) : null
    const of = <K extends string>(kinds: readonly K[]) => now.filter((x): x is typeof x & { kind: K } => (kinds as readonly string[]).includes(x.kind))
    const kept = tracker.add(of(['phone', ...(Object.keys(THINGS) as ThingKind[])]), where, p.t0)
    // From close up the edge of a sofa may look like anything.
    const still = closely ? stillThings.add([], [0, 0, 0, 0], p.t0) : stillThings.add(of(STILL), null, p.t0)
    const around = [...seenThings.add(of(SEEN_THINGS.filter((k) => !(STILL as readonly string[]).includes(k))), where, p.t0), ...still].map(({ kind, score, box }) => ({ name: kind, score, box })).slice(0, 20)
    hint = score >= 0.2 && score < 0.5
    const out: Partial<VisionFrame> = {
      around,
      things: kept.flatMap(({ kind, ...x }) => (kind === 'phone' ? [] : [{ kind, ...x }])).slice(0, 12),
      phone: { visible: score >= 0.5, confidence: score, ...(found[0] ? { box: found[0].slice(0, 4) as [number, number, number, number] } : {}), ...(hands && found[0] ? { inHand: hands.some((x) => touches(found[0]!, x)) } : {}) }
    }
    take(out, undefined, kept.filter((x) => x.kind === 'phone').map((x): Box => [...x.box, x.score]))
    // Recordings keep the whole picture and the closer look apart.
    send(p, out, closely ? {} : { phones: found.slice(0, 5) }, { phone: ms })
  }

  for (;;) {
    const { value: frame, done } = await reader.read()
    if (done || mine !== epoch) {
      frame?.close()
      void reader.cancel().catch(() => {})
      return
    }
    const t0 = performance.now()
    const due = (k: 'face' | 'hands' | 'phone' | 'look' | 'body', rate = rates[k]) => rate > 0 && t0 - last[k] >= 1000 / rate - 8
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
      wide = frame.displayWidth / frame.displayHeight
      const f = face.want(rates.face > 0)
      const h = hands.want(rates.hands > 0)
      const b = body.want(rates.body > 0)
      const exact = fine.want(rates.hands > 0 && fineMs < FINE_MS)
      const eyes = sight.want(rates.look > 0 && rates.face > 0 && sightMs < SIGHT_MS)
      const spotter = spots.want(rates.phone > 0 && spotMs < SPOT_MS)
      const p = phone.want(rates.phone > 0 && (spots.hopeless || spotMs >= SPOT_MS))
      const big = large.want(rates.extra === 'phone')
      const near = handPhone.want(rates.extra === 'phone')
      const g = ready.want(rates.extra === 'gesture')
      // MediaPipe wants strictly rising timestamps.
      stamp = Math.max(stamp + 1, Math.round(t0))
      // The camera stamps its pictures with a clock of its own. The quickest one lately tells how the two clocks lie, so the
      // time a picture waited here is known too.
      quickest = Math.min(quickest + 0.01, t0 - frame.timestamp / 1000)
      const waited = Math.max(0, t0 - frame.timestamp / 1000 - quickest)
      const now: Picture = { frame, t0: t0 - waited, at: Date.now() - waited, stamp }
      const shape = { displayWidth: frame.displayWidth, displayHeight: frame.displayHeight }
      /** What is left of a picture once a slow network has answered. */
      const later = (): Picture => ({ ...now, frame: shape as VideoFrame })
      if (!h) {
        lastHands = known = []
        lost = true
        keep.reset()
      }
      if (h && !finding && (lost ? due('hands', t0 - handSeen > SEARCH_AFTER_MS ? Math.min(SEARCH, rates.hands) : rates.hands) : t0 - last.find >= FIND_MS)) {
        last.find = t0
        if (lost) last.hands = t0
        finding = true
        void find(now, exact).catch(failed).finally(() => (finding = false))
      }
      if (h && exact && !lost && !following && due('hands')) {
        last.hands = t0
        following = follow(now).catch(failed).finally(() => (following = null))
      }
      if (b && !body.busy && due('body')) {
        last.body = t0
        const then = later()
        void body.run<Bodies>({ do: 'body', frame: frame.clone(), stamp }).then(({ value, ms }) => mine === epoch && lookAtBody(then, value, ms)).catch(failed)
      }
      const beside = (rate: number, most: number) => (lastHands.length > 0 && rate <= 20 ? Math.min(most, rate) : rate)
      const lookRate = sight.chip === 'npu' ? rates.look : beside(rates.look, LOOK_BESIDE)
      const quick = t0 - quickAt < QUICK_MS
      const patient = (k: 'look' | 'phone', rate: number) => quick && t0 - last[k] <= (PATIENCE * 1000) / rate
      // On the neural processor the line of sight is in nobody's way. On the graphics chip the two take turns.
      const apart = sight.chip === 'npu'
      const mayLook = eyes && !sight.busy && due('look', lookRate) && (apart || (!spots.busy && !patient('look', lookRate)))
      const maySpot = spotter && !spots.busy && due('phone') && !patient('phone', rates.phone) && (apart || (!sight.busy && (!eyes || !due('look', lookRate) || t0 - last.phone > 1500 / rates.phone)))
      if (f && !face.busy && due('face', rates.face)) {
        last.face = t0
        const then = later()
        const copy = mayLook ? frame.clone() : null
        if (copy) last.look = t0
        void face.run<Faces>({ do: 'face', frame: frame.clone(), stamp }).then(({ value, ms }) => {
          const seen = mine === epoch && lookAtFace(then, value, ms)
          if (!seen || !copy) return copy?.close()
          return sight.run<[number, number]>({ do: 'look', frame: copy, l: seen.l.map(({ x, y }) => ({ x, y })), m: seen.m }).then(({ value, ms }) => {
            sightMs = usual(sightMs, ms)
            ran('look', ms, then.t0)
            const out = { sight: { at: then.at, face: { ...seen.face, ray: rayOf(value, seen.m) } } }
            take(out)
            send(then, out)
          })
        }).catch((e: unknown) => {
          copy?.close()
          failed(e)
        })
      }
      if (maySpot || (p && !spotter && due('phone'))) {
        last.phone = t0
        // A phone is small in the whole picture, so every second look goes closely at a hand.
        // With a hint three of four looks go there.
        const nearer = ++phoneTurn % 2 === 0 || ((hint || (lastHands.length > 0 && !handThere)) && phoneTurn % 4 !== 1)
        handThere = lastHands.length > 0
        const close = nearer ? lastHands[(phoneTurn >> 1) % Math.max(1, lastHands.length)] : undefined
        const [W, H] = [frame.displayWidth, frame.displayHeight]
        const area = close ? around(close, W, H) : { x: 0, y: 0, w: W, h: H }
        const own = h ? lastHands : null
        if (spotter) {
          const then = later()
          void spots.run<Spotted[]>({ do: 'spot', frame: frame.clone(), area }).then(({ value, ms }) => {
            spotMs = usual(spotMs, ms)
            lookAtThings(then, value, area, close !== undefined, own, ms)
          }).catch(failed)
        } else {
          viewer.imageSmoothingQuality = 'high'
          viewer.drawImage(frame, area.x, area.y, area.w, area.h, 0, 0, WIDTH, HEIGHT)
          lookAtThings(now, plain(p!.detectForVideo(view, stamp), area), area, close !== undefined, own, performance.now() - t0)
        }
      }
      if (rates.extra && t0 - extraAt >= EXTRA_MS) {
        extraAt = t0
        turn++
        let extra: RecFrame['extra']
        if (g) extra = { gestures: g.recognizeForVideo(frame, stamp).gestures.map((c) => ({ name: RECOGNIZED.find((n) => n === c[0]?.categoryName) ?? 'None', score: short(c[0]?.score ?? 0) })) }
        else if (big && near) {
          const close = lastHands[turn % Math.max(1, lastHands.length)]
          if (turn % 2 === 0 || !close) extra = { large: boxes(big.detectForVideo(frame, stamp), frame) }
          else {
            const part = cut(frame, close)
            extra = { hand: boxes(near.detectForVideo(crop, stamp), frame, part), handLarge: boxes(big.detectForVideo(crop, stamp), frame, part) }
          }
        }
        if (extra) send(now, {}, { extra })
      }
      drawPicture(frame)
      trace('camera', performance.now() - t0, waited)
      if (t0 - last.sent > 1000) send(now, {})
    } catch (e) {
      failed(e)
    } finally {
      frame.close()
    }
  }
}

window.iris.on('vision.rates', (r: VisionRates) => {
  const crisp = r.crisp !== rates.crisp
  rates = r
  const track = stream?.getVideoTracks()[0]
  if (crisp && track) void expose(track)
  if (!r.camera) {
    if (stream || opened) close()
    face.want(false)
    hands.want(false)
    fine.want(false)
    body.want(false)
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
