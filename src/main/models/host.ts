import { BrowserWindow } from 'electron'
import { constants, setPriority } from 'node:os'
import type { JudgeStatus } from '../../shared/state'

export interface ModelResult { ok: boolean; text: string; ms: number }

/**
 * One local model in one hidden, low priority window process. If it crashes or hangs, the app
 * goes on without it and tries again later.
 */
export class ModelHost {
  status: JudgeStatus = 'off'
  detail = ''
  private win: BrowserWindow | null = null
  private waiting = new Map<number, (r: ModelResult) => void>()
  private modelId = ''
  private nextId = 1
  private crashes: number[] = []

  constructor(
    private readonly kind: 'judge' | 'whisper',
    private readonly create: () => BrowserWindow,
    private readonly changed: () => void,
    private readonly timeoutMs: number
  ) {}

  owns(webContentsId: number): boolean {
    return this.win?.webContents.id === webContentsId
  }
  private set(status: JudgeStatus, detail = ''): void {
    this.status = status
    this.detail = detail
    this.changed()
  }

  start(id: string): void {
    if (this.win) return
    this.set('starting', 'Loading the model')
    this.modelId = id
    const win = this.create()
    this.win = win
    win.webContents.on('render-process-gone', (_e, d) => this.crashed(win, id, d.reason))
    win.webContents.once('did-finish-load', () => {
      try {
        setPriority(win.webContents.getOSProcessId(), constants.priority.PRIORITY_BELOW_NORMAL)
      } catch {
        // The process may already be gone; the crash handler deals with that.
      }
    })
  }

  private crashed(win: BrowserWindow, id: string, reason: string): void {
    if (this.win !== win) return
    this.stop()
    const now = Date.now()
    this.crashes = [...this.crashes.filter((t) => now - t < 600_000), now]
    if (this.crashes.length >= 3) this.set('failed', `The model process stopped (${reason})`)
    else {
      this.set('starting', 'Restarting the model')
      setTimeout(() => this.status === 'starting' && this.start(id), 5000)
    }
  }

  onStatus(s: 'hello' | 'ready' | 'failed', detail: string): void {
    if (s === 'hello') {
      this.win?.webContents.send('model.load', { kind: this.kind, id: this.modelId })
      return
    }
    if (s === 'failed') this.stop()
    this.set(s, detail)
  }
  onResult(id: number, r: ModelResult): void {
    this.waiting.get(id)?.(r)
    this.waiting.delete(id)
  }

  run(channel: 'model.judge' | 'model.whisper', payload: object): Promise<ModelResult> {
    if (!this.win || this.status !== 'ready') return Promise.resolve({ ok: false, text: 'model not ready', ms: 0 })
    const id = this.nextId++
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        resolve({ ok: false, text: 'timeout', ms: this.timeoutMs })
      }, this.timeoutMs)
      this.waiting.set(id, (r) => {
        clearTimeout(timer)
        resolve(r)
      })
      this.win!.webContents.send(channel, { id, ...payload })
    })
  }

  stop(): void {
    const w = this.win
    this.win = null
    for (const f of this.waiting.values()) f({ ok: false, text: 'stopped', ms: 0 })
    this.waiting.clear()
    if (w && !w.isDestroyed()) w.destroy()
    if (this.status !== 'off') this.set('off')
  }
}
