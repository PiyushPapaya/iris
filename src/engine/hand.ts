import type { GestureAction, GestureId, HandSign } from '../shared/settings'
import type { HandPoints, Point, VisionFrame } from '../shared/signals'
import { MotionDetector } from './motion'
import { limits, poseOf, SIGN_LIMIT, signOf, SwipeDetector, SWIPES, type Pose, type Swipe } from './nets'
import { OneEuro } from './oneEuro'
import { Pace } from './pace'

/** All distances are divided by hand size, so gestures work at any distance from the camera. */
export const PINCH_START = 0.3
export const PINCH_RELEASE = 0.42
const PINCH_APPROACH = 0.5
/** A pinch is a movement: thumb and finger were apart this recently. A resting thumb never clicks. */
const CLOSING_MS = 900
const LOST_RELEASE_MS = 200
const DISENGAGE_MS = 2000
/** A clear hand sign counts after this long, without any greeting gesture. */
const READY_MS = 90
/** So clear that one picture is enough. */
const PLAIN = 0.85
/** Otherwise the same finger has to be closed in two pictures this close together. */
const AGAIN_MS = 120
/** Hand sizes per second. */
const CALM = 2.5
/** A fist opens the wheel after this long, and only when an open hand closed. Short flickers do not let go of it. */
const FIST_MS = 180
const FIST_KEEP = 0.4
const FIST_GAP_MS = 150
/** A thumb or a victory sign has to be held this long, and be gone this long before it counts again. */
const SIGN_MS = 400
const SIGN_REST_MS = 500
/** The other hand takes over only after the first one was gone this long. */
const SWAP_MS = 500

export type Button = 'left' | 'right' | 'middle'
export type AirEvent =
  | { type: 'engage' }
  | { type: 'disengage' }
  | { type: 'move'; dx: number; dy: number }
  | { type: 'down'; button: Button }
  | { type: 'up'; button: Button }
  | { type: 'scroll'; dy: number }
  | { type: 'zoom'; steps: number }
  | { type: 'swipe'; action: GestureAction }
  | { type: 'wheelOpen' }
  | { type: 'wheelMove'; index: number | null }
  | { type: 'wheelRun'; index: number | null }
  | { type: 'gesture'; id: GestureId }
  /** A gesture that the user recorded, or a sign that was connected to an action. */
  | { type: 'own'; id: string }

export interface AirConfig {
  sensitivity: number
  scrollSpeed: number
  engageMs: number
  /** Wait for an open palm before anything reacts. */
  palmFirst: boolean
  mapping: Record<GestureId, GestureAction>
  /** Only signs with an action are looked for. */
  signs?: Record<HandSign, unknown>
}

type Finger = 'index' | 'middle' | 'pinky'
type Holder = Finger | 'fist'
const FINGERS: Finger[] = ['index', 'middle', 'pinky']

export interface HandShape {
  size: number
  anchor: Point
  /** Distance from the thumb to each fingertip, in hand sizes. */
  pinch: Record<Finger, number>
  extended: { index: boolean; middle: boolean; ring: boolean; pinky: boolean }
  /** The hand is held up, fingers above the wrist. */
  raised: boolean
  pose: Pose
  palmOpen: boolean
  fist: boolean
  scrollPose: boolean
}

type P3 = [number, number, number]
const dist = (a: P3, b: P3) => Math.hypot(a[0] - b[0], a[1] - b[1])
export const handSize = (p: HandPoints) => Math.max(dist(p[0]!, p[9]!), dist(p[5]!, p[17]!) * 1.25, 1e-4)

