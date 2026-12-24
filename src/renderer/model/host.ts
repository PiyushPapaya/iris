import { judge, load, transcribe, type JudgeRequest, type LoadRequest, type WhisperRequest } from './main'

async function answer(id: number, run: () => Promise<string>): Promise<void> {
  const t = performance.now()
  try {
    const text = await run()
    await window.iris.call('model.result', { id, ok: true, text: text.slice(0, 8000), ms: performance.now() - t })
  } catch (e) {
    await window.iris.call('model.result', { id, ok: false, text: String(e).slice(0, 500), ms: performance.now() - t })
  }
}
window.iris.on('model.load', (r: LoadRequest) => {
  load(r).then(
    () => window.iris.call('model.status', { status: 'ready', detail: '' }),
    (e: unknown) => window.iris.call('model.status', { status: 'failed', detail: String(e).slice(0, 500) })
  )
})
window.iris.on('model.judge', (r: JudgeRequest) => void answer(r.id, () => judge(r)))
window.iris.on('model.whisper', (r: WhisperRequest) => void answer(r.id, () => transcribe(r)))
// Only now can this page hear what it should load.
void window.iris.call('model.status', { status: 'hello', detail: '' })
