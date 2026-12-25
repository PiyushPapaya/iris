import type { UiState } from './state'

export type PillKind = 'nudge' | 'lips' | 'hand' | 'session' | 'gaze' | 'idle'

/** Which state the pill shows when several could: Nudge, Lips, Hand, Session, Gaze, Idle. */
export function pillKind(s: UiState): PillKind {
  const g = s.session
  // A cover says everything itself; the pill then stays the way out.
  if (g && ((g.step !== 'none' && g.step !== 'block') || g.notice || g.question)) return 'nudge'
  if (s.hint || (s.reminder && !g)) return 'nudge'
  if (s.lips.phase !== 'idle') return 'lips'
  if (!s.paused && s.air.engaged) return 'hand'
  if (g) return 'session'
  if (!s.paused && s.settings.features.gaze && s.gaze.calibrated && s.camera === 'on') return 'gaze'
  return 'idle'
}
