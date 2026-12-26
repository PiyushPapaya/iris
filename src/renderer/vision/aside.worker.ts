import type { FaceLandmarkerResult, HandLandmarkerResult, NormalizedLandmark } from '@mediapipe/tasks-vision'
import type { Chip } from './chip'
import { FineHand } from './fine'
import { FineLook } from './look'
import { FineSpot, HEIGHT, WIDTH, type Area } from './spot'

/**
 * One network on a thread of the camera window with a runtime of its own, so none of them waits for another.
 * A picture comes in as a copy, is closed here, and only numbers go back.
 */
const RES = 'iris://app/res'
export type Name = 'find' | 'face' | 'body' | 'hand' | 'look' | 'spot'
export type Hands = Pick<HandLandmarkerResult, 'landmarks' | 'worldLandmarks' | 'handedness'>
export type Faces = Pick<FaceLandmarkerResult, 'faceLandmarks' | 'faceBlendshapes' | 'facialTransformationMatrixes'>
/** The people in the picture, best first. */
export type Bodies = NormalizedLandmark[][]
export type Order =
  | { do: 'load'; name: Name }
  | { do: 'free' }
  /** Those of MediaPipe want strictly rising stamps. */
  | { do: 'find'; frame: VideoFrame; stamp: number }
  | { do: 'face'; frame: VideoFrame; stamp: number }
  | { do: 'body'; frame: VideoFrame; stamp: number }
  | { do: 'hand'; frame: VideoFrame; rough: (readonly [x: number, y: number])[] }
  | { do: 'look'; frame: VideoFrame; l: { x: number; y: number }[]; m: number[] }
  | { do: 'spot'; frame: VideoFrame; area: Area }
export type Answer = { is: 'ready'; chip: Chip } | { is: 'broken'; why: string } | { is: 'done'; value: unknown; ms: number } | { is: 'failed'; why: string }

const say = (a: Answer) => (postMessage as (m: unknown) => void)(a)
interface Net { chip: Chip; close(): void | Promise<void> }
interface Media extends Net { see(frame: VideoFrame, stamp: number): unknown }
let net: Net | null = null
const view = new OffscreenCanvas(WIDTH, HEIGHT).getContext('2d', { willReadFrequently: true })!

async function media(name: 'find' | 'face' | 'body'): Promise<Media> {
  const { FaceLandmarker, FilesetResolver, HandLandmarker, PoseLandmarker } = await import('@mediapipe/tasks-vision')
  const files = await FilesetResolver.forVisionTasks(`${RES}/wasm`, true)
  if (name === 'find') {
    const h = await HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: `${RES}/models/hand_landmarker.task`, delegate: 'GPU' }, runningMode: 'VIDEO', canvas: new OffscreenCanvas(1, 1), numHands: 4, minHandDetectionConfidence: 0.4, minTrackingConfidence: 0.5 })
    return { chip: 'gpu', close: () => h.close(), see: (f, t) => { const { landmarks, worldLandmarks, handedness } = h.detectForVideo(f, t); return { landmarks, worldLandmarks, handedness } } }
  }
  if (name === 'body') {
    const b = await PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: `${RES}/models/pose_landmarker_full.task`, delegate: 'CPU' }, runningMode: 'VIDEO', canvas: new OffscreenCanvas(1, 1), numPoses: 1 })
    return { chip: 'cpu', close: () => b.close(), see: (p, t) => b.detectForVideo(p, t).landmarks }
  }
  // Less sure than usual, because a face seen from the side is: at 75 to 90 degrees 141 of 192 instead of 132, see PROGRESS.md.
  // As quick on the processor as on the graphics chip, which the hands need.
  const f = await FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: `${RES}/models/face_landmarker.task`, delegate: 'CPU' }, runningMode: 'VIDEO', canvas: new OffscreenCanvas(1, 1), numFaces: 3, minFaceDetectionConfidence: 0.3, minFacePresenceConfidence: 0.3, minTrackingConfidence: 0.3, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true })
  return { chip: 'cpu', close: () => f.close(), see: (p, t) => { const { faceLandmarks, faceBlendshapes, facialTransformationMatrixes } = f.detectForVideo(p, t); return { faceLandmarks, faceBlendshapes, facialTransformationMatrixes } } }
}

async function larger(name: 'hand' | 'look' | 'spot'): Promise<Net> {
  const ort = await import('onnxruntime-web/webgpu')
  ort.env.wasm.wasmPaths = `${RES}/ort/`
  ort.env.wasm.numThreads = 1
  if (name === 'hand') return FineHand.load(ort, `${RES}/models/hand_fine.onnx`)
  return name === 'look' ? FineLook.load(ort, `${RES}/models/gaze_fine.onnx`, `${RES}/models/gaze_fine.bin`) : FineSpot.load(ort, `${RES}/models/things_fine.onnx`)
}

async function load(name: Name): Promise<void> {
  try {
    net = name === 'find' || name === 'face' || name === 'body' ? await media(name) : await larger(name)
    say({ is: 'ready', chip: net.chip })
  } catch (e) {
    say({ is: 'broken', why: String(e) })
  }
}

async function follow(o: Order): Promise<void> {
  if (o.do === 'load') return load(o.name)
  if (o.do === 'free') {
    const old = net
    net = null
    return old?.close()
  }
  const { frame } = o
  try {
    const from = performance.now()
    let value: unknown
    if (o.do === 'find' || o.do === 'face' || o.do === 'body') value = (net as Media).see(frame, o.stamp)
    else if (o.do === 'hand') value = await (net as unknown as FineHand).look(frame, o.rough)
    else if (o.do === 'look') value = await (net as unknown as FineLook).look(frame, o.l, o.m, frame.displayWidth, frame.displayHeight)
    else {
      view.imageSmoothingQuality = 'high'
      view.drawImage(frame, o.area.x, o.area.y, o.area.w, o.area.h, 0, 0, WIDTH, HEIGHT)
      value = await (net as unknown as FineSpot).look(view, o.area)
    }
    say({ is: 'done', value, ms: performance.now() - from })
  } catch (e) {
    say({ is: 'failed', why: String(e) })
  } finally {
    frame.close()
  }
}

/** One thing at a time: a network that is set up or freed while it works breaks. */
let turn: Promise<unknown> = Promise.resolve()
onmessage = (e: MessageEvent<Order>) => (turn = turn.then(() => follow(e.data)))
