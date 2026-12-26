import { GESTURE_NAMES, SIGN_NAMES } from '../shared/labels'
import type { Watch } from '../shared/recording'
import type { VisionFrame } from '../shared/signals'
import { handShape, handSize, ownHands, PINCH_RELEASE, PINCH_START, type AirEvent, type HandShape } from './hand'
import { limits, SIGN_LIMIT, signOf, type Pose, type Swipe } from './nets'

/** Says in words what the hand engine saw and how sure it was. It only watches. */
const SIGNS: Record<keyof Pose, string> = { palm: 'Open hand', two: 'Two fingers', point: 'Pointing', fist: 'Fist', index: 'Thumb and index finger', middle: 'Thumb and middle finger', pinky: 'Thumb and little finger' }
const pct = (v: number) => `${Math.round(v * 100)} %`
/** The engine acts from here on, see hand.ts. */
const SURE = { get sign() { return limits().sign }, get pinch() { return limits().pinch }, swipe: 0.85 }

const ATTEMPT_MS = 400
const KEEP = 60

export interface AirView { engaged: boolean; frozen: boolean; scrollOff: boolean; swipe: { id: Swipe; score: number } | null }

export class Observer {
  history: Watch['history'] = []
  gesture: Watch['gesture'] = { name: 'No hand', score: null, checks: [] }
  private almost: { since: number; said: boolean } | null = null
  private swipe: { id: Swipe; score: number } | null = null
  private dip = 1
  private handAt = 0
  private hadHand = false
  private phoneAt: number | null = null
  private said: Record<string, string> = {}

  log(at: number, text: string): void {
    this.history = [{ at, text }, ...this.history].slice(0, KEEP)
  }
  /** Logs a state only when it changes. */
  state(key: string, at: number, text: string): void {
    if (this.said[key] !== undefined && this.said[key] !== text) this.log(at, text)
    this.said[key] = text
  }

  events(all: AirEvent[], now: number): void {
    for (const e of all) {
      if (e.type === 'engage') this.log(now, 'Hand recognized, control on')
      else if (e.type === 'disengage') this.log(now, 'Hand control off')
      else if (e.type === 'own' && e.id in SIGN_NAMES) this.log(now, SIGN_NAMES[e.id as keyof typeof SIGN_NAMES][0])
      else if (e.type === 'gesture') this.log(now, e.id === 'scroll' ? 'Scroll started' : GESTURE_NAMES[e.id][0])
      if (e.type === 'gesture') {
        this.dip = 1
        this.swipe = null
      }
    }
  }

  frame(f: VisionFrame, now: number, air: AirView): void {
    if (f.phone) this.phone(f.phone, now)
    if (f.hands === undefined) return
    const hand = ownHands(f)[0]
    if (!hand) {
      if (this.hadHand && now - this.handAt > 500) {
        this.hadHand = false
        this.log(now, f.hands.length > 0 ? 'Hand ignored: too far from your face' : 'Hand gone')
      }
      this.almost = null
      this.gesture = { name: 'No hand', score: null, checks: [] }
      return
    }
    this.hadHand = true
    this.handAt = now
    const s = handShape(hand)
    const score = Math.max(0, ...f.hands.map((h) => h.score))
    this.shape(s, now, air, score)
    const sign = signOf(hand, handSize(hand))
    if (sign.score > SIGN_LIMIT) this.gesture = { ...this.gesture, name: SIGN_NAMES[sign.id][0] }
  }

  private shape(s: HandShape, now: number, air: AirView, score: number): void {
    const ids = Object.keys(SIGNS) as (keyof Pose)[]
    const best = ids.reduce((a, b) => (s.pose[b] > s.pose[a] ? b : a))
    const pinch = best === 'index' || best === 'middle' || best === 'pinky' ? best : null
    const need = pinch ? SURE.pinch : SURE.sign
    this.gesture = {
      name: !air.engaged && !s.raised ? 'Hand too low' : air.frozen ? 'Fist, cursor frozen' : s.pose[best] > need ? SIGNS[best] : 'No clear sign', score,
      checks: ids.map((id) => ({ id, v: s.pose[id] })).sort((a, b) => b.v - a.v).slice(0, 3).map(({ id, v }) => ({ text: `${SIGNS[id]} ${pct(v)}`, ok: v > (id === 'index' || id === 'middle' || id === 'pinky' ? SURE.pinch : SURE.sign) }))
        .concat(air.swipe ? [{ text: `${GESTURE_NAMES[air.swipe.id][0]} ${pct(air.swipe.score)}`, ok: air.swipe.score > SURE.swipe }] : [])
    }

    // Two fingers that are seen, but not clearly enough or while scrolling is off.
    const two = best === 'two' && (!s.scrollPose || air.scrollOff)
    if (!two) this.almost = null
    else {
      this.almost ??= { since: now, said: false }
      if (!this.almost.said && now - this.almost.since >= ATTEMPT_MS) {
        this.almost.said = true
        this.log(now, `Scroll not started: ${air.scrollOff ? 'scrolling is off while you work on paper or a tablet' : `two fingers only ${pct(s.pose.two)} sure`}`)
      }
    }

    // A swipe that was nearly one.
    if (air.swipe && air.swipe.score > 0.5 && air.swipe.score > (this.swipe?.score ?? 0)) this.swipe = air.swipe
    else if (this.swipe && (!air.swipe || air.swipe.score < 0.2)) {
      if (this.swipe.score < SURE.swipe) this.log(now, `${GESTURE_NAMES[this.swipe.id][0]} not clear enough: ${pct(this.swipe.score)}, needs ${pct(SURE.swipe)}`)
      this.swipe = null
    }

    const near = Math.min(s.pinch.index, s.pinch.middle)
    if (near < PINCH_RELEASE) this.dip = Math.min(this.dip, near)
    else if (near > 0.5) {
      if (this.dip > PINCH_START && this.dip < PINCH_RELEASE) this.log(now, `Pinch not reached: gap ${this.dip.toFixed(2)}, needs ${PINCH_START}`)
      this.dip = 1
    }
  }

  private phone(p: NonNullable<VisionFrame['phone']>, now: number): void {
    if (p.visible) {
      if (this.phoneAt === null) this.log(now, `Phone seen, ${Math.round(p.confidence * 100)} %`)
      this.phoneAt = now
    } else if (this.phoneAt !== null && now - this.phoneAt > 2000) {
      this.phoneAt = null
      this.log(now, 'Phone gone')
    }
  }
}
