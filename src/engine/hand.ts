import type { GestureAction, GestureId } from '../shared/settings'
import type { HandPoints, Point, VisionFrame } from '../shared/signals'
import { OneEuro } from './oneEuro'

/** All distances are divided by hand size, so gestures work at any distance from the camera. */
export const PINCH_START = 0.28
export const PINCH_RELEASE = 0.42
const PINCH_APPROACH = 0.5
const LOST_RELEASE_MS = 200
const DISENGAGE_MS = 2000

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

export interface AirConfig {
  sensitivity: number
  scrollSpeed: number
  engageMs: number
  mapping: Record<GestureId, GestureAction>
}

export interface HandShape {
  size: number
  anchor: Point
  pinch: { index: number; middle: number; ring: number }
  extended: { index: boolean; middle: boolean; ring: boolean; pinky: boolean; thumb: boolean }
  palmOpen: boolean
  /** The single conditions behind `palmOpen` and `scrollPose`, so the live view can say which one failed. */
  palm: Record<'fingers' | 'thumb' | 'upright' | 'facing' | 'apart', boolean>
  scroll: Record<'fingers' | 'ring' | 'pinky' | 'together' | 'thumb', boolean>
  fist: boolean
  scrollPose: boolean
}

type P3 = [number, number, number]
const dist = (a: P3, b: P3) => Math.hypot(a[0] - b[0], a[1] - b[1])

export function handShape(p: HandPoints): HandShape {
  const at = (i: number) => p[i] as P3
  const size = Math.max(dist(at(0), at(9)), dist(at(5), at(17)) * 1.25, 1e-4)
  const ext = (tip: number, pip: number) => dist(at(tip), at(0)) > dist(at(pip), at(0)) * 1.12
  const extended = { index: ext(8, 6), middle: ext(12, 10), ring: ext(16, 14), pinky: ext(20, 18), thumb: dist(at(4), at(17)) > dist(at(2), at(17)) * 1.1 }
  const curled = (tip: number, mcp: number) => dist(at(tip), at(0)) < dist(at(mcp), at(0)) * 1.12
  const pinch = { index: dist(at(4), at(8)) / size, middle: dist(at(4), at(12)) / size, ring: dist(at(4), at(16)) / size }
  const four = extended.index && extended.middle && extended.ring && extended.pinky
  // Fingers up and the palm (or back) turned to the camera; a typing hand seen from the front is foreshortened.
  const upright = at(0)[1] - at(12)[1] > size * 1.4
  const facing = dist(at(5), at(17)) / size > 0.45
  const palm = { fingers: four, thumb: extended.thumb, upright, facing, apart: pinch.index > 0.6 }
  const scroll = { fingers: extended.index && extended.middle, ring: !extended.ring, pinky: !extended.pinky, together: dist(at(8), at(12)) / size < 0.38, thumb: pinch.index > PINCH_APPROACH }
  const all = (c: Record<string, boolean>) => Object.values(c).every(Boolean)
  return {
    size,
    anchor: { x: (at(5)[0] + at(9)[0]) / 2, y: (at(5)[1] + at(9)[1]) / 2 },
    pinch,
    extended,
    palmOpen: all(palm),
    palm,
    scroll,
    fist: curled(8, 5) && curled(12, 9) && curled(16, 13) && curled(20, 17),
    scrollPose: all(scroll)
  }
}

export const pinchStrength = (ratio: number) => Math.min(1, Math.max(0, (0.7 - ratio) / (0.7 - PINCH_START)))

/** Keeps only hands that belong to the calibrated person: near their face, relative to its size. */
export function ownHands(frame: VisionFrame): HandPoints[] {
  const hands = (frame.hands ?? []).filter((h) => h.score >= 0.5).map((h) => h.points)
  const f = frame.face
  if (!f) return hands
  return hands.filter((h) => {
    const a = handShape(h).anchor
    return Math.abs(a.x - f.x) < f.size * 3.2 && a.y > f.y - f.size * 2
  })
}

