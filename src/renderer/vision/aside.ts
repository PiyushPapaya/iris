import type { Chip } from './chip'
import type { Answer, Name, Order } from './aside.worker'

type Work = Extract<Order, { frame: VideoFrame }>

/** The slowest network takes a quarter of a second, its first picture some seconds. */
const STUCK_MS = 30_000

/** A network on a thread of its own, see aside.worker.ts. One picture at a time: while it works, newer pictures pass by and none waits. */
export class Aside {
  /** Where the network runs, once that is known. */
  chip: Chip | null = null
  private worker: Worker | null = null
  private state: 'off' | 'loading' | 'ready' = 'off'
  private failed = 0
  /** Answers come in the order of the questions. More than one only waits when the camera was opened anew meanwhile. */
  private readonly waiting: { done: (a: { value: unknown; ms: number }) => void; failed: (e: Error) => void }[] = []
  private patience: ReturnType<typeof setTimeout> | undefined
  constructor(private readonly name: Name) {}

  private start(): Worker {
    const w = new Worker(new URL('./aside.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<Answer>) => {
      const a = e.data
      if (a.is === 'done' || a.is === 'failed') {
        const x = this.waiting.shift()
        this.watch()
        if (a.is === 'done') x?.done(a)
        else x?.failed(new Error(a.why))
      } else if (this.state === 'loading') {
        this.state = a.is === 'ready' ? 'ready' : 'off'
        if (a.is === 'ready') this.chip = a.chip
        else {
          this.failed++
          console.error('model failed', a.why)
        }
      }
    }
    return w
  }

  /** Loads the network when it is first needed and frees it when nothing uses it. True once it can work. */
  want(on: boolean): boolean {
    if (!on) {
      if (this.state !== 'off') this.worker!.postMessage({ do: 'free' } satisfies Order)
      this.state = 'off'
      this.failed = 0
    } else if (this.state === 'off' && !this.hopeless) {
      this.state = 'loading'
      this.worker ??= this.start()
      this.worker.postMessage({ do: 'load', name: this.name } satisfies Order)
    }
    return this.state === 'ready'
  }
  /** A graphics driver that was reset never answers. Without this the hand would stand still for ever. */
  private watch(): void {
    clearTimeout(this.patience)
    if (this.waiting.length === 0) return
    this.patience = setTimeout(() => {
      console.error('network stuck', this.name)
      this.worker?.terminate()
      this.worker = null
      this.state = 'off'
      this.waiting.splice(0).forEach((x) => x.failed(new Error(`${this.name} did not answer`)))
    }, STUCK_MS)
  }

  /** It does not run on this computer. */
  get hopeless(): boolean {
    return this.failed >= 3
  }
  get busy(): boolean {
    return this.waiting.length > 0
  }

  /** The picture is given away and closed over there. */
  run<T>(o: Work): Promise<{ value: T; ms: number }> {
    return new Promise((done, failed) => {
      this.waiting.push({ done: done as (a: { value: unknown; ms: number }) => void, failed })
      this.worker!.postMessage(o, [o.frame])
      this.watch()
    })
  }
}
