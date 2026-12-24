import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as ort from 'onnxruntime-node'

/** Runs Parakeet in its own process on the processor. It has nothing to do but turn sound into text. */
export type ToWorker = { type: 'load'; dir: string } | { type: 'run'; id: number; pcm: Float32Array }
export type FromWorker = { type: 'ready' } | { type: 'failed'; detail: string } | { type: 'result'; id: number; ok: boolean; text: string }

const THREADS = 4
const STATE = 640
/** At most this many letters in one moment of sound; more means the model is stuck. */
const BURST = 10

let mel: ort.InferenceSession
let encoder: ort.InferenceSession
let decoder: ort.InferenceSession
let vocab: string[] = []
let blank = 0

async function load(dir: string): Promise<void> {
  const open = (f: string, threads: number) => ort.InferenceSession.create(join(dir, f), { intraOpNumThreads: threads, graphOptimizationLevel: 'all' })
  ;[mel, encoder, decoder] = await Promise.all([open('nemo128.onnx', 1), open('encoder-model.int8.onnx', THREADS), open('decoder_joint-model.int8.onnx', 1)])
  vocab = []
  for (const line of readFileSync(join(dir, 'vocab.txt'), 'utf8').split('\n')) {
    const i = line.lastIndexOf(' ')
    if (i > 0) vocab[Number(line.slice(i + 1))] = line.slice(0, i)
  }
  blank = vocab.indexOf('<blk>')
  // The first run is slow, so it happens before anybody waits for it.
  await transcribe(new Float32Array(16_000))
}

async function transcribe(pcm: Float32Array): Promise<string> {
  const m = await mel.run({ waveforms: new ort.Tensor('float32', pcm, [1, pcm.length]), waveforms_lens: new ort.Tensor('int64', BigInt64Array.of(BigInt(pcm.length)), [1]) })
  const { outputs } = await encoder.run({ audio_signal: m['features']!, length: m['features_lens']! }) as { outputs: ort.Tensor }
  const [, size, length] = outputs.dims as [number, number, number]
  const sound = outputs.data as Float32Array
  let s1: ort.Tensor = new ort.Tensor('float32', new Float32Array(STATE * 2), [2, 1, STATE])
  let s2: ort.Tensor = new ort.Tensor('float32', new Float32Array(STATE * 2), [2, 1, STATE])
  const ids: number[] = []
  const moment = new Float32Array(size)
  for (let t = 0, n = 0; t < length;) {
    for (let i = 0; i < size; i++) moment[i] = sound[i * length + t]!
    const r = await decoder.run({
      encoder_outputs: new ort.Tensor('float32', moment, [1, size, 1]), targets: new ort.Tensor('int32', Int32Array.of(ids.at(-1) ?? blank), [1, 1]),
      target_length: new ort.Tensor('int32', Int32Array.of(1), [1]), input_states_1: s1, input_states_2: s2
    })
    const o = r['outputs']!.data as Float32Array
    // The first part scores the letters, the second how many moments to move on.
    const letter = best(o, 0, blank + 1)
    const skip = best(o, blank + 1, o.length)
    if (letter !== blank) {
      ids.push(letter)
      s1 = r['output_states_1']!
      s2 = r['output_states_2']!
      n++
    }
    if (skip > 0) {
      t += skip
      n = 0
    } else if (letter === blank || n >= BURST) {
      t++
      n = 0
    }
  }
  return ids.map((i) => vocab[i]).join('').replaceAll('▁', ' ').trim()
}
function best(v: Float32Array, from: number, to: number): number {
  let k = from
  for (let i = from + 1; i < to; i++) if (v[i]! > v[k]!) k = i
  return k - from
}

const answer = (m: FromWorker) => process.parentPort.postMessage(m)
/** One piece after the other, in the order they were spoken. */
let queue: Promise<void> = Promise.resolve()
process.parentPort.on('message', ({ data }: { data: ToWorker }) => {
  queue = queue.then(async () => {
    if (data.type === 'load') await load(data.dir).then(() => answer({ type: 'ready' }), (e: unknown) => answer({ type: 'failed', detail: String(e).slice(0, 300) }))
    else await transcribe(data.pcm).then((text) => answer({ type: 'result', id: data.id, ok: true, text }), (e: unknown) => answer({ type: 'result', id: data.id, ok: false, text: String(e).slice(0, 300) }))
  })
})
