import type { FaceSign, GestureId } from '../shared/settings'
import { HABITS, type Habit } from './habits'
import { TAUGHT, type Taught } from './personal'

export type LessonId = 'signs' | 'motion' | 'own' | 'habits' | 'face'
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
  pinky: ['Thumb and little finger', 'Let the tips touch.']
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
  ['pinkyPinch', 'Quick wheel', 'Touch thumb and little finger for a moment.']
]
const cues = (use: Take['use'], n: number, [id, title, how]: Shown): Take => ({ id, title, how: `${how} Once per sound. Keep your hand up in between.`, cues: n, ms: n * 2000, use })
const hold = (id: string, title: string, how: string, use: Take['use'], ms = 4000): Take => ({ id, title, how, cues: 0, ms, use })
const FREE = 'Do anything else that you do at your desk: rest your hand, scratch your head, reach for a cup, point at the screen, gesture while you talk.'

/** Work and phone, the way both really look at this desk. */
export const HABIT_STEPS: Record<Habit, [name: string, how: string]> = {
  screen: ['Reading on the display', 'Read something on this display, then on the other one if you have two. Sit as you always do.'],
  keys: ['Looking at the keyboard', 'Look at your keyboard and your notes in front of it, as you do while typing.'],
  tablet: ['Writing on the tablet', 'Write or read on your tablet or paper where it always lies.'],
  think: ['Thinking', 'Look around, out of the window, at the ceiling. No phone.'],
  lap: ['Phone in your lap', 'Hold your phone in your lap or under the desk and scroll, as you really would.'],
  aside: ['Phone beside the laptop', 'Hold your phone up or beside the laptop and scroll.']
}
export const FACE_STEPS: Record<FaceSign, [name: string, how: string]> = {
  browsUp: ['Both brows up', 'Raise your brows, hold them for a second, let them go.'],
  browsTwice: ['Brows up twice', 'Raise your brows twice, quickly one after the other.'],
  mouthOpen: ['Mouth open', 'Open your mouth wide, hold it for a second, close it.'],
  longBlink: ['Long blink', 'Close both eyes for a second and open them again.']
}
export function lesson(id: LessonId, name = ''): Take[] {
  if (id === 'habits') return (['teach', 'test'] as const).flatMap((use) => HABITS.map((h) => hold(h, HABIT_STEPS[h][0], HABIT_STEPS[h][1], use, 10_000)))
  if (id === 'face') {
    const all = (use: 'teach' | 'test') => (Object.keys(FACE_STEPS) as FaceSign[]).map((s): Take => {
      const n = use === 'test' && s === 'browsUp' ? 10 : 5
      return { id: s, title: FACE_STEPS[s][0], how: `${FACE_STEPS[s][1]} Once per sound.`, cues: n, ms: n * 3200, use }
    })
    return [
      hold('rest', 'Your resting face', 'Read something on this display and do nothing with your face.', 'teach', 10_000), ...all('teach'), ...all('test'),
      hold('others', 'Everything else', 'Talk, laugh, yawn, look up at the ceiling and down at the keys. No sign.', 'others', 45_000)
    ]
  }
  if (id === 'signs') return (['teach', 'test'] as const).flatMap((use) => TAUGHT.map((s) => hold(s, ...SIGNS[s], use)))
  if (id === 'own') {
    const mine: Shown = ['own' as GestureId, name, 'Make your gesture, then go back to a loose hand.']
    return [cues('teach', 5, mine), hold('others', 'Everything else', `${FREE} Also click, scroll and swipe a little.`, 'others', 20_000), cues('test', 5, mine)]
  }
  return [
    ...SWIPES.map((s) => cues('teach', 5, s)),
    ...(['index', 'middle', 'pinky'] as const).map((s) => hold(s, `${SIGNS[s][0]}, moving`, 'Keep the tips together and move your hand around, sometimes quickly.', 'teach')),
    ...FIRST.map((s) => cues('test', 10, s)),
    cues('test', 5, ['middlePinch', 'Right click', 'Touch thumb and middle finger briefly.']),
    ...SWIPES.map((s) => cues('test', 5, s)),
    hold('others', 'Everything else', FREE, 'others', 45_000)
  ]
}
