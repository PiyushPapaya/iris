import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Loss } from '../engine/loss'

const FLUSH_MS = 10_000
const KEEP_DAYS = 45
/** All days together. The oldest go first. */
const KEEP_BYTES = 400e6

/** One moment, once per second in a session. Numbers and app names, never titles, pictures or sound. */
export interface Moment {
  /** Gaze features, only while the eyes were seen. */
  g: number[] | null
  /** What was looked at, and how clearly it was that and nothing else. */
  on: string | null; sure: number | null; zone: string | null
  app: string | null; look: string | null
  state: string | null; why: string | null
  idle: number; face: boolean | null; phone: number; down: boolean | null; habit: number | null; held: string | null
  light: number
}
export type Happened =
  | { k: 'start'; mode: string; places: string[] }
  | { k: 'end' }
  /** A real click: the display it was on, the one Iris picked before it learned from it, the error, and the place on the display from 0 to 1. */
  | { k: 'click'; want: string; got: string | null; cm: number; used: boolean; g: number[]; at: [number, number] }
  | { k: 'asked'; about: string; answer: string }
  /** "That was wrong" about a warning. */
  | { k: 'wrong'; why: string }
  /** The hand was gone for a moment although it was there. */
  | ({ k: 'lost' } & Loss)
  /** A sign of the face ran its action. */
  | { k: 'face'; id: string }
  /** `undone`: the mouse or keyboard was used right after it. `x` is the shape of the hand. */
  | { k: 'air'; id: string; undone: boolean; x: number[] | null; pose: Record<string, number> | null }

const short = (_: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v)

/** Writes down what Iris saw and decided, one line per moment and one file per day, so that it can be improved with real numbers. */
export class Journal {
  private lines: string[] = []
  private flushed = 0
  private pruned = ''

  constructor(private readonly dir: string, private readonly on: () => boolean) {}

  add(t: number, row: ({ k: 's' } & Moment) | Happened): void {
    if (!this.on()) return
    this.lines.push(JSON.stringify({ t: Math.round(t), ...row }, short))
    if (t - this.flushed >= FLUSH_MS) this.flush(t)
  }

  flush(t: number): void {
    this.flushed = t
    if (this.lines.length === 0) return
    const text = `${this.lines.join('\n')}\n`
    this.lines = []
    const d = new Date(t)
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    try {
      mkdirSync(this.dir, { recursive: true })
      appendFileSync(join(this.dir, `${day}.jsonl`), text)
      if (this.pruned !== day) this.prune(day)
    } catch (e) {
      // A full disk must never stop a session.
      console.error('journal', e instanceof Error ? e.message : e)
    }
  }

  private prune(day: string): void {
    this.pruned = day
    let room = KEEP_BYTES
    this.files().reverse().forEach((f, i) => {
      room -= statSync(join(this.dir, f)).size
      if (i > 0 && (i >= KEEP_DAYS || room < 0)) rmSync(join(this.dir, f))
    })
  }
  private files(): string[] {
    return existsSync(this.dir) ? readdirSync(this.dir).filter((f) => /^\d{4}-\d\d-\d\d\.jsonl$/.test(f)).sort() : []
  }

  clear(): void {
    this.lines = []
    for (const f of this.files()) rmSync(join(this.dir, f))
  }
}
