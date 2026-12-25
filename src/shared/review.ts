import type { SessionRecord } from './state'

const min = (sec: number) => Math.round(sec / 60)
const m = (v: number) => `${v} ${v === 1 ? 'minute' : 'minutes'}`

export interface Review { well: string; pulled: string; tip: string }

/** What went well, what pulled the user away and one thing to try, all from the numbers of the session. */
export function review(r: SessionRecord): Review {
  const total = r.focused + r.drift + r.unknown
  const top = Object.entries(r.distractions).sort((a, b) => b[1] - a[1])[0]
  const well = r.longest >= 300 ? `${m(min(r.longest))} in one go was your longest stretch.` : total > 0 && r.focused / total >= 0.8 ? 'You stayed on it most of the time.' : 'You sat down and started.'
  const pulled = top && top[1] >= 30 ? `${top[0]} took ${top[1] < 60 ? 'less than a minute' : m(min(top[1]))}${r.detours && r.detours > 1 ? `, in ${r.detours} detours altogether` : ''}.` : 'Nothing worth mentioning.'
  return { well, pulled, tip: tip(r, top) }
}

function tip(r: SessionRecord, top: [string, number] | undefined): string {
  const at = r.minutes.flatMap((x, i) => (x.s === 'd' ? [i] : []))
  // Three minutes or more of drifting, nearly all of it late: the session was too long, not the day too weak.
  const from = at[Math.floor(at.length * 0.1)]
  if (at.length >= 3 && from !== undefined && from >= 15 && from >= r.minutes.length * 0.5) return `It went well until about minute ${from}. Plan ${Math.max(15, Math.floor(from / 5) * 5)} minutes next time, then a break.`
  if (top && top[1] >= 60) {
    if (top[0] === 'Phone' || top[0] === 'Head down') return 'Put the phone in another room before you start.'
    if (top[0] === 'Looking away' || top[0] === 'No activity') return 'Write down the very next step before you start, so there is always something to do.'
    return `Close ${top[0]} before you start.`
  }
  if (r.stuck) return 'You were stuck. Start next time with that question while you are fresh.'
  if (r.finished === 'no' || r.finished === 'partly') return 'Pick a smaller part next time, so that you can finish it.'
  return 'Do it the same way next time.'
}