export function handShape(p: HandPoints): HandShape {
  const at = (i: number) => p[i] as P3
  const size = handSize(p)
  const ext = (tip: number, pip: number) => dist(at(tip), at(0)) > dist(at(pip), at(0)) * 1.12
  const pinch = { index: dist(at(4), at(8)) / size, middle: dist(at(4), at(12)) / size, pinky: dist(at(4), at(20)) / size }
  const { pose, trust } = poseOf(p, size)
  // A covered fingertip is often placed wrong. The user's own examples then know better than the distance.
  if (trust > 0.5) for (const f of FINGERS) {
    if (pose[f] > limits().pinch) pinch[f] = Math.min(pinch[f], PINCH_START - 0.05)
    else if (pose[f] < 0.1) pinch[f] = Math.max(pinch[f], PINCH_APPROACH + 0.05)
  }
  return {
    size,
    anchor: { x: (at(5)[0] + at(9)[0]) / 2, y: (at(5)[1] + at(9)[1]) / 2 },
    pinch,
    extended: { index: ext(8, 6), middle: ext(12, 10), ring: ext(16, 14), pinky: ext(20, 18) },
    raised: at(0)[1] - at(9)[1] > size * 0.4,
    pose,
    palmOpen: pose.palm > limits().sign,
    fist: pose.fist > limits().sign,
    scrollPose: pose.two > limits().sign && pinch.index > PINCH_APPROACH
  }
}

export const pinchStrength = (ratio: number) => Math.min(1, Math.max(0, (0.7 - ratio) / (0.7 - PINCH_START)))

/** Keeps only hands that belong to the calibrated person: near their face, relative to its size. */
export function ownHands(frame: VisionFrame): HandPoints[] {
  const hands = (frame.hands ?? []).filter((h) => h.score >= 0.5 && !h.guessed && h.own !== false)
  const f = frame.face ?? frame.user
  return hands.filter(({ own, points: h }) => {
    if (!f) return true
    // At the user's own arm a hand may be further out, but never anywhere.
    const far = own ? 1.5 : 1
    const x = (h[5]![0] + h[9]![0]) / 2
    const y = (h[5]![1] + h[9]![1]) / 2
    return Math.abs(x - f.x) < f.size * 3.2 * far && y > f.y - f.size * 2 * far
  }).map((h) => h.points)
}

const GESTURE_OF: Record<Finger, GestureId> = { index: 'pinch', middle: 'middlePinch', pinky: 'pinkyPinch' }
const BUTTONS: Partial<Record<GestureAction, Button>> = { click: 'left', rightClick: 'right', middleClick: 'middle' }

export interface AirState {
  engaged: boolean
  engageProgress: number
  pinch: number
  frozen: boolean
  present: boolean
}

export class AirEngine {
  state: AirState = { engaged: false, engageProgress: 0, pinch: 0, frozen: false, present: false }
  /** Set while the user writes on paper or a tablet. */
  suppressScroll = false

  private fx = new OneEuro(1.4, 0.9)
  private fy = new OneEuro(1.4, 0.9)
  private last: { p: Point; raw: Point; t: number; size: number } | null = null
  private palmSince: number | null = null
  private seenAt = 0
  private active: { finger: Holder; action: GestureAction; at: number; from: Point; moved: boolean } | null = null
  private held: Button | null = null
  private zoom: { last: number } | null = null
  private scrollVel = 0
  private scrolling = false
  readonly swipes = new SwipeDetector()
  private motions = new MotionDetector()
  private speed = 0
  /** The finger that was closed in the last picture. */
  private shut: { finger: Finger; t: number; again: boolean } | null = null
  private shownAt = 0
  private apart: Record<Finger, number> = { index: -1e9, middle: -1e9, pinky: -1e9 }
  private wheelIndex: number | null = null
  private fist: { since: number; seen: number; from: Point } | null = null
  /** The last time this hand was clearly no fist. */
  private openAt = -1e9
  private tickAt = 0
  /** The sign that is held right now. */
  private sign: { id: HandSign; since: number; seen: number; done: boolean } | null = null
  /** The last picture moved the cursor, so a short gap may go on with it. */
  private steering = false
  /** The side of the hand that steers. */
  private side: 'left' | 'right' | null = null

  constructor(private cfg: AirConfig) {}

  configure(cfg: AirConfig): void {
    this.cfg = cfg
  }

  get buttonHeld(): Button | null {
    return this.held
  }

  /** Lets go of everything. Must be called on pause, tracking loss, feature off and quit. */
  reset(): AirEvent[] {
    const out: AirEvent[] = []
    this.letGo(out)
    if (this.state.engaged) out.push({ type: 'disengage' })
    this.state = { engaged: false, engageProgress: 0, pinch: 0, frozen: false, present: false }
    this.palmSince = null
    this.scrollVel = 0
    this.scrolling = false
    this.clearMotion()
    return out
  }

