import { beforeEach, describe, expect, it } from 'vitest'
import { phoneScore, PhoneSense, Rhythm, SURE_PHONE, type PhoneContext, type PhoneSigns } from '../src/engine/phone'
import { PITCH } from '../src/engine/posture'
import { gazeFeatures, synthFace, synthHand } from '../src/engine/synth'
import { GuardEngine, type Facts } from '../src/main/guard/engine'
import type { VisionFrame } from '../src/shared/signals'
import { defaultSettings, type Place } from '../src/shared/settings'

const none: PhoneSigns = { phone: false, phoneLike: false, inHand: null, headDown: false, thumb: false, habit: null, held: null }
const quiet: PhoneContext = { eyes: null, idleMs: 60_000, screenStillMs: 0, paper: false }

describe('the phone score', () => {
  const v = (s: Partial<PhoneSigns>, c: Partial<PhoneContext> = {}) => phoneScore({ ...none, ...s }, { ...quiet, ...c })
  it('is sure of a seen phone under a bent head, even if the hand around it was not found', () => {
    expect(v({ phone: true, inHand: false, headDown: true })).toBeGreaterThanOrEqual(SURE_PHONE)
    // With the eyes on the work, or the head up, it just lies there.
    for (const eyes of ['laptop', 'tablet', 'paper'] as const) expect(v({ phone: true, inHand: false, headDown: true }, { eyes })).toBeLessThan(SURE_PHONE)
    expect(v({ phone: true, inHand: false, headDown: false })).toBeLessThan(SURE_PHONE)
    expect(v({ phone: true, inHand: false, headDown: true }, { paper: true })).toBeLessThan(SURE_PHONE)
  })
  it('is sure of a phone in the hand, also with paper', () => {
    expect(v({ phone: true, inHand: true })).toBeGreaterThanOrEqual(SURE_PHONE)
    expect(v({ phone: true, inHand: true }, { paper: true, eyes: 'paper' })).toBeGreaterThanOrEqual(SURE_PHONE)
  })
  it('is sure when several weak signs agree, and unsure of one', () => {
    expect(v({ headDown: true, thumb: true, phoneLike: true })).toBeGreaterThanOrEqual(SURE_PHONE)
    // Without anything like a phone in the picture Iris only asks.
    expect(v({ headDown: true, thumb: true, scroll: 20_000 }, { eyes: 'none' })).toBeLessThan(SURE_PHONE)
    expect(v({ scroll: 12_000, phoneLike: true })).toBeGreaterThanOrEqual(SURE_PHONE)
    expect(v({ scroll: 12_000, sight: true })).toBeGreaterThanOrEqual(SURE_PHONE)
    expect(v({ headDown: true, phoneLike: true }, { screenStillMs: 60_000 })).toBeGreaterThanOrEqual(SURE_PHONE)
    for (const s of [{ headDown: true }, { thumb: true }, { phoneLike: true }]) expect(v(s)).toBeLessThan(SURE_PHONE)
  })
  it('does not take a cup, food or a book for a phone', () => {
    for (const held of ['drink', 'food', 'book'] as const) {
      expect(v({ held, headDown: true, thumb: true, phoneLike: true })).toBeLessThan(0.5)
      // A phone that is seen, or a pose the user taught as the phone, still counts.
      expect(v({ held, phone: true, inHand: true })).toBeGreaterThanOrEqual(SURE_PHONE)
      expect(v({ held, habit: 0.9 })).toBeGreaterThanOrEqual(SURE_PHONE)
    }
  })
  it('keeps the clearer thing: the cup beats a doubtful phone, a clear phone beats the cup', () => {
    const box: [number, number, number, number] = [0, 0, 0.1, 0.1]
    const see = (phone: number, kind: 'drink' | 'remote' | 'laptop', score: number, held = true) => {
      const s = new PhoneSense()
      s.frame({ t: 0, latency: 0, fps: 30, light: 0.5, phone: { visible: phone >= 0.5, confidence: phone, inHand: true }, things: [{ kind, score, held, box }] }, 0, false)
      return [s.signs(100).held, s.signs(5000).held]
    }
    expect(see(0.3, 'drink', 0.6)[0]).toBe('drink')
    expect(see(0.6, 'drink', 0.7)[0]).toBeNull()
    expect(see(0.3, 'drink', 0.6, false)[0]).toBeNull()
    // Phones are often called a remote control.
    expect(see(0.3, 'remote', 0.9)[0]).toBeNull()
    expect(see(0, 'laptop', 0.9)[0]).toBeNull()
  })
  it('says nothing about a bent head with paper, a phone on the desk or typing hands', () => {
    expect(v({ headDown: true }, { paper: true, eyes: 'none' })).toBe(0)
    expect(v({ phone: true, inHand: false }, { eyes: 'laptop' })).toBeLessThan(0.5)
    expect(v({ phone: true, inHand: true, headDown: true, thumb: true }, { idleMs: 500 })).toBe(0)
  })
})

