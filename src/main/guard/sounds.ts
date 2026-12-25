import type { SessionView, SoundName } from '../../shared/state'

const AGAIN_MS = 20_000
const LOUD: Record<string, SoundName> = { nudge: 'nudge', dim: 'dim', block: 'block' }

/** Decides when Guard makes a sound: once per step, again and again with the phone in the hand, and never when it is not sure. */
export class SoundPlan {
  private step = 'none'
  private at = 0

  next(v: SessionView | null, now: number): SoundName | null {
    const step = v?.phase === 'running' && v.activity.sure >= 0.7 ? v.step : 'none'
    const before = this.step
    this.step = step
    if (!v || step === 'none') return null
    const again = v.reason?.phone === true && now - this.at >= AGAIN_MS
    if (step === before && !again) return null
    this.at = now
    return LOUD[step] ?? null
  }
}