  private readonly pace = new Pace()

  /** Real input took over: let go, but stay engaged. */
  suspend(): AirEvent[] {
    const out: AirEvent[] = []
    this.letGo(out)
    this.scrollVel = 0
    this.scrolling = false
    this.clearMotion()
    return out
  }

  private clearMotion(): void {
    this.last = null
    this.fist = null
    this.sign = null
    this.steering = false
    this.openAt = -1e9
    this.swipes.reset()
    this.motions.reset()
    this.apart = { index: -1e9, middle: -1e9, pinky: -1e9 }
    this.fx.reset()
    this.fy.reset()
  }

  private letGo(out: AirEvent[]): void {
    if (this.held) out.push({ type: 'up', button: this.held })
    if (this.active?.action === 'wheel') out.push({ type: 'wheelRun', index: null })
    this.held = null
    this.active = null
    this.zoom = null
    this.wheelIndex = null
  }

  /** Runs between frames: scroll momentum, and safety when frames stop arriving. */
  tick(now: number): AirEvent[] {
    const out: AirEvent[] = []
    const dt = Math.min(now - (this.tickAt || now), 50)
    this.tickAt = now
    if (this.state.engaged || this.held) {
      const gone = now - this.seenAt
      const lost = gone > this.pace.limit(LOST_RELEASE_MS)
      if (lost && (this.held || this.active)) this.letGo(out)
      if (lost) this.state = { ...this.state, present: false, pinch: 0 }
      if (gone > DISENGAGE_MS) return [...out, ...this.reset()]
    }
    if (!this.scrolling && Math.abs(this.scrollVel) > 30) {
      out.push({ type: 'scroll', dy: (this.scrollVel * dt) / 1000 })
      this.scrollVel *= Math.exp(-dt / 325)
    }
    return out
  }