describe('signs from the camera', () => {
  let t = 0
  let s: PhoneSense
  const face = (pitch: number) => { const gaze = gazeFeatures(0.5, 0.5); gaze[PITCH] = pitch; return synthFace({ gaze }) }
  const feed = (ms: number, f: (k: number) => Partial<VisionFrame>) => {
    for (let k = 0; k < ms / 100; k++) s.frame({ t: (t += 100), latency: 0, fps: 0, light: 0.5, ...f(k) }, t, false)
    return s.signs(t)
  }
  beforeEach(() => { t = 1_000_000; s = new PhoneSense() })
  it('takes a face that vanishes while bent down as still bent down, but not for ever', () => {
    expect(feed(1000, () => ({ face: face(0.5) })).headDown).toBe(true)
    expect(feed(60_000, () => ({ face: null })).headDown).toBe(true)
    expect(feed(130_000, () => ({ face: null })).headDown).toBe(null)
  })
  it('takes a face that vanishes upright as gone', () => {
    feed(1000, () => ({ face: face(0) }))
    expect(feed(1000, () => ({ face: null })).headDown).toBe(null)
  })
  it('sees a thumb that moves on a hand that rests', () => {
    const hand = (k: number, thumb: number, slide: number) => {
      const p = synthHand({ pose: 'fist', x: 0.8 + slide * k, y: 0.6 })
      p[4] = [p[4]![0], p[4]![1] + Math.sin(k) * thumb, 0]
      return { hands: [{ score: 0.9, right: true, points: p }] }
    }
    expect(feed(3000, (k) => hand(k, 0.04, 0)).thumb).toBe(true)
    expect(feed(3000, (k) => hand(k, 0, 0)).thumb).toBe(false)
    expect(feed(3000, (k) => hand(k, 0.04, 0.01)).thumb).toBe(false)
  })
  it('remembers the best look for a moment, because the detector blinks', () => {
    feed(100, () => ({ phone: { visible: true, confidence: 0.7, inHand: true } }))
    expect(feed(1000, () => ({ phone: { visible: false, confidence: 0.1 } }))).toMatchObject({ phone: true, inHand: true })
    expect(feed(1000, () => ({ phone: { visible: false, confidence: 0.1 } })).phone).toBe(false)
  })
})

describe('guard and the phone', () => {
  let now = 0
  let g: GuardEngine
  const base: Facts = { front: null, beside: [], sensitive: null, offGoal: null, onGoal: true, eyes: null, face: true, phone: false, headDown: false, tabs: [], camera: 'ok', idleMs: 60_000, screenStillMs: 0 }
  const start = (places: Place[] = ['laptop']) => { now = 1_000_000; g = new GuardEngine(defaultSettings().guard); g.start({ goal: 'x', minutes: 50, mode: 'nudge', places }, now) }
  const run = (s: number, f: Partial<Facts>) => { for (let i = 0; i < s; i++) g.tick((now += 1000), { ...base, ...f }) }
  const view = () => g.view(now)!
  const LAP = { headDown: true, face: false }
  it('does not call a head that vanished downwards away', () => {
    start()
    run(60, { ...LAP, thumb: true, phoneLike: true })
    expect(view()).toMatchObject({ state: 'DRIFTING', reason: { text: 'On your phone' } })
  })
  it('reacts within six seconds when it is sure, and not to a short look', () => {
    start()
    run(4, { phone: true, inHand: true })
    run(5, {})
    expect(view().step).toBe('none')
    run(6, { phone: true, inHand: true })
    expect(view().step).toBe('nudge')
  })
  it('asks once when it is unsure, and believes the answer', () => {
    start()
    run(7, LAP)
    expect(view().question).toBe(null)
    run(2, LAP)
    expect(view().question?.kind).toBe('phone')
    g.answer('No', now)
    run(120, LAP)
    expect(view()).toMatchObject({ question: null, step: 'none', strikes: 0 })
    start()
    run(9, LAP)
    g.answer('Yes', now)
    run(6, LAP)
    expect(view().reason?.text).toBe('On your phone')
    run(3, {})
    expect(view().state).not.toBe('DRIFTING')
  })
  it('takes a tablet in the hands for work only if the session has one', () => {
    start(['laptop', 'tablet'])
    run(120, { ...LAP, held: 'tablet' })
    expect(view()).toMatchObject({ question: null, step: 'none' })
    start()
    run(9, { ...LAP, held: 'tablet' })
    expect(view().question?.kind).toBe('phone')
  })
  it('stays quiet about a bent head when paper was chosen', () => {
    start(['laptop', 'paper'])
    run(120, { headDown: true })
    expect(view()).toMatchObject({ question: null, step: 'none' })
  })
})

