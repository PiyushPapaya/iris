import type { GestureId } from '../shared/settings'
import { TAUGHT, type Taught } from './personal'

export type LessonId = 'signs' | 'motion' | 'own'
/** One thing to show. `cues` asks for it several times, once per sound. `use` says what the take is for. */
export interface Take { id: string; title: string; how: string; cues: number; ms: number; use: 'teach' | 'test' | 'others' }

const SIGNS: Record<Taught, [name: string, how: string]> = {
  other: ['Relaxed hand', 'Hold your hand loosely in view, as if it had nothing to do. Move it a little.'],
  palm: ['Open hand', 'Spread your fingers and face the camera.'],
  fist: ['Fist', 'Close your hand.'],
  two: ['Two fingers', 'Index and middle finger up, the others closed.'],
  point: ['Pointing', 'Only the index finger up.'],
  index: ['Thumb and index finger', 'Let the tips touch.'],
  middle: ['Thumb and middle finger', 'Let the tips touch.'],
  ring: ['Thumb and ring finger', 'Let the tips touch.']
}
export const signName = (s: Taught) => SIGNS[s][0]

type Shown = [id: GestureId, title: string, how: string]
const SWIPES: Shown[] = [
  ['swipeLeft', 'Swipe left', 'Move your open hand quickly to the left, then bring it back slowly.'],
  ['swipeRight', 'Swipe right', 'Move your open hand quickly to the right, then bring it back slowly.'],
  ['swipeUp', 'Swipe up', 'Move your open hand quickly up, then bring it back slowly.'],
  ['swipeDown', 'Swipe down', 'Move your open hand quickly down, then bring it back slowly.']
]
/** What matters most for daily use, so it is tried ten times. */
const FIRST: Shown[] = [
  ['pinch', 'Click', 'Point with your index finger, then touch it briefly with your thumb.'],
  ['scroll', 'Scroll', 'Hold up index and middle finger and move them up or down. Close your hand loosely in between.'],
  ['fist', 'Fist', 'Close your open hand, hold it for a moment, open it again.'],
  ['ringPinch', 'Quick wheel', 'Touch thumb and ring finger for a moment.']
]
const cues = (use: Take['use'], n: number, [id, title, how]: Shown): Take => ({ id, title, how: `${how} Once per sound. Keep your hand up in between.`, cues: n, ms: n * 2000, use })
const hold = (id: string, title: string, how: string, use: Take['use'], ms = 4000): Take => ({ id, title, how, cues: 0, ms, use })
const FREE = 'Do anything else that you do at your desk: rest your hand, scratch your head, reach for a cup, point at the screen, gesture while you talk.'

export function lesson(id: LessonId, name = ''): Take[] {
  if (id === 'signs') return (['teach', 'test'] as const).flatMap((use) => TAUGHT.map((s) => hold(s, ...SIGNS[s], use)))
  if (id === 'own') {
    const mine: Shown = ['own' as GestureId, name, 'Make your gesture, then go back to a loose hand.']
    return [cues('teach', 5, mine), hold('others', 'Everything else', `${FREE} Also click, scroll and swipe a little.`, 'others', 20_000), cues('test', 5, mine)]
  }
  return [
    ...SWIPES.map((s) => cues('teach', 5, s)),
    ...(['index', 'middle', 'ring'] as const).map((s) => hold(s, `${SIGNS[s][0]}, moving`, 'Keep the tips together and move your hand around, sometimes quickly.', 'teach')),
    ...FIRST.map((s) => cues('test', 10, s)),
    cues('test', 5, ['middlePinch', 'Right click', 'Touch thumb and middle finger briefly.']),
    ...SWIPES.map((s) => cues('test', 5, s)),
    hold('others', 'Everything else', FREE, 'others', 45_000)
  ]
}
