import type { VisionFrame } from '../shared/signals'
import { KEEP_MS } from './keep'

/** Below this brightness joints get inexact, see PROGRESS.md. */
export const DARK = 0.12
/** A hand that is gone for longer was put down. */
const BACK_MS = 2500
/** It has to be there this long before its loss says anything. */
const THERE_MS = 300
const SPEED_MS = 150

export type LossReason = 'edge' | 'dark' | 'fast' | 'small' | 'unclear' | 'other'
/** One moment in which the hand was lost although it was still there. `speed` in hand sizes per second, the place in units of the picture height. */
export interface Loss { why: LossReason; ms: number; speed: number; light: number; size: number; x: number; y: number; score: number; sure: number | null }

type Hand = NonNullable<VisionFrame['hands']>[number]
interface Sight { t: number; hand: Hand; x: number; y: number; size: number }

/** Camera pictures are 16 to 9. */
const WIDTH = 16 / 9
const reason = (l: Omit<Loss, 'why' | 'ms'>): LossReason =>
  l.x < l.size * 0.7 || l.x > WIDTH - l.size * 0.7 || l.y < l.size * 0.7 || l.y > 1 - l.size * 0.7 ? 'edge'
  : l.light < DARK ? 'dark' : l.speed > 2.5 ? 'fast' : l.size < 0.07 ? 'small' : l.sure !== null && l.sure < 0.45 ? 'unclear' : 'other'

/** Notices when a hand is lost and found again, and says how it was when it was lost. */
export class LossWatch {
  private since = 0
  private seen: Sight[] = []
  private light = 0.5

  /** Returns a loss once the hand is back. A hand that stays away was taken away. */
  frame(f: VisionFrame, now: number): Loss | null {
    if (f.hands === undefined) return null
    const last = this.seen.at(-1)
    const all = f.hands.filter((h) => h.score >= 0.5 && !h.guessed).map((hand): Sight => {
      const [w, k] = [hand.points[0]!, hand.points[9]!]
      return { t: now, hand, x: k[0], y: k[1], size: Math.max(Math.hypot(w[0] - k[0], w[1] - k[1]), 1e-3) }
    })
    const hand = all.sort((a, b) => (last ? Math.hypot(a.x - last.x, a.y - last.y) - Math.hypot(b.x - last.x, b.y - last.y) : b.size - a.size))[0]
    if (!hand) return null
    const gap = last ? now - last.t : Infinity
    let loss: Loss | null = null
    if (last && gap > KEEP_MS) {
      if (gap <= BACK_MS && last.t - this.since >= THERE_MS) {
        const from = this.seen.find((s) => last.t - s.t <= SPEED_MS && s !== last)
        const speed = from ? (Math.hypot(last.x - from.x, last.y - from.y) / last.size / Math.max(last.t - from.t, 1)) * 1000 : 0
        const how = { speed, light: this.light, size: last.size, x: last.x, y: last.y, score: last.hand.score, sure: last.hand.sure ?? null }
        loss = { why: reason(how), ms: gap, ...how }
      }
      this.since = now
      this.seen = []
    } else if (!last) this.since = now
    this.seen = [...this.seen.filter((s) => now - s.t < 400), hand]
    this.light = f.light
    return loss
  }
}
