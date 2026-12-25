import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { Rule } from '../../shared/settings'
import { classify, pageTitle, type TabInfo } from '../guard/rules'
import type { OpenTab } from './session'

const EVERY_MS = 5000
/** Tabs that were not used for longer are a collection, not a temptation. */
const RECENT_MS = 30 * 60_000

/** Knows the open tabs of Zen and Firefox without any extension. Runs only during a session. */
export class Tabs {
  private worker: Worker | null = null
  private list: OpenTab[] = []
  private asked = 0

  constructor(private readonly roots: string[]) {}

  tick(wanted: boolean, now: number): void {
    if (!wanted) return this.stop()
    if (now - this.asked < EVERY_MS) return
    this.asked = now
    if (!this.worker) {
      const w = new Worker(join(__dirname, 'tabs.js'))
      w.on('message', (t: OpenTab[] | null) => {
        if (t && this.worker === w) this.list = t
      })
      w.on('error', () => {
        if (this.worker === w) this.worker = null
      })
      this.worker = w
    }
    this.worker.postMessage(this.roots)
  }
  stop(): void {
    void this.worker?.terminate()
    this.worker = null
    this.list = []
    this.asked = 0
  }
  install(list: OpenTab[]): void {
    this.list = list
  }

  /** The address behind a window title. Null when no tab has that title, or several pages share it. */
  find(title: string): TabInfo | null {
    const t = pageTitle(title)
    const hits = t ? this.list.filter((x) => pageTitle(x.title) === t) : []
    const one = hits[0]
    return one && hits.every((h) => h.domain === one.domain && h.path === one.path) ? { domain: one.domain, path: one.path } : null
  }
  /** Names of the distracting sites among the tabs used lately. */
  distracting(rules: Rule[], subject: string, now: number): string[] {
    return [...new Set(this.list.filter((t) => now - t.usedAt < RECENT_MS)
      .map((t) => classify({ hwnd: 0, process: 'firefox.exe', path: '', title: t.title }, rules, subject, t))
      .filter((c) => c.cls === 'distracting').map((c) => c.label))]
  }
}
