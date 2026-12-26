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

async function fetchChecked(url, tries = 3) {
  const r = await fetch(url).catch((e) => { if (tries <= 1) throw e })
  if (!r) return fetchChecked(url, tries - 1)
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`)
  const data = Buffer.from(await r.arrayBuffer())
  const sha = createHash('sha256').update(data).digest('hex')
  if (updateLock) lock[url] = sha
  else if (lock[url] !== sha) throw new Error(`${url}: checksum mismatch, got ${sha}`)
  return data
}

/** UniGaze is published in full precision. The graph is ours, its weights are the published ones in half precision. */
async function gaze() {
  const out = join(res, 'models', 'gaze_fine.bin')
  cpSync(join(root, 'assets', 'models', 'gaze_fine.onnx'), join(res, 'models', 'gaze_fine.onnx'))
  if (existsSync(out)) return
  const { weights, sha256 } = JSON.parse(readFileSync(join(root, 'assets', 'models', 'gaze_fine.json'), 'utf8'))
  const file = await fetchChecked('https://huggingface.co/UniGaze/UniGaze-models/resolve/main/unigaze_b16_joint.safetensors')
  const head = Number(file.readBigUInt64LE(0))
  const list = JSON.parse(file.toString('utf8', 8, 8 + head))
  const parts = weights.map(([name, turned]) => {
    const { shape, data_offsets: [from, to] } = list[name]
    const x = new Float32Array(file.buffer.slice(file.byteOffset + 8 + head + from, file.byteOffset + 8 + head + to))
    const half = new Float16Array(x.length)
    const [n, m] = shape
    if (turned) for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) half[j * n + i] = x[i * m + j]
    else half.set(x)
    return Buffer.from(half.buffer)
  })
  const data = Buffer.concat(parts)
  const sha = createHash('sha256').update(data).digest('hex')
  if (sha !== sha256) throw new Error(`gaze_fine.bin: checksum mismatch, got ${sha}`)
  writeFileSync(out + '.part', data)
  renameSync(out + '.part', out)
  console.log('fetched gaze_fine.bin')
}

async function model(name, path) {
  const out = join(res, 'models', name)
  if (existsSync(out) && !updateLock) return
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out + '.part', await fetchChecked(path.startsWith('https:') ? path : `${MP}/${path}`))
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

// RTMPose for hands, in half precision. No server offers that file, so it is part of the repository, see scripts/train/README.md.
mkdirSync(join(res, 'models'), { recursive: true })
cpSync(join(root, 'assets', 'models', 'hand_fine.onnx'), join(res, 'models', 'hand_fine.onnx'))

await Promise.all([
  // Iris works without these two, only less exactly.
  gaze().catch((e) => console.error('gaze model not fetched:', e.message)),
  model('things_fine.onnx', 'https://huggingface.co/onnx-community/dfine_m_obj365-ONNX/resolve/main/onnx/model.onnx').catch((e) => console.error('things model not fetched:', e.message)),
  model('hand_landmarker.task', 'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'),
  model('face_landmarker.task', 'face_landmarker/face_landmarker/float16/1/face_landmarker.task'),
  model('pose_landmarker_full.task', 'pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task'),
  model('efficientdet_lite0.tflite', 'object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite'),
  // Also stands in for things_fine.onnx where that does not run.
  model('efficientdet_lite2.tflite', 'object_detector/efficientdet_lite2/float16/1/efficientdet_lite2.tflite'),
  model('gesture_recognizer.task', 'gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task')
])
if (updateLock) writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n')
