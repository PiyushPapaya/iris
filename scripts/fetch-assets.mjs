// Fetches the binary assets the app needs offline: MediaPipe models, and the
// MediaPipe and ONNX Runtime WASM files copied out of node_modules.
// Large model weights are not fetched here; the app offers them in setup.
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const res = join(root, 'resources')
const MP = 'https://storage.googleapis.com/mediapipe-models'

const lockFile = join(root, 'scripts', 'assets.lock.json')
const lock = existsSync(lockFile) ? JSON.parse(readFileSync(lockFile, 'utf8')) : {}
const updateLock = process.argv.includes('--update-lock')

async function fetchChecked(url) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`)
  const data = Buffer.from(await r.arrayBuffer())
  const sha = createHash('sha256').update(data).digest('hex')
  if (updateLock) lock[url] = sha
  else if (lock[url] !== sha) throw new Error(`${url}: checksum mismatch, got ${sha}`)
  return data
}

async function model(name, path) {
  const out = join(res, 'models', name)
  if (existsSync(out) && !updateLock) return
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out + '.part', await fetchChecked(`${MP}/${path}`))
  renameSync(out + '.part', out)
  console.log('fetched', name)
}

const wasm = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm')
mkdirSync(join(res, 'wasm'), { recursive: true })
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm'])
  cpSync(join(wasm, f), join(res, 'wasm', f))

const ort = join(root, 'node_modules', 'onnxruntime-web', 'dist')
mkdirSync(join(res, 'ort'), { recursive: true })
for (const f of ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm', 'ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'])
  cpSync(join(ort, f), join(res, 'ort', f))

await Promise.all([
  model('hand_landmarker.task', 'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'),
  model('face_landmarker.task', 'face_landmarker/face_landmarker/float16/1/face_landmarker.task'),
  model('efficientdet_lite0.tflite', 'object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite'),
  // Only used while recording, to compare them with the models above on the same moments.
  model('efficientdet_lite2.tflite', 'object_detector/efficientdet_lite2/float16/1/efficientdet_lite2.tflite'),
  model('gesture_recognizer.task', 'gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task')
])
if (updateLock) writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n')
