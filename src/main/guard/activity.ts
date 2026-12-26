import type { Activity, GuardState } from '../../shared/state'
import type { Evidence, Facts } from './engine'

/** What the controller knows beyond the facts, in words. */
export interface Hints { /** Name of the display or device the eyes are on. */ place: string | null; /** Why the window in front counts as it does. */ because: string | null; /** The window the eyes are on, if it is not the one in front. */ looking?: string | null }

/** One answer to "what is happening right now, and does it fit the goal?". It explains; it never decides anything. */
export function describe(state: GuardState, why: Evidence | null, f: Facts, h: Hints): Activity {
  const place = h.place ? `, eyes on ${h.place}` : ''
  if (state === 'BREAK') return { text: 'On a break', fits: 'unknown', sure: 1, reason: '' }
  if (state === 'AWAY') return { text: f.camera === 'blocked' ? 'Camera covered' : 'Away from the desk', fits: 'unknown', sure: 0.9, reason: f.camera === 'blocked' ? 'The camera sees nothing' : 'Nobody in view' }
  if (why) {
    const sure = why.source === 'app' ? 0.95 : why.source === 'screen' ? 0.8 : why.source === 'phone' ? 0.85 : why.source === 'posture' ? 0.6 : 0.7
    const text = why.source === 'app' || why.source === 'screen' ? `On ${why.label}` : why.source === 'phone' ? 'On your phone' : why.text
    const reason = why.source === 'app' ? `${why.label} counts as a distraction${place}` : why.source === 'screen' ? 'Two screen checks found something else' : why.source === 'phone' ? why.text : `Judged by the camera${place}`
    return { text, fits: 'no', sure, reason }
  }
  if (state === 'FOCUSED' && (f.eyes === 'paper' || f.eyes === 'tablet')) return { text: f.eyes === 'paper' ? 'Working on paper' : 'Working on your tablet', fits: 'yes', sure: 0.8, reason: `Eyes on ${h.place ?? `your ${f.eyes}`}` }
  if (!f.front) return { text: 'Nothing open that says it', fits: 'unknown', sure: 0, reason: 'No app in front' }
  // The keyboard may belong to one window while the eyes read another. What is looked at is what is happening.
  if (h.looking) return { text: `Looking at ${h.looking}`, fits: state === 'FOCUSED' ? 'yes' : 'unknown', sure: state === 'FOCUSED' ? 0.75 : 0.5, reason: sentence(`${h.place ? `eyes on ${h.place}` : 'eyes there'}, ${f.idleMs < 10_000 ? 'typing or clicking in' : 'in front is'} ${f.front.label}`) }
  // Every sign that agrees makes it surer. Eyes that cannot be placed leave a doubt.
  const using = f.idleMs < 10_000
  const sure = Math.min(1, 0.55 + (f.front.cls === 'work' ? 0.15 : 0) + (f.eyes === 'laptop' ? 0.15 : 0) + (using ? 0.15 : 0))
  const signs = [h.because, using ? 'keyboard or mouse in use' : null, h.place ? `eyes on ${h.place}` : null].filter((x) => x !== null)
  const reason = signs.length ? sentence(signs.join(', ')) : 'No clear sign yet'
  if (state === 'FOCUSED') return { text: `In ${f.front.label}`, fits: 'yes', sure, reason }
  return { text: `In ${f.front.label}`, fits: 'unknown', sure: Math.min(sure, 0.5), reason }
}
const sentence = (s: string) => s[0]!.toUpperCase() + s.slice(1)
