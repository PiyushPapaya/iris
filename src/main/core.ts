import type { Settings } from '../shared/settings'
import type { Live, UiState } from '../shared/state'
import type { ScreenJudge } from './judge/judge'
import type { WindowInfo } from './guard/rules'
import type { Actuator } from './win32/actuator'
import type { DisplayMap } from './win32/coords'

/** What the feature modules share. Each module owns its own part of `state` and nothing else. */
export interface Core {
  settings: Settings
  state: UiState
  live: Live
  actuator: Actuator
  displays: DisplayMap[]
  /** Latest window list, topmost first, without Iris. */
  windows: WindowInfo[]
  /** The app in use. Stays put while an Iris window has the focus; without one, the topmost window. */
  front: WindowInfo | null
  /** The window the eyes rest on. Missing or null: nobody knows. */
  looked?: WindowInfo | null
  /** Last real mouse or keyboard event, and last key press. */
  lastPhysical: number
  lastKey: number
  now(): number
  idleMs(): number
  /** Tells every window about new state, at most once per frame. */
  changed(): void
  /** Shows a short message in the pill. */
  hint(text: string): void
}

export interface JudgeSlot { judge: ScreenJudge }

export const emptyLive = (): Live => ({
  gaze: null, look: null, zone: null, spot: null, room: { place: null, thing: null, phone: false }, pinch: 0, hand: { present: false, engageProgress: 0 }, mouth: 0, level: 0, face: null, phone: null, phoneLike: false, inHand: null, headDown: null, thumb: false, habit: null, things: [], around: [], held: null, body: { slouch: null, lean: null, reach: null },
  fps: 0, latency: 0, light: 0.5, signalConfidence: { face: 0, hands: 0, phone: 0 }
})
