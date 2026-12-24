import {
  AutoModelForImageTextToText, AutoProcessor, env, pipeline, RawImage, Tensor,
  type AutomaticSpeechRecognitionPipeline, type PreTrainedModel, type Processor
} from '@huggingface/transformers'

/** Runs one local model in its own process. It has no network access and answers with short text only. */
export interface LoadRequest { kind: 'judge' | 'whisper'; id: string }
export interface JudgeRequest { id: number; system: string; prompt: string; images: { data: Uint8Array; width: number; height: number }[] }
export interface WhisperRequest { id: number; pcm: Float32Array; language: string }

env.allowRemoteModels = false
env.allowLocalModels = true
env.localModelPath = 'iris://app/models/'
env.useBrowserCache = false
env.backends.onnx.wasm!.wasmPaths = 'iris://app/res/ort/'

let vlm: { model: PreTrainedModel; processor: Processor } | null = null
let asr: AutomaticSpeechRecognitionPipeline | null = null

export async function load(r: LoadRequest): Promise<void> {
  if (r.kind === 'judge') {
    const processor = await AutoProcessor.from_pretrained(r.id)
    const model = await AutoModelForImageTextToText.from_pretrained(r.id, { device: 'webgpu', dtype: { vision_encoder: 'q4f16', embed_tokens: 'q4f16', decoder_model_merged: 'q4f16' } })
    vlm = { model, processor }
  } else {
    const encoder = r.id === 'whisper-small' ? 'fp16' : 'fp32'
    asr = await pipeline('automatic-speech-recognition', r.id, { device: 'webgpu', dtype: { encoder_model: encoder, decoder_model_merged: 'q4' } })
  }
}

export async function judge(r: JudgeRequest): Promise<string> {
  if (!vlm) throw new Error('model not loaded')
  const { model, processor } = vlm
  const images = r.images.map((i) => new RawImage(new Uint8ClampedArray(i.data), i.width, i.height, 4).rgb())
  const text = processor.apply_chat_template([
    { role: 'system', content: [{ type: 'text', text: r.system }] },
    { role: 'user', content: [...images.map(() => ({ type: 'image' })), { type: 'text', text: r.prompt }] }
  ] as never, { add_generation_prompt: true, enable_thinking: false } as never) as unknown as string
  // Processors differ in argument order between model families.
  const flip = model.config.model_type?.startsWith('lfm')
  const imgs = images.length === 1 ? images[0] : images
  const inputs = await (flip ? processor(imgs, text, { add_special_tokens: false }) : processor(text, imgs))
  const out = (await model.generate({ ...inputs, max_new_tokens: 90, do_sample: false } as never)) as { slice: (...a: unknown[]) => unknown }
  const fresh = out.slice(null, [inputs.input_ids.dims.at(-1), null])
  return processor.batch_decode(fresh as never, { skip_special_tokens: true })[0] ?? ''
}

/** Left alone, the pipeline assumes English and translates. One decoder step tells which of the two languages it hears. */
async function detect(pcm: Float32Array): Promise<'en' | 'de'> {
  const { model, processor } = asr!
  const { input_features } = (await processor!(pcm.slice(0, 16_000 * 30))) as { input_features: Tensor }
  const config = model.generation_config as unknown as { decoder_start_token_id: number; lang_to_id: Record<string, number> }
  const start = new Tensor('int64', BigInt64Array.of(BigInt(config.decoder_start_token_id)), [1, 1])
  const { logits } = (await model({ input_features, decoder_input_ids: start })) as { logits: Tensor }
  const scores = logits.to('float32').data as Float32Array
  return scores[config.lang_to_id['<|de|>']!]! > scores[config.lang_to_id['<|en|>']!]! ? 'de' : 'en'
}

export async function transcribe(r: WhisperRequest): Promise<string> {
  if (!asr) throw new Error('model not loaded')
  const language = r.language === 'auto' ? await detect(r.pcm) : r.language
  const res = await asr(r.pcm, { task: 'transcribe', language, chunk_length_s: 30, stride_length_s: 5 } as never)
  return (Array.isArray(res) ? res.map((x) => x.text).join(' ') : res.text).trim()
}