  frame(frame: VisionFrame, now: number): AirEvent[] {
    if (frame.hands === undefined) return []
    this.pace.see(now)
    const out: AirEvent[] = []
    const hands = ownHands(frame)
    const main = this.pick(hands, (p) => frame.hands!.find((h) => h.points === p)?.side ?? null, now)
    if (!main) {
      // A fast hand blurs, so the end of a swipe is often not seen at all.
      const swipe = this.swipes.add(null, handSize, now)
      this.palmSince = null
      this.state = { ...this.state, engageProgress: 0 }
      this.glide(frame, now, out)
      if (swipe && !this.active && (this.state.engaged || !this.cfg.palmFirst)) this.swiped(swipe, out)
      return [...out, ...this.tick(now)]
    }
    this.steering = false
    if (!this.last || now - this.last.t > 250) this.shownAt = now
    const shape = handShape(main)
    for (const f of FINGERS) if (shape.pinch[f] > PINCH_APPROACH) this.apart[f] = now
    const motion = this.motions.add(main, shape.size, now)
    const taught = SWIPES.find((s) => s === motion)
    const swipe = this.swipes.add(main, handSize, now) ?? (taught ? this.swipes.take(taught, now) : null)
    const sign = this.watchSign(main, shape.size, now)

    if (!this.state.engaged) {
      this.track(shape, now)
      if (this.cfg.palmFirst) this.tryEngage(shape.palmOpen, this.cfg.engageMs, now, out)
      else this.tryEngage(shape.raised && Math.max(shape.pose.palm, shape.pose.two, shape.pose.point) > limits().sign, READY_MS, now, out, sign?.done === true || swipe !== null || motion !== null || (shape.raised && this.closing(shape, now) !== null))
      if (!this.state.engaged || this.cfg.palmFirst) return out
    }

    this.seenAt = now
    this.watchFist(shape, now)
    const other = hands.find((h) => h !== main)
    const { dx, dy, speed } = this.track(shape, now)
    const gap = Math.min(...FINGERS.filter((f) => shape.pose.point < limits().sign && now - this.apart[f] < CLOSING_MS).map((f) => shape.pinch[f]), this.active && this.active.finger !== 'fist' ? shape.pinch[this.active.finger] : 1)
    this.state = { ...this.state, present: true, frozen: false, pinch: pinchStrength(gap) }

    if (this.cfg.mapping.twoHandZoom === 'zoom' && other && this.twoHandZoom(shape, handShape(other), out)) return out
    if (this.zoom) {
      // Both hands must let go before a pinch can click again.
      if (shape.pinch.index < PINCH_RELEASE) return out
      this.zoom = null
    }

    // The user's own gesture may begin like a fist or a pinch. It then wins over the wheel that this opened.
    if (motion && !taught && !this.suppressScroll) {
      this.letGo(out)
      this.scrolling = false
      this.scrollVel = 0
      out.push({ type: 'own', id: motion })
      return out
    }
    if (sign && !this.active) {
      // Two fingers also scroll and a thumb closes the rest of the hand, so nothing else may start meanwhile.
      this.fist = null
      this.scrolling = false
      this.scrollVel = 0
      if (sign.now && !this.suppressScroll) out.push({ type: 'own', id: sign.id })
      return out
    }
    if (this.active) {
      this.continuePinch(shape, dx, dy, speed, now, out)
      return out
    }
    if (this.startPinch(shape, now, out)) return out
    if (swipe) {
      this.swiped(swipe, out)
      return out
    }

    if (this.fist && this.cfg.mapping.fist === 'wheel') {
      // The hand holds still from the first moment, so the wheel opens where the cursor was.
      this.scrolling = false
      this.scrollVel = 0
      if (now - this.fist.since >= FIST_MS && this.fist.seen === now) this.openWheel('fist', this.fist.from, now, out)
      return out
    }
    if (shape.fist && this.cfg.mapping.fist === 'freeze') {
      this.state = { ...this.state, frozen: true }
      this.scrolling = false
      this.scrollVel = 0
      return out
    }
    if (shape.scrollPose && this.cfg.mapping.scroll === 'scroll' && !this.suppressScroll) {
      const px = dy * 900 * this.cfg.scrollSpeed
      if (this.scrolling) {
        out.push({ type: 'scroll', dy: px })
        this.scrollVel = this.scrollVel * 0.6 + (speed.dt > 0 ? (px / speed.dt) * 1000 : 0) * 0.4
      } else {
        this.scrolling = true
        this.scrollVel = 0
        out.push({ type: 'gesture', id: 'scroll' })
      }
      return out
    }
    this.scrolling = false

    const e = shape.extended
    // A closing pinch holds the cursor still, so clicks do not slip.
    if (e.index && !(e.middle && e.ring) && gap > PINCH_APPROACH * 0.9) {
      this.steering = true
      this.move(dx, dy, speed.v, out)
    }
    return out
  }

  /** A hand that was not seen for a moment: the cursor goes on, everything else waits. */
  private glide(frame: VisionFrame, now: number, out: AirEvent[]): void {
    const guess = frame.hands?.find((h) => h.guessed)
    if (!guess || !this.steering || !this.state.engaged || this.active || this.zoom) return
    const { dx, dy, speed } = this.track(handShape(guess.points), now)
    this.move(dx, dy, speed.v, out)
  }

  /** `now` in the one picture in which the sign has been held long enough. */
  private watchSign(p: HandPoints, size: number, now: number): { id: HandSign; done: boolean; now: boolean } | null {
    const { signs } = this.cfg
    if (!signs || Object.values(signs).every((x) => x === null)) return null
    const s = signOf(p, size)
    const seen = signs[s.id] !== null && s.score > SIGN_LIMIT
    const l = this.sign
    if (!seen || (l && l.id !== s.id)) {
      if (l && now - l.seen > this.pace.limit(l.done ? SIGN_REST_MS : AGAIN_MS)) this.sign = null
      if (!seen || this.sign) return null
    }
    this.sign ??= { id: s.id, since: now, seen: now, done: false }
    const held = this.sign
    held.seen = now
    // A hand on its way to somewhere else passes many signs.
    if (this.speed > CALM && !held.done) held.since = now
    const fires = !held.done && now - held.since >= SIGN_MS
    held.done ||= fires
    return { id: s.id, done: held.done, now: fires }
  }

  private swiped(id: Swipe, out: AirEvent[]): void {
    if (this.suppressScroll) return
    this.scrolling = false
    this.scrollVel = 0
    out.push({ type: 'gesture', id })
    const action = this.cfg.mapping[id]
    if (action !== 'none') out.push({ type: 'swipe', action })
  }

