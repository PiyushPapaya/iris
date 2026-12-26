import type { FaceSign, GestureAction, GestureId, GuardMode, HandSign, Place } from './settings'
import type { SeenThing, ThingKind } from './signals'

export const MODES: [GuardMode, string, string][] = [
  ['nudge', 'Nudge', 'Only a reminder in the pill.'],
  ['escalate', 'Escalate', 'Reminder, then dimming, then a cover.'],
  ['adaptive', 'Adaptive', 'Like Escalate. Turns Hardcore after two strikes.'],
  ['hardcore', 'Hardcore', 'Covers distractions at once.'],
  ['custom', 'Custom', 'Your own steps and delays.']
]
export const modeName = (m: GuardMode) => MODES.find(([id]) => id === m)![1]
export const PLACES: [Place, string][] = [['laptop', 'Laptop'], ['tablet', 'Tablet'], ['paper', 'Paper']]
export const GESTURE_NAMES: Record<GestureId, [name: string, how: string]> = {
  pinch: ['Pinch', 'Touch thumb and index finger. Hold to drag, twice for a double click.'],
  middlePinch: ['Middle pinch', 'Touch thumb and middle finger.'],
  scroll: ['Two fingers', 'Hold index and middle finger together and move them up or down.'],
  swipeLeft: ['Swipe left', 'Move your open hand quickly to the left.'],
  swipeRight: ['Swipe right', 'Move your open hand quickly to the right.'],
  swipeUp: ['Swipe up', 'Move your open hand quickly up.'],
  swipeDown: ['Swipe down', 'Move your open hand quickly down.'],
  fist: ['Fist', 'Close your open hand and hold it, move it to an action, then open it.'],
  pinkyPinch: ['Little finger pinch', 'Hold thumb and little finger together, then point at an action.'],
  twoHandZoom: ['Two hands', 'Pinch with both hands and pull them apart.']
}
export const SIGN_NAMES: Record<HandSign, [name: string, how: string]> = {
  thumbUp: ['Thumb up', 'Hold it for half a second.'],
  thumbDown: ['Thumb down', 'Hold it for half a second.'],
  victory: ['Victory', 'Index and middle finger up and spread. Scrolling then needs both fingers close together.']
}
export const FACE_NAMES: Record<FaceSign, [name: string, how: string]> = {
  browsUp: ['Both brows up', 'Hold them for half a second.'],
  browsTwice: ['Brows up twice', 'Two short raises, one after the other.'],
  mouthOpen: ['Mouth open', 'Open it at once and hold it for a second. A yawn does not count.'],
  longBlink: ['Long blink', 'Both eyes closed for a second. It counts when you open them.']
}
export const THING_NAMES: Record<ThingKind, string> = { tablet: 'Tablet', paper: 'Paper', calculator: 'Calculator', drink: 'Bottle or cup', food: 'Food', book: 'Book', remote: 'Remote control', laptop: 'Laptop' }
export const SEEN_NAMES: Record<SeenThing, string> = {
  couch: 'Sofa', tv: 'TV or monitor', chair: 'Chair', bed: 'Bed', desk: 'Desk or table', lamp: 'Lamp', plant: 'Plant', cabinet: 'Cabinet or shelf', clock: 'Clock', whiteboard: 'Whiteboard', picture: 'Picture', speaker: 'Speaker',
  headphones: 'Headphones', glasses: 'Glasses', watch: 'Watch', pen: 'Pen', backpack: 'Backpack', camera: 'Camera'
}
export const ACTION_NAMES: Record<GestureAction, string> = {
  click: 'Click', rightClick: 'Right click', middleClick: 'Middle click', scroll: 'Scroll', previousApp: 'Previous app', nextApp: 'Next app',
  back: 'Back', forward: 'Forward', pageUp: 'Page up', pageDown: 'Page down', taskView: 'Task view', showDesktop: 'Show desktop', freeze: 'Freeze cursor', wheel: 'Quick wheel', zoom: 'Zoom', none: 'Nothing'
}
export const sureWord = (v: number) => (v >= 0.8 ? 'Sure' : v >= 0.55 ? 'Likely' : 'Not clear')