type Finger = 'index' | 'middle' | 'ring'
const GESTURE_OF: Record<Finger, GestureId> = { index: 'pinch', middle: 'middlePinch', ring: 'ringPinch' }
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
  private active: { finger: Finger; action: GestureAction; at: number; from: Point; moved: boolean } | null = null
  private held: Button | null = null
  private zoom: { last: number } | null = null
  private scrollVel = 0
  private scrolling = false
  private trail: { t: number; x: number; y: number }[] = []
  private swipeAt = -1e9
  private wheelIndex: number | null = null
  private tickAt = 0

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
    this.trail = []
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
      if (gone > LOST_RELEASE_MS && (this.held || this.active)) this.letGo(out)
      if (gone > LOST_RELEASE_MS) this.state = { ...this.state, present: false, pinch: 0 }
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
    const out: AirEvent[] = []
    const hands = ownHands(frame)
    const main = this.pick(hands)
    if (!main) {
      this.palmSince = null
      this.state = { ...this.state, engageProgress: 0 }
      return this.tick(now)
    }
    const shape = handShape(main)

    if (!this.state.engaged) {
      this.track(shape, now)
      this.tryEngage(shape, now, out)
      return out
    }

    this.seenAt = now
    const other = hands.find((h) => h !== main)
    const { dx, dy, speed } = this.track(shape, now)
    this.state = { ...this.state, present: true, frozen: false, pinch: pinchStrength(Math.min(shape.pinch.index, shape.pinch.middle, shape.pinch.ring)) }

    if (this.cfg.mapping.twoHandZoom === 'zoom' && other && this.twoHandZoom(shape, handShape(other), out)) return out
    if (this.zoom) {
      // Both hands must let go before a pinch can click again.
      if (shape.pinch.index < PINCH_RELEASE) return out
      this.zoom = null
    }

    if (this.active) {
      this.continuePinch(shape, dx, dy, speed, now, out)
      return out
    }
    if (this.startPinch(shape, now, out)) return out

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
    const open = e.index && e.middle && e.ring && e.pinky
    if (open) {
      if (!this.suppressScroll) this.trySwipe(now, out)
      return out
    }
    // A closing pinch holds the cursor still, so clicks do not slip.
    const approaching = Math.min(shape.pinch.index, shape.pinch.middle, shape.pinch.ring) < PINCH_APPROACH
    if (e.index && !approaching) this.move(dx, dy, speed.v, out)
    return out
  }

  private pick(hands: HandPoints[]): HandPoints | null {
    if (hands.length < 2 || !this.last) return hands[0] ?? null
    const l = this.last.raw
    const d = (h: HandPoints) => {
      const a = handShape(h).anchor
      return Math.hypot(a.x - l.x, a.y - l.y)
    }
    return hands.reduce((a, b) => (d(b) < d(a) ? b : a))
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
    this.trail = [...this.trail.filter((q) => now - q.t < 350), { t: now, x: s.anchor.x / s.size, y: s.anchor.y / s.size }]
    return { dx, dy, speed: { v: (Math.hypot(dx, dy) / dt) * 1000, dt } }
  }

  private tryEngage(s: HandShape, now: number, out: AirEvent[]): void {
    if (!s.palmOpen) {
      this.palmSince = null
      this.state = { ...this.state, engageProgress: 0 }
      return
    }
    this.palmSince ??= now
    const progress = Math.min(1, (now - this.palmSince) / this.cfg.engageMs)
    this.state = { ...this.state, engageProgress: progress }
    if (progress < 1) return
    this.palmSince = null
    this.seenAt = now
    this.swipeAt = now
    this.state = { engaged: true, engageProgress: 0, pinch: 0, frozen: false, present: true }
    out.push({ type: 'engage' })
  }

  private move(dx: number, dy: number, v: number, out: AirEvent[]): void {
    if (dx === 0 && dy === 0) return
    const gain = 420 * this.cfg.sensitivity * Math.min(2.6, 0.3 + v * 0.45)
    out.push({ type: 'move', dx: dx * gain, dy: dy * gain })
  }

  private startPinch(s: HandShape, now: number, out: AirEvent[]): boolean {
    const order: Finger[] = ['index', 'middle', 'ring']
    const finger = order.reduce((a, b) => (s.pinch[b] < s.pinch[a] - 0.06 ? b : a))
    if (s.pinch[finger] > PINCH_START || s.fist) return false
    const id = GESTURE_OF[finger]
    const action = this.cfg.mapping[id]
    this.active = { finger, action, at: now, from: s.anchor, moved: false }
    this.scrollVel = 0
    this.scrolling = false
    out.push({ type: 'gesture', id })
    const button = BUTTONS[action]
    if (button) {
      this.held = button
      out.push({ type: 'down', button })
    } else if (action === 'wheel') {
      this.wheelIndex = null
      out.push({ type: 'wheelOpen' })
    } else if (action === 'back' || action === 'forward') out.push({ type: 'swipe', action })
    return true
  }

  private continuePinch(s: HandShape, dx: number, dy: number, speed: { v: number }, now: number, out: AirEvent[]): void {
    const a = this.active!
    const off = { x: (s.anchor.x - a.from.x) / s.size, y: (s.anchor.y - a.from.y) / s.size }
    if (s.pinch[a.finger] > PINCH_RELEASE) {
      if (this.held) out.push({ type: 'up', button: this.held })
      if (a.action === 'wheel') out.push({ type: 'wheelRun', index: this.wheelIndex })
      this.held = null
      this.active = null
      this.wheelIndex = null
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
    const limit = this.zoom ? PINCH_RELEASE : PINCH_START
    if (a.pinch.index > limit || b.pinch.index > limit) return false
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

  private trySwipe(now: number, out: AirEvent[]): void {
    const first = this.trail[0]
    const last = this.trail[this.trail.length - 1]
    if (!first || !last || now - this.swipeAt < 700) return
    const dx = last.x - first.x
    const dy = last.y - first.y
    if (Math.abs(dx) < 1.1 || Math.abs(dx) < Math.abs(dy) * 2) return
    const id: GestureId = dx < 0 ? 'swipeLeft' : 'swipeRight'
    this.swipeAt = now
    this.trail = []
    const action = this.cfg.mapping[id]
    out.push({ type: 'gesture', id })
    if (action !== 'none') out.push({ type: 'swipe', action })
  }
}

/** Six sectors, the first one pointing up, going clockwise. Null near the centre. */
export function wheelIndex(off: Point): number | null {
  if (Math.hypot(off.x, off.y) < 0.3) return null
  const a = Math.atan2(off.x, -off.y)
  return ((Math.round(a / (Math.PI / 3)) % 6) + 6) % 6
}
