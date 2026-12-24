import type { SessionRecord } from './state'

export interface Summary { focused: number; drift: number; strikes: number; longest: number; distractions: [string, number][]; /** Drifting seconds by hour of the day. */ hours: number[]; days: { day: string; focused: number; drift: number }[] }

/** The last seven days, today included. */
export function week(all: SessionRecord[], now: number): Summary {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now)
    d.setDate(d.getDate() - 6 + i)
    return { key: d.toDateString(), day: d.toLocaleDateString('en', { weekday: 'short' }), focused: 0, drift: 0 }
  })
  const out: Summary = { focused: 0, drift: 0, strikes: 0, longest: 0, distractions: [], hours: new Array<number>(24).fill(0), days: [] }
  const seen = new Map<string, number>()
  for (const s of all) {
    const day = days.find((d) => d.key === new Date(s.startedAt).toDateString())
    if (!day) continue
    day.focused += s.focused
    day.drift += s.drift
    out.focused += s.focused
    out.drift += s.drift
    out.strikes += s.strikes.filter((x) => !x.wrong).length
    out.longest = Math.max(out.longest, s.longest)
    for (const [k, v] of Object.entries(s.distractions)) seen.set(k, (seen.get(k) ?? 0) + v)
    s.minutes.forEach((m, i) => {
      if (m.s === 'd') out.hours[new Date(s.startedAt + i * 60_000).getHours()]! += 60
    })
  }
  out.distractions = [...seen].sort((a, b) => b[1] - a[1]).slice(0, 5)
  out.days = days.map(({ day, focused, drift }) => ({ day, focused, drift }))
  return out
}
