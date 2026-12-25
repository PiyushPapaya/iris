import * as canary from './canary'
import * as parakeet from './parakeet'

/** Runs the speech model in its own process on the processor. It has nothing to do but turn sound into text. */
export type ToWorker = { type: 'load'; dir: string; fixed: boolean } | { type: 'run'; id: number; pcm: Float32Array; languages: string[] }
export type FromWorker = { type: 'ready' } | { type: 'failed'; detail: string } | { type: 'result'; id: number; ok: boolean; texts: string[] }

let hear: (pcm: Float32Array, languages: string[]) => Promise<string[]>

const answer = (m: FromWorker) => process.parentPort.postMessage(m)
/** One piece after the other, in the order they were spoken. */
let queue: Promise<void> = Promise.resolve()
process.parentPort.on('message', ({ data }: { data: ToWorker }) => {
  queue = queue.then(async () => {
    if (data.type === 'load') {
      hear = data.fixed ? canary.transcribe : async (pcm) => [await parakeet.transcribe(pcm)]
      await (data.fixed ? canary : parakeet).load(data.dir).then(() => answer({ type: 'ready' }), (e: unknown) => answer({ type: 'failed', detail: String(e).slice(0, 300) }))
    } else await hear(data.pcm, data.languages).then((texts) => answer({ type: 'result', id: data.id, ok: true, texts }), () => answer({ type: 'result', id: data.id, ok: false, texts: [] }))
  })
})
