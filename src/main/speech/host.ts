import { utilityProcess, type UtilityProcess } from 'electron'
import { join } from 'node:path'
import type { FromWorker, ToWorker } from './worker'

/** Turns sound into text. The model stays loaded, because loading takes longer than writing. */
export interface Transcriber {
  start(): void
  stop(): void
  /** Resolves with null when it did not work. */
  run(pcm: Float32Array): Promise<string | null>
}

export class SpeechHost implements Transcriber {
  private child: UtilityProcess | null = null
  private waiting = new Map<number, (text: string | null) => void>()
  private nextId = 1

  constructor(private readonly dir: string) {}

  start(): void {
    if (this.child) return
    const child = utilityProcess.fork(join(__dirname, 'speech.js'), [], { serviceName: 'Iris speech' })
    this.child = child
    child.on('message', (m: FromWorker) => {
      if (m.type === 'failed') {
        console.error('speech model failed', m.detail)
        this.stop()
      } else if (m.type === 'result') {
        this.waiting.get(m.id)?.(m.ok ? m.text : null)
        this.waiting.delete(m.id)
      }
    })
    child.on('exit', () => this.child === child && this.stop())
    this.send({ type: 'load', dir: this.dir })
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

  run(pcm: Float32Array): Promise<string | null> {
    this.start()
    const id = this.nextId++
    return new Promise((resolve) => {
      this.waiting.set(id, resolve)
      this.send({ type: 'run', id, pcm })
    })
  }
}
