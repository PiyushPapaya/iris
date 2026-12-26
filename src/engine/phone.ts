import { habitBook, HabitSense } from './habits'
import type { ThingKind, VisionFrame } from '../shared/signals'
import type { BodySigns } from './body'
import { handSize, ownHands } from './hand'
import { PITCH, Posture } from './posture'

/** Weaker than a detection, but a hint next to other signs. */
export const PHONE_LIKE = 0.35
/** The detector looks a few times per second and blinks. Its best look counts for this long. */
const LOOK_MS = 1500
/** A face that vanishes right after it was bent down is still bent down, not away. */
const BEFORE_MS = 1500
const BENT_MS = 180_000
const THUMB_MS = 2000
/** A cup is put to the mouth and turned, so it stays known a little longer. */
const HELD_MS = 4000
const SURE_THING = 0.4

/** A thumb that scrolls goes there and back again and again. This far counts, in hand sizes. */
const STROKE = 0.2
const STROKE_GAP_MS = 4000
export const SCROLL_MS = 10_000

/** Many short moves one after the other. One move, or one now and then, is no rhythm. */
export class Rhythm {
  private from = 0
  private last = -Infinity
  private n = 0
  constructor(private readonly gap: number) {}
  move(now: number): void {
    if (now - this.last > this.gap) [this.from, this.n] = [now, 0]
    this.last = now
    this.n++
  }
  /** How long it has been going on. */
  length(now: number): number {
    return this.n < 5 || now - this.last > this.gap ? 0 : this.last - this.from
  }
  stop(): void {
    this.last = -Infinity
    this.n = 0
  }
}

/** From here on the user's own habits speak for or against the phone. */
export const HABIT_PHONE = 0.7
export const HABIT_WORK = 0.25

export interface PhoneSigns {
  /** The detector is sure. */
  phone: boolean | null
  /** Something that might be a phone. */
  phoneLike: boolean
  /** The phone overlaps a hand. Null when no hand was looked for. */
  inHand: boolean | null
  headDown: boolean | null
  /** The hand rests while the thumb moves. */
  thumb: boolean
  /** For how long the thumb has been moving again and again, in milliseconds. */
  scroll?: number
  /** The line of sight meets the phone. */
  sight?: boolean
  /** How much the pose is like the user's own phone use, 0 to 1. Null if nothing was taught or nothing fits. */
  habit: number | null
  /** Something else in the hand that was clearer than any phone. */
  held: ThingKind | null
}

/** Turns camera frames into signs of a phone. It keeps the last few seconds and nothing else. */
export class PhoneSense {
  private readonly posture = new Posture()
  readonly habits = new HabitSense()
  private looks: { t: number; score: number; inHand: boolean | null }[] = []
  private held: { t: number; kind: ThingKind; score: number }[] = []
  private hand: { t: number; x: number; y: number; tx: number; ty: number }[] = []
  private readonly strokes = new Rhythm(STROKE_GAP_MS)
  /** Where the thumb last turned round, and the furthest it has come since. */
  private turn: { x: number; y: number; fx: number; fy: number; far: number } | null = null
  private down: boolean | null = null
  private bentAt: number | null = null
  private goneAt: number | null = null

  /** `typing` proves that the person looks at a display, so the head is held as usual. */
  frame(f: VisionFrame, now: number, typing: boolean): void {
    if (f.phone) this.looks.push({ t: now, score: f.phone.confidence, inHand: f.phone.inHand ?? null })
    this.looks = this.looks.filter((l) => now - l.t <= LOOK_MS)
    this.held = this.held.filter((h) => now - h.t <= HELD_MS)
    // A remote control in the hand may well be a phone, and a laptop is not held.
    for (const x of f.things ?? []) if (x.held && x.score > SURE_THING && x.kind !== 'remote' && x.kind !== 'laptop') this.held.push({ t: now, kind: x.kind, score: x.score })
    if (f.hands !== undefined) this.thumbs(f, now)
    if (f.face === undefined) return
    this.habits.add(f.face && f.face.confidence > 0.5 ? f.face.gaze : null, now, habitBook())
    const pitch = f.face && f.face.confidence > 0.5 ? f.face.gaze[PITCH]! : null
    if (pitch !== null) {
      if (typing) this.posture.learn(pitch, now)
      this.down = this.posture.down(pitch, this.best(now) > PHONE_LIKE)
      this.goneAt = null
      if (this.down) this.bentAt = now
    } else if (f.face === null) {
      this.goneAt ??= now
      this.down = this.bentAt !== null && this.goneAt - this.bentAt < BEFORE_MS && now - this.goneAt < BENT_MS ? true : null
    } else this.down = null
  }

  signs(now: number): PhoneSigns {
    const best = this.best(now)
    const thing = this.held.reduce<(typeof this.held)[number] | null>((a, b) => (a && a.score >= b.score ? a : b), null)
    const held = thing && best < 0.5 && thing.score > best ? thing.kind : null
    const near = this.looks.map((l) => l.inHand).filter((x) => x !== null)
    return {
      phone: this.looks.length === 0 ? null : best >= 0.5, phoneLike: best > PHONE_LIKE,
      inHand: near.length === 0 ? null : near.some((x) => x), headDown: this.down, thumb: this.thumbMoves(now), scroll: this.strokes.length(now), habit: this.habits.phone(now), held
    }
  }
  private best(now: number): number {
    return Math.max(0, ...this.looks.filter((l) => now - l.t <= LOOK_MS).map((l) => l.score))
  }

