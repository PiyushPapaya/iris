/**
 * How the user holds the head at work and on the phone, learned from examples and from answers.
 * A phone in the lap is often out of the picture and lies where a tablet would, so only the user's own habits tell them apart.
 */
export const HABITS = ['screen', 'keys', 'tablet', 'think', 'lap', 'aside'] as const
export type Habit = (typeof HABITS)[number]
export interface HabitSample { habit: Habit; x: number[] }
export const isPhone = (h: Habit) => h === 'lap' || h === 'aside'

const NEAR = 7
const SPREAD = 1.1
const WINDOW_MS = 1200
/** A face that is gone keeps its last look for this long. */
const GONE_MS = 180_000
/** Long enough that a glance changes nothing. */
const CALM_MS = 3000

/** Head and eyes first. Where the head is changes with the chair, so it counts little. */
const vector = (g: number[]): number[] => [
  g[8]! / 0.12, g[9]! / 0.1, g[10]! / 0.25, (g[4]! + g[6]!) / 0.7, (g[5]! + g[7]!) / 0.6, (g[14]! + g[17]!) / 0.16, g[11]! / 0.4, g[12]! / 0.4, g[13]! / 0.4
]

export class HabitBook {
  private readonly ready: boolean
  constructor(readonly samples: HabitSample[]) {
    this.ready = [true, false].every((p) => samples.filter((s) => isPhone(s.habit) === p).length >= NEAR)
  }
  /** How likely this is phone use, 0 to 1. Null for a pose unlike everything that was shown. */
  phone(x: number[]): number | null {
    if (!this.ready) return null
    const near = this.samples.map((s) => ({ s, d: Math.sqrt(s.x.reduce((n, v, i) => n + (v - x[i]!) ** 2, 0) / x.length) })).sort((a, b) => a.d - b.d).slice(0, NEAR)
    if (near.reduce((n, a) => n + a.d, 0) / NEAR > SPREAD) return null
    const w = near.map((a) => 1 / (a.d + 0.05))
    return near.reduce((n, a, i) => n + (isPhone(a.s.habit) ? w[i]! : 0), 0) / w.reduce((a, b) => a + b, 0)
  }
}

/** Turns faces into one calm pose, also when the face disappears while the head bends down. */
export class HabitSense {
  private faces: { t: number; x: number[] | null }[] = []
  private known: { t: number; x: number[] } | null = null
  private said: { t: number; p: number | null }[] = []
  /** Poses of the last ten seconds, for when an answer says what they were. */
  private past: { t: number; x: number[] }[] = []
  private marked: number[][] = []

  add(gaze: number[] | null, t: number, book: HabitBook | null): void {
    const x = gaze && vector(gaze)
    this.faces = [...this.faces.filter((f) => t - f.t < WINDOW_MS), { t, x }]
    if (x) this.known = { t, x }
    const now = this.pose(t)
    if (now && t - (this.past.at(-1)?.t ?? 0) >= 500) this.past = [...this.past.filter((p) => t - p.t < 10_000), { t, x: now }]
    this.said = [...this.said.filter((s) => t - s.t < CALM_MS), { t, p: now && book ? book.phone(now) : null }]
  }
  /** Iris asks now. Afterwards the user looks up to answer, and that is no example. */
  mark(): void {
    this.marked = this.past.map((p) => p.x)
  }
  take(): number[][] {
    const m = this.marked
    this.marked = []
    return m
  }
  /** The last value says that the face is gone. */
  pose(t: number): number[] | null {
    const seen = this.faces.flatMap((f) => f.x ?? [])
    const n = this.faces.filter((f) => f.x).length
    if (n > this.faces.length / 2) return [...Array.from({ length: 9 }, (_, i) => this.faces.reduce((s, f) => s + (f.x?.[i] ?? 0), 0) / n), 0]
    if (seen.length === 0 && !this.known) return null
    return this.known && t - this.known.t < GONE_MS ? [...this.known.x, 4] : null
  }
  /** Null until it was seen for a while, or if most of it was like nothing that was shown. */
  phone(now: number): number | null {
    const all = this.said.filter((s) => now - s.t < CALM_MS)
    const got = all.flatMap((s) => s.p ?? [])
    if (all.length < 4 || now - all[0]!.t < CALM_MS * 0.6 || got.length < all.length / 2) return null
    return got.reduce((a, b) => a + b, 0) / got.length
  }
}

let book: HabitBook | null = null
export const setHabits = (b: HabitBook | null): void => void (book = b)
export const habitBook = (): HabitBook | null => book
