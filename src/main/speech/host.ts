import { utilityProcess, type UtilityProcess } from 'electron'
import { join } from 'node:path'
import type { FromWorker, ToWorker } from './worker'

/** Turns sound into text. The model stays loaded, because loading takes longer than writing. */
export interface Transcriber {
  start(): void
  stop(): void
  /** One text per language, or a single one from a model that chooses the language itself. Null when it did not work. */
  run(pcm: Float32Array, languages: string[]): Promise<string[] | null>
}
/** `fixed`: the model is told the language. */
export interface SpeechModel { dir: string; fixed: boolean }

export class SpeechHost implements Transcriber {
  private child: UtilityProcess | null = null
  private loaded = ''
  private waiting = new Map<number, (texts: string[] | null) => void>()
  private nextId = 1

  constructor(private readonly model: () => SpeechModel) {}

  start(): void {
    const m = this.model()
    if (this.child && this.loaded === m.dir) return
    this.stop()
    const child = utilityProcess.fork(join(__dirname, 'speech.js'), [], { serviceName: 'Iris speech' })
    this.child = child
    this.loaded = m.dir
    child.on('message', (r: FromWorker) => {
      if (this.child !== child) return
      if (r.type === 'failed') {
        console.error('speech model failed', r.detail)
        this.stop()
      } else if (r.type === 'result') {
        this.waiting.get(r.id)?.(r.ok ? r.texts : null)
        this.waiting.delete(r.id)
      }
    })
    child.on('exit', () => this.child === child && this.stop())
    this.send({ type: 'load', ...m })
  }
  private send(m: ToWorker): void {
    this.child?.postMessage(m)
  }

  stop(): void {
    const c = this.child
    this.child = null
    c?.kill()
    for (const done of this.waiting.values()) done(null)
    this.waiting.clear()
  }

  run(pcm: Float32Array, languages: string[]): Promise<string[] | null> {
    this.start()
    const id = this.nextId++
    return new Promise((resolve) => {
      this.waiting.set(id, resolve)
      this.send({ type: 'run', id, pcm, languages })
    })
  }
}