describe('a rhythm', () => {
  it('needs many moves with short pauses', () => {
    const r = new Rhythm(4000)
    r.move(0)
    expect(r.length(100)).toBe(0)
    for (let t = 1000; t <= 12_000; t += 1000) r.move(t)
    expect(r.length(12_500)).toBe(12_000)
    expect(r.length(20_000)).toBe(0)
  })
})

/** Made-up numbers, not a person: rounds of 30 seconds, played through the signs and Guard like the replay does. */
describe('staged rounds', () => {
  const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  interface Act { thumb?: number; every?: number; moves?: number; bent?: boolean; phone?: number; until?: number; held?: 'drink' | 'calculator' | 'tablet' | 'paper' | undefined }
  const play = (seed: number, a: Act, places: Place[] = ['laptop']): { said: string | null; asked: boolean } => {
    const r = rng(seed + 11)
    for (let i = 0; i < 5; i++) r()
    const t0 = 1_000_000
    const s = new PhoneSense()
    const g = new GuardEngine(defaultSettings().guard)
    g.start({ goal: 'x', minutes: 50, mode: 'nudge', places }, t0)
    let asked = false
    for (let k = 1; k <= 330; k++) {
      const [t, on] = [t0 + k * 100, k * 100 < (a.until ?? 30_000)]
      const p = synthHand({ pose: 'fist', x: 0.8 + (on ? Math.sin(k / 6) * (a.moves ?? 0) : 0), y: 0.6 })
      const size = Math.hypot(p[9]![0] - p[0]![0], p[9]![1] - p[0]![1])
      const way = on && a.thumb ? Math.max(0, Math.sin((k * 100 * 2 * Math.PI) / a.every!)) * a.thumb * size : 0
      p[4] = [p[4]![0] + (r() - 0.5) * 0.06 * size, p[4]![1] - way + (r() - 0.5) * 0.06 * size, 0]
      const gaze = gazeFeatures(0.5, 0.5)
      if (on && a.bent) gaze[PITCH] = 0.5
      const looks = k % 3 === 0
      const conf = on && a.phone && r() < a.phone ? 0.5 + r() * 0.4 : r() * 0.3
      s.frame({
        t, latency: 0, fps: 30, light: 0.5, face: synthFace({ gaze }), hands: on ? [{ score: 0.9, right: true, points: p }] : [],
        ...(looks ? { phone: { visible: conf >= 0.5, confidence: conf, inHand: on }, things: on && a.held && r() < 0.7 ? [{ kind: a.held, score: 0.6, held: true, box: [0.7, 0.5, 0.1, 0.1] as [number, number, number, number] }] : [] } : {})
      }, t, false)
      if (k % 10) continue
      g.tick(t, { front: null, beside: [], sensitive: null, offGoal: null, onGoal: true, eyes: null, face: true, ...s.signs(t), tabs: [], camera: 'ok', idleMs: 60_000, screenStillMs: 0 })
      const v = g.view(t)!
      asked ||= v.question?.kind === 'phone'
      if (v.reason?.phone) return { said: v.reason.text, asked }
    }
    return { said: null, asked }
  }
  it('notices thumb scrolling, also when the phone itself is seldom recognized', () => {
    const said = Array.from({ length: 10 }, (_, i) => play(i, { thumb: 0.3 + i * 0.03, every: 1200 + i * 200, bent: i % 2 === 0, phone: 0.15 + i * 0.08 }).said)
    expect(said.filter((x) => x !== null).length).toBeGreaterThanOrEqual(9)
  })
  it.each([
    ['writing on paper', { moves: 0.05, bent: true, held: 'paper' }, ['laptop', 'paper']],
    ['reading on the tablet', { bent: true, held: 'tablet' }, ['laptop', 'tablet']],
    ['drinking', { moves: 0.1, held: 'drink' }, ['laptop']],
    ['using a calculator', { thumb: 0.35, every: 1500, held: 'calculator', bent: true }, ['laptop']],
    ['a calculator nobody recognized', { thumb: 0.35, every: 1500 }, ['laptop']],
    ['looking at the phone for three seconds', { phone: 1, until: 3000, bent: true }, ['laptop']]
  ] as [string, Act, Place[]][])('does not blame %s', (_, act, places) => {
    for (let i = 0; i < 10; i++) expect(play(i, act, places).said).toBeNull()
  })
})