  private thumbs(f: VisionFrame, now: number): void {
    const own = ownHands(f)
    // Two hands on a phone: the one whose thumb is higher in the picture is as good as the other.
    const p = own[0]
    if (p) {
      const s = handSize(p)
      this.hand.push({ t: now, x: p[9]![0] / s, y: p[9]![1] / s, tx: (p[4]![0] - p[5]![0]) / s, ty: (p[4]![1] - p[5]![1]) / s })
    }
    this.hand = this.hand.filter((h) => now - h.t <= THUMB_MS)
    if (p) this.stroke(now)
  }

  /** Counts every time the thumb turns round after a real way. A hand that writes, drinks or gestures moves itself and ends the rhythm. */
  private stroke(now: number): void {
    const { tx, ty } = this.hand.at(-1)!
    if (!this.still()) {
      this.turn = null
      return this.strokes.stop()
    }
    const t = (this.turn ??= { x: tx, y: ty, fx: tx, fy: ty, far: 0 })
    const way = Math.hypot(tx - t.x, ty - t.y)
    if (way > t.far) Object.assign(t, { fx: tx, fy: ty, far: way })
    else if (t.far > STROKE && Math.hypot(tx - t.fx, ty - t.fy) > STROKE / 2) {
      this.strokes.move(now)
      this.turn = { x: t.fx, y: t.fy, fx: tx, fy: ty, far: Math.hypot(tx - t.fx, ty - t.fy) }
    }
  }
  private still(): boolean {
    return Math.max(span(this.hand.map((p) => p.x)), span(this.hand.map((p) => p.y))) < 0.25
  }

  /** The way the thumb goes compared with the way the hand goes, over two seconds, in hand sizes. */
  private thumbMoves(now: number): boolean {
    const h = this.hand
    if (h.length < 8 || now - h[0]!.t < THUMB_MS * 0.7 || now - h.at(-1)!.t > 500) return false
    return this.still() && Math.max(span(h.map((p) => p.tx)), span(h.map((p) => p.ty))) > 0.3
  }
}

const span = (v: number[]) => Math.max(...v) - Math.min(...v)

/** What the body adds at most. It never makes Iris sure, and without another sign it says nothing. */
const BODY_MOST = 0.2

export interface PhoneContext { eyes: string | null; idleMs: number; screenStillMs: number | null; paper: boolean }
/** From here on Iris is sure, and from the lower value on it may ask. */
export const SURE_PHONE = 1
export const MAYBE_PHONE = 0.5

/**
 * Adds the signs up. No sign but a phone in the hand is enough alone, and typing beats them all.
 * The weights are set by hand: only the detector was measured, on pictures of other people.
 */
export function phoneScore(s: PhoneSigns & { body?: BodySigns }, c: PhoneContext): number {
  if (c.idleMs <= 3000) return 0
  // With a cup, food or a book in the hand, weak signs mean that and not a phone. A phone that is really seen still counts.
  const busy = s.held !== null && !s.phone
  let v = s.phone ? 1 : s.phoneLike && !busy ? 0.4 : 0
  if (c.eyes === 'phone') v += 1
  else if (s.sight) v += 0.5
  // A phone in the lap lies where the tablet would. What the user taught knows better than the calibration.
  const phone = s.habit !== null && s.habit >= HABIT_PHONE && !c.paper
  const work = s.habit !== null && s.habit <= HABIT_WORK
  if (phone) v += 1
  const elsewhere = !phone && (c.eyes === 'laptop' || c.eyes === 'tablet' || c.eyes === 'paper')
  // A phone that lies there while the eyes are on the work is no distraction.
  // Under a bent head no hand found means little: the one around a phone is often missed.
  const bent = s.headDown && !c.paper && !elsewhere
  if (s.phone && s.inHand !== true && (elsewhere || s.inHand === false)) v -= bent ? 0.4 : 0.6
  // A thumb alone may as well play with a pen. Something like a phone has to be there too, then long scrolling makes it sure.
  const near = s.phone === true || s.phoneLike || s.sight === true || c.eyes === 'phone' || phone
  if (((s.scroll ?? 0) >= SCROLL_MS) && !busy) v += near ? 0.6 : 0.3
  else if (s.thumb && !busy) v += 0.3
  // Writing bends the head as well.
  if (!c.paper && !work && (phone || c.eyes !== 'tablet')) {
    if (s.headDown && !busy) v += 0.5
    if (c.eyes === 'none') v += 0.2
  }
  if (v > 0 && (c.screenStillMs ?? 0) > 10_000) v += 0.1
  if (elsewhere && !s.phone) v -= 0.3
  // Nothing like a phone was seen: Iris may ask, but it is not sure. It could be a calculator.
  if (!near) v = Math.min(v, SURE_PHONE - 0.05)
  if (v > 0 && v < SURE_PHONE && s.body && !busy && !c.paper) v = Math.max(v, Math.min(SURE_PHONE - 0.05, v + Math.min(BODY_MOST, (s.body.reach ? 0.15 : 0) + (s.body.lean ? 0.1 : 0) + (s.body.slouch ? 0.05 : 0))))
  return Math.max(0, Math.round(v * 100) / 100)
}
