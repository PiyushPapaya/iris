import { GESTURE_NAMES } from '../shared/labels'
import type { Watch } from '../shared/recording'
import type { VisionFrame } from '../shared/signals'
import { handShape, ownHands, PINCH_RELEASE, PINCH_START, type AirEvent, type HandShape } from './hand'

/** Says in words what the hand engine saw and which condition stopped a gesture. It only watches. */
const PALM: Record<keyof HandShape['palm'], [ok: string, bad: string]> = {
  fingers: ['Four fingers stretched', 'not all four fingers stretched'], thumb: ['Thumb stretched out', 'thumb not visible or too close'], upright: ['Hand upright', 'hand tilted or fingers bent forward'],
  facing: ['Palm facing the camera', 'palm turned to the side'], apart: ['Thumb away from the index finger', 'thumb too close to the index finger']
}
const SCROLL: Record<keyof HandShape['scroll'], [ok: string, bad: string]> = {
  fingers: ['Index and middle finger up', 'index and middle finger not both up'], ring: ['Ring finger down', 'ring finger not down'], pinky: ['Little finger down', 'little finger not down'],
  together: ['Both fingers together', 'fingers too far apart'], thumb: ['Thumb away from the index finger', 'thumb too close to the index finger']
}
const failed = <K extends string>(c: Record<K, boolean>, names: Record<K, [string, string]>) => (Object.keys(names) as K[]).filter((k) => !c[k]).map((k) => names[k][1]).join(', ')
const list = <K extends string>(c: Record<K, boolean>, names: Record<K, [string, string]>) => (Object.keys(names) as K[]).map((k) => ({ text: names[k][0], ok: c[k] }))

const ATTEMPT_MS = 400
const KEEP = 60

export interface AirView { engaged: boolean; frozen: boolean; scrollOff: boolean }

export class Observer {
  history: Watch['history'] = []
  gesture: Watch['gesture'] = { name: 'No hand', score: null, checks: [] }
  private palmSince: number | null = null
  private almost: { kind: 'palm' | 'scroll'; since: number; said: boolean } | null = null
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
      if (e.type === 'engage') this.log(now, 'Palm recognized, hand control on')
      else if (e.type === 'disengage') this.log(now, 'Hand control off')
      else if (e.type === 'gesture') this.log(now, e.id === 'scroll' ? 'Scroll started' : GESTURE_NAMES[e.id][0])
      if (e.type === 'gesture') this.dip = 1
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
      this.palmSince = null
      this.almost = null
      this.gesture = { name: 'No hand', score: null, checks: [] }
      return
    }
    this.hadHand = true
    this.handAt = now
    const s = handShape(hand)
    const score = Math.max(0, ...f.hands.map((h) => h.score))
    if (air.engaged) this.engaged(s, now, air, score)
    else this.waiting(s, now, score)
  }

  private waiting(s: HandShape, now: number, score: number): void {
    this.gesture = { name: s.palmOpen ? 'Open palm' : 'Waiting for an open palm', score, checks: list(s.palm, PALM) }
    if (s.palmOpen) {
      this.palmSince ??= now
      this.almost = null
      return
    }
    if (this.palmSince !== null) {
      this.log(now, `Palm lost after ${Math.round(now - this.palmSince)} ms: ${failed(s.palm, PALM)}`)
      this.palmSince = null
      this.almost = { kind: 'palm', since: now, said: true }
    }
    this.miss('palm', s.palm.fingers, now, () => `Palm not accepted: ${failed(s.palm, PALM)}`)
  }

  private engaged(s: HandShape, now: number, air: AirView, score: number): void {
    this.palmSince = null
    const two = s.scroll.fingers && (s.scroll.ring || s.scroll.pinky)
    const names = { index: 'Pinch', middle: 'Middle pinch', ring: 'Ring pinch' } as const
    const pinch = (Object.keys(names) as (keyof typeof names)[]).reduce((a, b) => (s.pinch[b] < s.pinch[a] - 0.06 ? b : a))
    const closed = s.pinch[pinch] <= PINCH_START && !s.fist
    const open = s.palm.fingers
    this.gesture = {
      name: air.frozen ? 'Fist, cursor frozen' : closed ? names[pinch] : s.scrollPose ? 'Two fingers' : open ? 'Open hand' : s.extended.index ? 'Pointing' : 'Hand',
      score, checks: two || s.scrollPose ? list(s.scroll, SCROLL) : []
    }
    // The ring pinch is looked at before the scroll pose, so it wins when the thumb rests on the ring finger.
    const taken = closed && pinch !== 'index'
    this.miss('scroll', two && (!s.scrollPose || taken || air.scrollOff), now, () =>
      `Scroll not started: ${air.scrollOff ? 'scrolling is off while you work on paper or a tablet' : taken ? `thumb touches the ${pinch} finger, which counts as ${names[pinch].toLowerCase()}` : failed(s.scroll, SCROLL)}`)

    const near = Math.min(s.pinch.index, s.pinch.middle)
    if (near < PINCH_RELEASE) this.dip = Math.min(this.dip, near)
    else if (near > 0.5) {
      if (this.dip > PINCH_START && this.dip < PINCH_RELEASE) this.log(now, `Pinch not reached: gap ${this.dip.toFixed(2)}, needs ${PINCH_START}`)
      this.dip = 1
    }
  }

  private miss(kind: 'palm' | 'scroll', on: boolean, now: number, text: () => string): void {
    if (!on) {
      if (this.almost?.kind === kind) this.almost = null
      return
    }
    if (this.almost?.kind !== kind) this.almost = { kind, since: now, said: false }
    if (this.almost.said || now - this.almost.since < ATTEMPT_MS) return
    this.almost.said = true
    this.log(now, text())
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
