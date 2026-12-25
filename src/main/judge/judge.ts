import type { Verdict } from '../../shared/signals'
import type { WindowInfo } from '../guard/rules'
import type { ModelHost } from '../models/host'
import { stack, toRgba } from './image'
import { parseVerdict, SYSTEM, userPrompt } from './prompt'

export interface Shot { data: Uint8Array; width: number; height: number }
export interface JudgeInput { goal: string; windows: WindowInfo[]; shots: Shot[]; confirm: boolean }

/** Swap the model by swapping this. Null means "no answer", which is never held against the user. */
export interface ScreenJudge {
  ready(): boolean
  judge(i: JudgeInput): Promise<{ verdict: Verdict; ms: number } | null>
  /** A short answer to a question about text. */
  say(system: string, prompt: string): Promise<string | null>
}

export class LocalJudge implements ScreenJudge {
  constructor(private readonly host: ModelHost) {}
  ready = () => this.host.status === 'ready'
  async judge(i: JudgeInput): Promise<{ verdict: Verdict; ms: number } | null> {
    const all = stack(i.shots)
    const r = await this.host.run('model.judge', { system: SYSTEM, prompt: userPrompt(i.goal, i.windows, i.confirm, i.shots.length), image: { ...all, data: toRgba(all.data) } })
    if (!r.ok) console.error('screen model failed:', r.text)
    return r.ok ? { verdict: parseVerdict(r.text), ms: r.ms } : null
  }
  async say(system: string, prompt: string): Promise<string | null> {
    const r = await this.host.run('model.judge', { system, prompt })
    return r.ok ? r.text : null
  }
}
