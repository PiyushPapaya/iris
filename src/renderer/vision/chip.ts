import type { InferenceSession } from 'onnxruntime-web/webgpu'

/** The neural processor of the laptop, or the graphics chip, which every other network, the pictures and the display share. */
export type Chip = 'npu' | 'gpu' | 'cpu'
type Ort = Pick<typeof import('onnxruntime-web/webgpu'), 'InferenceSession'>
type Options = InferenceSession.SessionOptions

const TRIES = 4

/**
 * Sets a network up on the neural processor and falls back to the graphics chip. Chromium only reaches the neural processor
 * through WebNN, which is experimental. It may hand the work to a slower chip without a word, so the network has to prove
 * its speed: `most` is what one run may take, in milliseconds.
 */
export async function onChip(ort: Ort, url: string, o: Options, most: number, run: (net: InferenceSession) => Promise<unknown>): Promise<{ net: InferenceSession; chip: Chip }> {
  if ('ml' in navigator) {
    let net: InferenceSession | null = null
    try {
      net = await ort.InferenceSession.create(url, { ...o, executionProviders: [{ name: 'webnn', deviceType: 'npu' }], logSeverityLevel: 3 })
      let ms = Infinity
      for (let i = 0; i < TRIES; i++) {
        const from = performance.now()
        await run(net)
        ms = Math.min(ms, performance.now() - from)
      }
      if (ms <= most) return { net, chip: 'npu' }
      console.warn(`neural processor too slow, ${Math.round(ms)} ms`)
    } catch (e) {
      console.warn('no neural processor', e)
    }
    await net?.release()
  }
  return { net: await ort.InferenceSession.create(url, { ...o, executionProviders: ['webgpu'], logSeverityLevel: 3 }), chip: 'gpu' }
}
