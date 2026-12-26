import { describe, expect, it } from 'vitest'
import { BodySense, CalmBody, neck, Sides, type Joint } from '../src/engine/body'
import { AirEngine, ownHands, type AirEvent } from '../src/engine/hand'
import { MAYBE_PHONE, phoneScore, SURE_PHONE } from '../src/engine/phone'
import { synthHand } from '../src/engine/synth'
import { defaultSettings } from '../src/shared/settings'
import type { Body, VisionFrame } from '../src/shared/signals'

type Hand = NonNullable<VisionFrame['hands']>[number]
const hand = (x: number, y = 0.6): Hand => ({ score: 0.95, right: true, points: synthHand({ pose: 'point', x, y }) })
const wrist = (h: Hand) => h.points[0]!
/** Someone in the middle of the picture. Mirrored, so the left arm is on the left. */
const person = (l: [number, number] | null, r: [number, number] | null, over: Partial<Record<number, Joint>> = {}): Body => {
  const b: Body = [[0.65, 0.6, 1], [1.15, 0.6, 1], [0.6, 0.85, 0.9], [1.2, 0.85, 0.9], l ? [...l, 0.9] : [0.6, 1.2, 0.1], r ? [...r, 0.9] : [1.2, 1.2, 0.1], [0.75, 1.3, 0.1], [1.05, 1.3, 0.1]]
  return b.map((p, i) => over[i] ?? p)
}
const near = (h: Hand): [number, number] => [wrist(h)[0] + 0.02, wrist(h)[1] - 0.02]
const frame = (t: number, hands: Hand[]): VisionFrame => ({ t, latency: 10, fps: 30, light: 0.5, hands })

describe('hands and arms', () => {
  it('gives each hand its side', () => {
    const s = new Sides()
    const [a, b] = [hand(0.5), hand(1.3)]
    s.hands([a, b], 0)
    s.body(person(near(a), near(b)), 0)
    expect(s.hands([b, a], 33).map((h) => h.side)).toEqual(['right', 'left'])
  })
  it('keeps the sides while the arms cross', () => {
    const s = new Sides()
    let last: Hand[] = []
    for (let i = 0; i <= 60; i++) {
      const u = i / 60
      // The left hand goes to the right and the other way round, one a little higher.
      const [a, b] = [hand(0.5 + u * 0.8, 0.5), hand(1.3 - u * 0.8, 0.72)]
      last = s.hands(i % 2 ? [a, b] : [b, a], i * 33)
      if (i % 4 === 0) s.body(person(near(a), near(b)), i * 33)
      if (i > 0) expect(last.find((h) => Math.abs(wrist(h)[1] - wrist(a)[1]) < 1e-6)!.side, `picture ${i}`).toBe('left')
    }
  })
  it('one wrong look at the body changes nothing, three do', () => {
    const s = new Sides()
    const a = hand(0.5)
    s.hands([a], 0)
    s.body(person(near(a), null), 0)
    const side = (t: number) => s.hands([a], t)[0]!.side
    s.body(person(null, near(a)), 0)
    expect(side(33)).toBe('left')
    s.body(person(null, near(a)), 33)
    s.body(person(null, near(a)), 33)
    expect(side(66)).toBe('right')
  })
  it('a hand at nobody\'s arm belongs to somebody else', () => {
    const s = new Sides()
    const [mine, other] = [hand(0.6), hand(1.55, 0.3)]
    let out: Hand[] = []
    for (let i = 0; i < 6; i++) {
      out = s.hands([mine, other], i * 100)
      s.body(person(near(mine), [1.2, 0.8]), i * 100)
    }
    expect(out.map((h) => h.own)).toEqual([true, false])
    expect(ownHands(frame(0, out))).toHaveLength(1)
  })
  it('an arm does not bring in a hand from anywhere', () => {
    const f = { ...frame(0, [{ ...hand(0.5), own: true }]), user: { x: 1.5, y: 0.3, size: 0.1 } }
    expect(ownHands(f)).toHaveLength(0)
    expect(ownHands({ ...f, user: { ...f.user, size: 0.22 } })).toHaveLength(1)
  })
  it('forgets whose hand it is when no arm confirms it', () => {
    const s = new Sides()
    s.hands([hand(0.5)], 0)
    s.body(person(near(hand(0.5)), null), 0)
    let last: Hand | undefined
    for (let t = 0; t <= 2500; t += 100) last = s.hands([hand(0.5)], t)[0]
    expect(last!.own).toBeUndefined()
  })
  it('compares with where the hand was in the picture of the body', () => {
    const s = new Sides()
    const from = hand(0.5)
    for (let i = 0; i < 8; i++) s.hands([hand(0.5 + i * 0.06)], i * 33)
    s.body(person(near(from), [1.2, 0.8]), 0)
    expect(s.hands([hand(0.98)], 264)[0]).toMatchObject({ side: 'left', own: true })
  })
  it('says nothing about a hand whose arm is not in the picture', () => {
    const s = new Sides()
    s.hands([hand(0.6)], 0)
    for (let i = 0; i < 5; i++) s.body(person(null, null), 0)
    expect(s.hands([hand(0.6)], 33)[0]!.own).toBeUndefined()
  })
})