  private watchFist(s: HandShape, now: number): void {
    const p = s.pose.fist
    if (p < FIST_KEEP) this.openAt = this.fist && now - this.fist.seen <= this.pace.limit(FIST_GAP_MS) ? this.openAt : now
    if (this.fist) {
      if (p >= FIST_KEEP) this.fist.seen = now
      else if (now - this.fist.seen > this.pace.limit(FIST_GAP_MS)) this.fist = null
    } else if (s.fist && now - this.openAt < CLOSING_MS && this.speed < CALM) this.fist = { since: now, seen: now, from: s.anchor }
  }

  private openWheel(finger: Holder, from: Point, now: number, out: AirEvent[]): void {
    this.active = { finger, action: 'wheel', at: now, from, moved: false }
    this.wheelIndex = null
    if (finger === 'fist') out.push({ type: 'gesture', id: 'fist' })
    out.push({ type: 'wheelOpen' })
  }

  /** The finger that just closed on the thumb. */
  private closing(s: HandShape, now: number): Finger | null {
    // Thumb and finger also meet while a hand is lifted or lowered. A click is made with a calm hand.
    if (now - this.shownAt < 200 || this.speed > CALM) return null
    const f = FINGERS.filter((x) => s.pose[x] > limits().pinch && s.pinch[x] < PINCH_START && now - this.apart[x] < CLOSING_MS)
    if (f.length === 0) return null
    // A covered finger is often placed wrong, so the shape decides between two that are both close.
    const best = f.reduce((a, b) => (s.pose[b] > s.pose[a] ? b : a))
    const before = this.shut
    if (before?.t !== now) this.shut = { finger: best, t: now, again: before?.finger === best && now - before.t <= this.pace.limit(AGAIN_MS) }
    return s.pose[best] > PLAIN || this.shut!.again ? best : null
  }

  /** Which hand steers. `sideOf` says which arm a hand belongs to, if the body was seen. */
  private pick(all: HandPoints[], sideOf: (p: HandPoints) => 'left' | 'right' | null, now: number): HandPoints | null {
    // When the hands cross, the other one comes closer to the last place than the one that steers.
    let hands = all
    if (this.state.engaged && this.side) {
      hands = all.filter((h) => (sideOf(h) ?? this.side) === this.side)
      if (hands.length === 0 && all.length > 0) {
        if (this.active || now - this.seenAt < SWAP_MS) return null
        this.clearMotion()
        hands = all
      }
    }
    const main = this.nearest(hands)
    if (main) this.side = sideOf(main) ?? (this.state.engaged ? this.side : null)
    return main
  }

  private nearest(hands: HandPoints[]): HandPoints | null {
    if (hands.length < 2) return hands[0] ?? null
    const l = this.last?.raw
    const d = (h: HandPoints) => (l ? Math.hypot((h[5]![0] + h[9]![0]) / 2 - l.x, (h[5]![1] + h[9]![1]) / 2 - l.y) : 0)
    const near = hands.reduce((a, b) => (d(b) < d(a) ? b : a))
    if (this.state.engaged) return near
    // Until control is on, the raised hand that makes a sign counts, not the one that rests on the desk.
    const signs = (h: HandPoints) => {
      const s = handShape(h)
      return s.raised && Math.max(s.pose.palm, s.pose.two, s.pose.point) > limits().sign
    }
    const clear = signs(near) ? near : (hands.find(signs) ?? near)
    if (clear !== near) this.clearMotion()
    return clear
  }

  /** Movement since the last frame, in hand sizes. */
  private track(s: HandShape, now: number): { dx: number; dy: number; speed: { v: number; dt: number } } {
    const p = { x: this.fx.filter(s.anchor.x, now), y: this.fy.filter(s.anchor.y, now) }
    const l = this.last
    this.last = { p, raw: s.anchor, t: now, size: s.size }
    if (!l || now - l.t > 250) return { dx: 0, dy: 0, speed: { v: 0, dt: 0 } }
    const dt = Math.max(now - l.t, 1)
    const dx = (p.x - l.p.x) / s.size
    const dy = (p.y - l.p.y) / s.size
    const v = (Math.hypot(dx, dy) / dt) * 1000
    this.speed = v
    return { dx, dy, speed: { v, dt } }
  }

