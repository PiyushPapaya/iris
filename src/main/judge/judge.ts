import type { Verdict } from '../../shared/signals'
import type { WindowInfo } from '../guard/rules'
import type { ModelHost } from '../models/host'
import { toRgba } from './image'
import { parseVerdict, SYSTEM, userPrompt } from './prompt'

export interface Shot { data: Uint8Array; width: number; height: number }
export interface JudgeInput { goal: string; windows: WindowInfo[]; shots: Shot[]; confirm: boolean }

/** Swap the model by swapping this. Null means "no answer", which is never held against the user. */
export interface ScreenJudge {
  ready(): boolean
  judge(i: JudgeInput): Promise<{ verdict: Verdict; ms: number } | null>
}

export class LocalJudge implements ScreenJudge {
  constructor(private readonly host: ModelHost) {}
  ready = () => this.host.status === 'ready'
  async judge(i: JudgeInput): Promise<{ verdict: Verdict; ms: number } | null> {
    const images = i.shots.map((s) => ({ data: toRgba(s.data), width: s.width, height: s.height }))
    const r = await this.host.run('model.judge', { system: SYSTEM, prompt: userPrompt(i.goal, i.windows, i.confirm), images })
    return r.ok ? { verdict: parseVerdict(r.text), ms: r.ms } : null
  }
}