describe('the hand that steers', () => {
  const run = (marked: boolean) => {
    const air = new AirEngine({ ...defaultSettings().air })
    const log: AirEvent[] = []
    let t = 1000
    const side = (h: Hand, s: 'left' | 'right'): Hand => (marked ? { ...h, side: s, own: true } : h)
    for (let i = 0; i < 15; i++) air.frame(frame((t += 33), [side(hand(0.9), 'right')]), t)
    // It is not seen for one picture while the other hand crosses the place where it was.
    for (let i = 0; i < 8; i++) log.push(...air.frame(frame((t += 33), [side(hand(0.88 - i * 0.03), 'left')]), t))
    return log.filter((e) => e.type === 'move').length
  }
  it('is not swapped for the other one', () => {
    expect(run(true)).toBe(0)
    expect(run(false)).toBeGreaterThan(0)
  })
  it('hands over after a while', () => {
    const air = new AirEngine({ ...defaultSettings().air })
    let [t, moves] = [1000, 0]
    for (let i = 0; i < 15; i++) air.frame(frame((t += 33), [{ ...hand(0.9), side: 'right' }]), t)
    for (let i = 0; i < 40; i++) moves += air.frame(frame((t += 33), [{ ...hand(0.5 + i * 0.01), side: 'left' }]), t).filter((e) => e.type === 'move').length
    expect(moves).toBeGreaterThan(10)
  })
})

describe('points of the body', () => {
  const at = (f: (i: number) => number, n: number) => {
    const c = new CalmBody()
    return Array.from({ length: n }, (_, i) => c.add(person(null, null, { 0: [f(i), 0.6, 1] }), i * 125)[0]![0])
  }
  it('rest when the person does, and follow when they move', () => {
    const shaky = at((i) => 0.65 + (i % 2 ? 0.004 : -0.004), 40).slice(20)
    expect(Math.max(...shaky) - Math.min(...shaky)).toBeLessThan(0.005)
    const moved = at((i) => 0.65 + Math.min(i, 8) * 0.05, 12)
    expect(Math.abs(moved[8]! - 1.05)).toBeLessThan(0.03)
  })
  it('the neck runs from the jaw to the shoulders', () => {
    const [l, r] = neck([[0.82, 0.45], [0.98, 0.45]], [0.65, 0.6, 1], [1.15, 0.6, 1]) as [[number, number][], [number, number][]]
    expect(l[0]).toEqual([0.82, 0.45])
    expect(l.at(-1)![0]).toBeLessThan(0.82)
    expect(r.at(-1)![0]).toBeGreaterThan(0.98)
    expect(Math.abs(0.9 - l.at(-1)![0] - (r.at(-1)![0] - 0.9))).toBeLessThan(1e-9)
  })
})

describe('how somebody sits', () => {
  const face = { x: 0.9, y: 0.3, size: 0.15 }
  const learned = () => {
    const b = new BodySense()
    for (let i = 0; i < 10; i++) b.add(person(null, null), face, i * 1100, true)
    return b
  }
  it('knows nothing until it has learned the usual way', () => {
    const b = new BodySense()
    b.add(person(null, null), face, 0, false)
    expect(b.signs(0)).toMatchObject({ slouch: null, lean: null })
  })
  it('notices slouching, leaning and an arm that reaches down', () => {
    const b = learned()
    const now = (p: Body, f = face) => (b.add(p, f, 20_000, false), b.signs(20_000))
    expect(now(person(null, null))).toEqual({ slouch: false, lean: false, reach: false })
    expect(now(person(null, null), { ...face, y: 0.42 }).slouch).toBe(true)
    expect(now(person(null, null, { 1: [1.12, 0.75, 1] })).lean).toBe(true)
    expect(now(person(null, null, { 2: [0.62, 0.95, 0.9] })).reach).toBe(true)
  })
  it('is only a weak sign of a phone', () => {
    const all = { slouch: true, lean: true, reach: true }
    const signs = { phone: false, phoneLike: false, inHand: null, headDown: false, thumb: false, habit: null, held: null }
    const c = { eyes: null, idleMs: 10_000, screenStillMs: null, paper: false }
    expect(phoneScore({ ...signs, body: all }, c)).toBe(0)
    expect(phoneScore({ ...signs, headDown: true, thumb: true, body: all }, c)).toBeLessThan(SURE_PHONE)
    expect(phoneScore({ ...signs, phoneLike: true, body: all }, c)).toBeGreaterThanOrEqual(MAYBE_PHONE)
  })
})
