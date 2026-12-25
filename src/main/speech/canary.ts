import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as ort from 'onnxruntime-node'

/** Canary is told which language it hears, so it never switches in the middle of a sentence. */
const THREADS = 4
const LONGEST = 400
const END = 3

let mel: ort.InferenceSession
let encoder: ort.InferenceSession
let decoder: ort.InferenceSession
let vocab: string[] = []

export async function load(dir: string): Promise<void> {
  const open = (f: string, threads: number) => ort.InferenceSession.create(join(dir, f), { intraOpNumThreads: threads, graphOptimizationLevel: 'all' })
  ;[mel, encoder, decoder] = await Promise.all([open('nemo128.onnx', 1), open('encoder-model.int8.onnx', THREADS), open('decoder-model.int8.onnx', THREADS)])
  vocab = []
  for (const line of readFileSync(join(dir, 'vocab.txt'), 'utf8').split('\n')) {
    const i = line.lastIndexOf(' ')
    if (i > 0) vocab[Number(line.slice(i + 1))] = line.slice(0, i)
  }
  await transcribe(new Float32Array(16_000), ['de'])
}

/** One text per language. The sound is only listened to once. */
export async function transcribe(pcm: Float32Array, languages: string[]): Promise<string[]> {
  const m = await mel.run({ waveforms: new ort.Tensor('float32', pcm, [1, pcm.length]), waveforms_lens: new ort.Tensor('int64', BigInt64Array.of(BigInt(pcm.length)), [1]) })
  const sound = await encoder.run({ audio_signal: m['features']!, length: m['features_lens']! })
  const out: string[] = []
  for (const l of languages) out.push(await write(sound, l))
  return out
}

async function write(sound: ort.InferenceSession.OnnxValueMapType, language: string): Promise<string> {
  let input = ['▁', '<|startofcontext|>', '<|startoftranscript|>', '<|emo:undefined|>', `<|${language}|>`, `<|${language}|>`, '<|pnc|>', '<|noitn|>', '<|notimestamp|>', '<|nodiarize|>'].map((t) => BigInt(vocab.indexOf(t)))
  let memory: ort.OnnxValue = new ort.Tensor('float32', new Float32Array(0), [16, 1, 0, 1024])
  const ids: number[] = []
  while (ids.length < LONGEST) {
    const r = await decoder.run({ input_ids: new ort.Tensor('int64', BigInt64Array.from(input), [1, input.length]), encoder_embeddings: sound['encoder_embeddings']!, encoder_mask: sound['encoder_mask']!, decoder_mems: memory })
    const scores = r['logits']!.data as Float32Array
    const from = scores.length - vocab.length
    let best = 0
    for (let i = 1; i < vocab.length; i++) if (scores[from + i]! > scores[from + best]!) best = i
    if (best === END) break
    ids.push(best)
    memory = r['decoder_hidden_states']!
    input = [BigInt(best)]
  }
  return ids.map((i) => vocab[i]!).filter((t) => !t.startsWith('<|')).join('').replaceAll('▁', ' ').trim()
}