  private tryEngage(sign: boolean, wait: number, now: number, out: AirEvent[], instantly = false): void {
    if (!sign && !instantly) {
      this.palmSince = null
      this.state = { ...this.state, engageProgress: 0 }
      return
    }
    this.palmSince ??= now
    const progress = instantly ? 1 : Math.min(1, (now - this.palmSince) / wait)
    this.state = { ...this.state, engageProgress: progress }
    if (progress < 1) return
    this.palmSince = null
    this.seenAt = now
    this.state = { engaged: true, engageProgress: 0, pinch: 0, frozen: false, present: true }
    out.push({ type: 'engage' })
  }

  private move(dx: number, dy: number, v: number, out: AirEvent[]): void {
    if (dx === 0 && dy === 0) return
    const gain = 420 * this.cfg.sensitivity * Math.min(2.6, 0.3 + v * 0.45)
    out.push({ type: 'move', dx: dx * gain, dy: dy * gain })
  }

  private startPinch(s: HandShape, now: number, out: AirEvent[]): boolean {
    const finger = this.closing(s, now)
    if (!finger) return false
    const id = GESTURE_OF[finger]
    const action = this.cfg.mapping[id]
    this.fist = null
    this.active = { finger, action, at: now, from: s.anchor, moved: false }
    this.scrollVel = 0
    this.scrolling = false
    out.push({ type: 'gesture', id })
    const button = BUTTONS[action]
    if (button) {
      this.held = button
      out.push({ type: 'down', button })
    } else if (action === 'wheel') {
      this.openWheel(finger, s.anchor, now, out)
    } else if (action === 'back' || action === 'forward') out.push({ type: 'swipe', action })
    return true
  }

  private continuePinch(s: HandShape, dx: number, dy: number, speed: { v: number }, now: number, out: AirEvent[]): void {
    const a = this.active!
    const off = { x: (s.anchor.x - a.from.x) / s.size, y: (s.anchor.y - a.from.y) / s.size }
    if (a.finger === 'fist' ? !this.fist : s.pinch[a.finger] > PINCH_RELEASE) {
      if (this.held) out.push({ type: 'up', button: this.held })
      if (a.action === 'wheel') out.push({ type: 'wheelRun', index: this.wheelIndex })
      this.held = null
      this.active = null
      this.wheelIndex = null
      // Ready for the second half of a double click.
      if (a.finger !== 'fist') this.apart[a.finger] = now
      return
    }
    if (a.action === 'wheel') {
      const i = wheelIndex(off)
      if (i !== this.wheelIndex) {
        this.wheelIndex = i
        out.push({ type: 'wheelMove', index: i })
      }
      return
    }
    if (!a.moved && (now - a.at < 120 || Math.hypot(off.x, off.y) < 0.12)) return
    a.moved = true
    if (this.held) this.move(dx, dy, speed.v, out)
  }

  private twoHandZoom(a: HandShape, b: HandShape, out: AirEvent[]): boolean {
    const closed = (h: HandShape) => (this.zoom ? h.pinch.index < PINCH_RELEASE : h.pinch.index < PINCH_START && h.pose.index > limits().pinch)
    if (!closed(a) || !closed(b)) return false
    const d = Math.hypot(a.anchor.x - b.anchor.x, a.anchor.y - b.anchor.y) / ((a.size + b.size) / 2)
    if (!this.zoom) {
      this.letGo(out)
      this.zoom = { last: d }
      out.push({ type: 'gesture', id: 'twoHandZoom' })
      return true
    }
    const steps = Math.trunc((d - this.zoom.last) / 0.35)
    if (steps !== 0) {
      this.zoom.last += steps * 0.35
      out.push({ type: 'zoom', steps })
    }
    return true
  }
}

/** Six sectors, the first one pointing up, going clockwise. Null near the centre. */
export function wheelIndex(off: Point): number | null {
  if (Math.hypot(off.x, off.y) < 0.3) return null
  const a = Math.atan2(off.x, -off.y)
  return ((Math.round(a / (Math.PI / 3)) % 6) + 6) % 6
}
