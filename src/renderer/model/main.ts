import { AutoModelForImageTextToText, AutoProcessor, env, RawImage, type PreTrainedModel, type Processor } from '@huggingface/transformers'

/** Runs one local model in its own process. It has no network access and answers with short text only. */
export interface JudgeRequest { id: number; system: string; prompt: string; /** Left out for questions about text. */ image?: { data: Uint8Array; width: number; height: number } }

env.allowRemoteModels = false
env.allowLocalModels = true
env.localModelPath = 'iris://app/models/'
env.useBrowserCache = false
env.backends.onnx.wasm!.wasmPaths = 'iris://app/res/ort/'

let vlm: { model: PreTrainedModel; processor: Processor } | null = null

export async function load(id: string): Promise<void> {
  const processor = await AutoProcessor.from_pretrained(id)
  const model = await AutoModelForImageTextToText.from_pretrained(id, { device: 'webgpu', dtype: { vision_encoder: 'q4f16', embed_tokens: 'q4f16', decoder_model_merged: 'q4f16' } })
  vlm = { model, processor }
}

export async function judge(r: JudgeRequest): Promise<string> {
  if (!vlm) throw new Error('model not loaded')
  const { model, processor } = vlm
  const image = r.image && new RawImage(new Uint8ClampedArray(r.image.data), r.image.width, r.image.height, 4).rgb()
  const text = processor.apply_chat_template([
    { role: 'system', content: [{ type: 'text', text: r.system }] },
    { role: 'user', content: [...(image ? [{ type: 'image' }] : []), { type: 'text', text: r.prompt }] }
  ] as never, { add_generation_prompt: true, enable_thinking: false } as never) as unknown as string
  // Processors differ in argument order between model families.
  const flip = model.config.model_type?.startsWith('lfm')
  const inputs = await (!image ? processor.tokenizer!(text, { add_special_tokens: false }) : flip ? processor(image, text, { add_special_tokens: false }) : processor(text, image))
  const out = (await model.generate({ ...inputs, max_new_tokens: 90, do_sample: false } as never)) as { slice: (...a: unknown[]) => unknown }
  const fresh = out.slice(null, [inputs.input_ids.dims.at(-1), null])
  return processor.batch_decode(fresh as never, { skip_special_tokens: true })[0] ?? ''
}
