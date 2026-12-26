import type { HandPoints } from '../shared/signals'
import { limitAt } from './pace'

/**
 * Movements the user showed: a few examples each, compared as wholes.
 * A sign that is only held works the same way, as the movement from a loose hand into the sign.
 */
export interface Motion { id: string; ms: number; rows: number[][] }
export interface Seen { t: number; at: [number, number]; size: number; tips: number[] }

const ROWS = 10
const TIPS = [4, 8, 12, 16, 20]
/** The way of the hand counts more than one fingertip. */
const WAY = 1.5
const SHORTEST = 200
const LONGEST = 1200
const HOLE_MS = 160
const REST_MS = 900
/** A new example may lie a little further out than the ones known. */
const ROOM = 1.3
const FLOOR = 0.1

export function seen(p: HandPoints, size: number, t: number): Seen {
  const at: [number, number] = [(p[5]![0] + p[9]![0]) / 2, (p[5]![1] + p[9]![1]) / 2]
  return { t, at, size, tips: TIPS.flatMap((i) => [(p[i]![0] - at[0]) / size, (p[i]![1] - at[1]) / size]) }
}

/** The stretch from `from` to `to` in ten even steps, seen from where it ended. */
function rows(track: Seen[], from: number, to: number): number[][] | null {
  const hole = limitAt(HOLE_MS, track.map((s) => s.t))
  const part = track.filter((s) => s.t >= from - hole && s.t <= to)
  if (part.length < 4 || part[0]!.t > from + hole || part.some((s, i) => i > 0 && s.t - part[i - 1]!.t > hole)) return null
  const size = part.map((s) => s.size).sort((a, b) => a - b)[part.length >> 1]!
  const end = part.at(-1)!
  return Array.from({ length: ROWS }, (_, i) => {
    const t = from + ((to - from) * i) / (ROWS - 1)
    const k = Math.max(1, part.findIndex((s) => s.t >= t))
    const [a, b] = [part[k - 1]!, part[k]!]
    const u = Math.min(1, Math.max(0, (t - a.t) / Math.max(1, b.t - a.t)))
    const mix = (x: number, y: number) => x + (y - x) * u
    return [...a.tips.map((v, j) => mix(v, b.tips[j]!)), ((mix(a.at[0], b.at[0]) - end.at[0]) / size) * WAY, ((mix(a.at[1], b.at[1]) - end.at[1]) / size) * WAY]
  })
}

/** Later moments count more: how a movement begins depends on what the hand did before. */
export function apart(a: number[][], b: number[][]): number {
  let sum = 0
  let of = 0
  for (let i = 0; i < ROWS; i++) {
    const w = i + 2
    of += w
    let d = 0
    for (let j = 0; j < a[i]!.length; j++) d += (a[i]![j]! - b[i]![j]!) ** 2
    sum += (w * d) / a[i]!.length
  }
  return Math.sqrt(sum / of)
}

/** Finds the movement in what was seen after a prompt: from the moment the hand changes until it has changed the most. */
export function cut(id: string, track: Seen[]): Motion | null {
  if (track.length < 8) return null
  const rest = track.slice(0, 3)
  const mean = (f: (s: Seen) => number) => rest.reduce((n, s) => n + f(s), 0) / rest.length
  const [x, y] = [mean((s) => s.at[0]), mean((s) => s.at[1])]
  const tips = rest[0]!.tips.map((_, i) => mean((s) => s.tips[i]!))
  const off = track.map((s) => Math.hypot(...s.tips.map((v, i) => v - tips[i]!), ((s.at[0] - x) / s.size) * WAY, ((s.at[1] - y) / s.size) * WAY))
  const top = Math.max(...off)
  if (top < 0.5) return null
  const last = off.findIndex((v) => v >= top * 0.9)
  let first = last
  while (first > 0 && off[first]! > top * 0.12) first--
  const to = track[last]!.t
  const ms = Math.min(LONGEST, Math.max(SHORTEST, to - track[first]!.t))
  const r = rows(track, to - ms, to)
  return r && { id, ms, rows: r }
}

export class MotionBook {
  private readonly limits = new Map<string, number>()
  readonly longest: number

  /** `others` are movements that mean nothing. They keep the limits tight. */
  constructor(readonly motions: Motion[], others: Motion[] = []) {
    this.longest = Math.max(0, ...motions.map((m) => m.ms))
    for (const id of new Set(motions.map((m) => m.id))) {
      const mine = motions.filter((m) => m.id === id)
      const near = (m: Motion, all: Motion[]) => Math.min(...all.filter((x) => x !== m).map((x) => apart(m.rows, x.rows)))
      const spread = mine.length > 1 ? Math.max(...mine.map((m) => near(m, mine))) : FLOOR
      const wrong = Math.min(...mine.map((m) => near(m, [...motions.filter((x) => x.id !== id), ...others])))
      this.limits.set(id, Math.min(Math.max(spread * ROOM, FLOOR), wrong * 0.8))
    }
  }

  /** The movement that ends right now, and how far it is from the examples. Below 1 it counts. */
  best(track: Seen[], now: number): { id: string; score: number } | null {
    let out: { id: string; score: number } | null = null
    const cache = new Map<number, number[][] | null>()
    for (const m of this.motions) for (const speed of [0.8, 1, 1.25]) {
      const ms = Math.round((m.ms * speed) / 50) * 50
      if (!cache.has(ms)) cache.set(ms, rows(track, now - ms, now))
      const r = cache.get(ms)
      if (!r) continue
      const score = apart(r, m.rows) / this.limits.get(m.id)!
      if (!out || score < out.score) out = { id: m.id, score }
    }
    return out
  }
}

let book: MotionBook | null = null
export const setMotions = (b: MotionBook | null): void => void (book = b)
export const motionBook = (): MotionBook | null => book

/** Watches one hand and says when it made a movement from the book. */
export class MotionDetector {
  private track: Seen[] = []
  private at = -1e9
  /** A held sign counts once, until the hand did something else. */
  private armed = true

  reset(): void {
    this.track = []
  }
  add(p: HandPoints | null, size: number, t: number): string | null {
    if (!book || !p) return null
    this.track = [...this.track.filter((s) => t - s.t < book!.longest * 1.25 + 2 * limitAt(HOLE_MS, this.track.map((x) => x.t))), seen(p, size, t)]
    const b = book.best(this.track, t)
    if (!b || b.score > 1.3) this.armed = true
    if (!b || b.score >= 1 || !this.armed || t - this.at < REST_MS) return null
    this.at = t
    this.armed = false
    return b.id
  }
}
