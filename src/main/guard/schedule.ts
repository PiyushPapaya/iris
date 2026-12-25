import type { StudyTime } from '../../shared/settings'

const MINUTE = 60_000
/** A reminder that nobody answers comes again, twice. */
const AGAIN_MS = 10 * MINUTE
const TIMES = 3
/** Later than this it is too late, for example when the laptop was off. */
const LATE_MS = 60 * MINUTE
/** How long it stays in the pill. */
const SHOW_MS = MINUTE

/** When the study time is on the day of `now`, or null when it is not on that day. */
export function startOn(s: StudyTime, now: number): number | null {
  const d = new Date(now)
  if (!s.days.includes(d.getDay())) return null
  const [h, m] = s.time.split(':').map(Number) as [number, number]
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime()
}

/** Reminds of study times. It only ever shows a message: a session starts when the user presses Start. */
export class Schedule {
  private known = new Map<string, { start: number; next: number; shown: number; done: boolean }>()
  private open: { time: StudyTime; until: number } | null = null

  /** The reminder to show right now. */
  tick(times: StudyTime[], now: number, busy: boolean): StudyTime | null {
    if (this.open && (now >= this.open.until || busy || !times.some((t) => t.id === this.open!.time.id))) this.open = null
    for (const t of times) {
      const start = startOn(t, now)
      if (start === null) continue
      let k = this.known.get(t.id)
      if (!k || k.start !== start) this.known.set(t.id, (k = { start, next: start, shown: 0, done: false }))
      if (k.done || now < k.next) continue
      // A session at that time is what the reminder is for.
      if (busy || now - start > LATE_MS || k.shown >= TIMES) k.done = true
      else if (!this.open) {
        k.shown++
        k.next = now + AGAIN_MS
        this.open = { time: t, until: now + SHOW_MS }
      }
    }
    return this.open?.time ?? null
  }

  answer(what: 'start' | 'snooze' | 'skip', now: number): StudyTime | null {
    const t = this.open?.time
    if (!t) return null
    const k = this.known.get(t.id)!
    this.open = null
    if (what === 'snooze') Object.assign(k, { next: now + AGAIN_MS, shown: 0 })
    else k.done = true
    return t
  }
}
