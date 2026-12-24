import type { Verdict } from '../../shared/signals'
import type { Classified } from '../guard/rules'

/** Decides when the next screenshot check runs. Times are random, so they cannot be anticipated. */
export class CheckTimer {
  private due = Infinity
  private soon: number | null = null
  private front: string | null = null
  constructor(private readonly random: () => number = Math.random) {}

  start(now: number, battery: boolean): void {
    this.front = null
    this.soon = null
    this.plan(now, battery)
  }
  plan(now: number, battery: boolean): void {
    const [a, b] = battery ? [90, 150] : [40, 80]
    this.due = now + (a! + this.random() * (b! - a!)) * 1000
  }
  /** A switch to anything the rules do not already settle is looked at after three seconds. */
  onFront(c: Classified | null, now: number): void {
    const id = c ? `${c.hwnd}|${c.title}` : null
    if (id === this.front) return
    this.front = id
    this.soon = c?.cls === 'neutral' ? now + 3000 : null
  }
  confirmAt(t: number): void {
    this.soon = t
  }
  take(now: number, battery: boolean): boolean {
    if (now < this.due && (this.soon === null || now < this.soon)) return false
    this.soon = null
    this.plan(now, battery)
    return true
  }
}

export const SURE = 0.6
export const CONFIRM_MS = 5000

export type Outcome = 'onGoal' | 'offGoal' | 'confirm' | 'ask' | 'nothing'

/** Turns single verdicts into decisions: a "no" needs a second "no", two "unsure" in a row become a question. */
export class Assessor {
  private target: string | null = null
  private pendingNo = false
  private unsure = 0
  private result: { on: boolean; target: Classified; reason: string } | null = null

  static id = (c: Classified) => `${c.hwnd}|${c.title}`

  reset(): void {
    this.target = null
    this.pendingNo = false
    this.unsure = 0
    this.result = null
  }
  get confirming(): boolean {
    return this.pendingNo
  }
  /** Verdicts belong to one page. A new page starts clean. */
  onFront(c: Classified | null): void {
    const id = c ? Assessor.id(c) : null
    if (id !== this.target) {
      this.reset()
      this.target = id
    }
  }
  add(v: Verdict, c: Classified): Outcome {
    this.onFront(c)
    if (v.onGoal === 'yes' && v.confidence >= SURE) {
      this.pendingNo = false
      this.unsure = 0
      this.result = { on: true, target: c, reason: v.reason }
      return 'onGoal'
    }
    if (v.onGoal === 'no' && v.confidence >= SURE) {
      this.unsure = 0
      if (!this.pendingNo && this.result?.on !== false) {
        this.pendingNo = true
        return 'confirm'
      }
      this.pendingNo = false
      this.result = { on: false, target: c, reason: v.reason }
      return 'offGoal'
    }
    this.pendingNo = false
    this.result = null
    this.unsure++
    if (this.unsure < 2) return 'nothing'
    this.unsure = 0
    return 'ask'
  }
  /** The user's own answer outranks the model. */
  decide(on: boolean, c: Classified): void {
    this.onFront(c)
    this.pendingNo = false
    this.result = { on, target: c, reason: 'Your answer' }
  }
  onGoal(c: Classified | null): boolean {
    return c !== null && this.result?.on === true && Assessor.id(c) === this.target
  }
  offGoal(c: Classified | null): { target: Classified; reason: string } | null {
    return c !== null && this.result?.on === false && Assessor.id(c) === this.target ? { target: this.result.target, reason: this.result.reason } : null
  }
}
