import { describe, expect, it } from 'vitest'
import { AirEngine, handSize, type AirEvent } from '../src/engine/hand'
import { Keep, KEEP_MS } from '../src/engine/keep'
import { LossWatch } from '../src/engine/loss'
import { SIGN_LIMIT, signOf } from '../src/engine/nets'
import { synthHand, type HandPose } from '../src/engine/synth'
import { defaultSettings, HAND_SIGNS } from '../src/shared/settings'
import type { VisionFrame } from '../src/shared/signals'

const action = { type: 'hotkey', keys: 'ctrl+t' } as const
const cfg = { ...defaultSettings().air }
const seen = (p: HandPose, more = {}) => ({ score: 0.95, right: true, sure: 0.8, points: synthHand(p), ...more })
const frame = (t: number, hands: VisionFrame['hands'], light = 0.5): VisionFrame => ({ t, latency: 10, fps: 30, light, hands })

/** Holds one hand after the other, each for a time in milliseconds. */
function play(steps: [pose: HandPose | null, ms: number][], on: Partial<Record<string, unknown>>, more: Partial<typeof cfg> = {}): AirEvent[] {
  const air = new AirEngine({ ...cfg, ...more, signs: { thumbUp: null, thumbDown: null, victory: null, ...on } })
  const log: AirEvent[] = []
  let t = 1000
  for (const [pose, ms] of steps) for (const end = t + ms; t < end; t += 33) log.push(...air.frame(frame(t, pose ? [seen(pose)] : []), t), ...air.tick(t))
  return log
}
const own = (log: AirEvent[]) => log.flatMap((e) => (e.type === 'own' ? [e.id] : []))

describe('signs that wait for an action', () => {
  it('are told apart, and from everything else', () => {
    for (const id of HAND_SIGNS) {
      const p = synthHand({ pose: id })
      expect(signOf(p, handSize(p))).toMatchObject({ id })
      expect(signOf(p, handSize(p)).score).toBeGreaterThan(SIGN_LIMIT)
    }
    for (const pose of ['palm', 'point', 'fist', 'two'] as const) {
      const p = synthHand({ pose })
      expect(signOf(p, handSize(p)).score, pose).toBeLessThan(0.5)
    }
  })
  it('do nothing until they have an action', () => {
    for (const id of HAND_SIGNS) expect(own(play([[{ pose: 'point' }, 300], [{ pose: id }, 1500]], {}))).toEqual([])
  })
  it('run it once when held, and again after a pause', () => {
    for (const id of HAND_SIGNS) {
      expect(own(play([[{ pose: 'point' }, 300], [{ pose: id }, 2000]], { [id]: action })), id).toEqual([id])
      expect(own(play([[{ pose: id }, 700], [{ pose: 'palm' }, 700], [{ pose: id }, 700]], { [id]: action })), id).toEqual([id, id])
      expect(own(play([[{ pose: 'point' }, 300], [{ pose: id }, 250], [{ pose: 'point' }, 500]], { [id]: action })), id).toEqual([])
    }
  })
  it('do not click, scroll or open the wheel', () => {
    for (const id of HAND_SIGNS) {
      const log = play([[{ pose: 'palm' }, 500], [{ pose: id }, 1500]], { [id]: action })
      expect(log.filter((e) => ['down', 'scroll', 'wheelOpen'].includes(e.type)), id).toEqual([])
    }
  })
  it('wait for the open palm if the user wants that', () => {
    expect(own(play([[{ pose: 'thumbUp' }, 1500]], { thumbUp: action }, { palmFirst: true }))).toEqual([])
  })
})

describe('a hand over a short gap', () => {
  const run = (keep: Keep, n: number, step: number, from = 0.5) => Array.from({ length: n }, (_, i) => keep.add([seen({ pose: 'point', x: from + i * step })], i * 33, 16 / 9)).at(-1)!
  it('goes on where it was heading, marked as guessed, for 200 ms', () => {
    const keep = new Keep()
    const last = run(keep, 8, 0.01)[0]!.points[9]![0]
    const [g] = keep.add([], 7 * 33 + 100, 16 / 9)
    expect(g).toMatchObject({ guessed: true })
    expect(g!.points[9]![0]).toBeGreaterThan(last + 0.01)
    expect(g!.points[9]![0]).toBeLessThan(last + 0.04)
    expect(keep.add([], 7 * 33 + KEEP_MS + 5, 16 / 9)).toEqual([])
  })
  it('is not guessed outside the picture, and not next to itself', () => {
    const keep = new Keep()
    run(keep, 8, 0.04, 1.42)
    expect(keep.add([], 7 * 33 + 150, 16 / 9)).toEqual([])
    const other = new Keep()
    run(other, 8, 0.01)
    expect(other.add([seen({ pose: 'point', x: 0.6 })], 8 * 33, 16 / 9)).toHaveLength(1)
  })
  it('moves the cursor but never clicks', () => {
    const air = new AirEngine(cfg)
    const keep = new Keep()
    const log: AirEvent[] = []
    let t = 1000
    const show = (p: HandPose | null) => {
      t += 33
      log.push(...air.frame(frame(t, keep.add(p ? [seen(p)] : [], t, 16 / 9)), t))
    }
    for (let i = 0; i < 20; i++) show({ pose: 'point', x: 0.5 + i * 0.01 })
    log.length = 0
    for (let i = 0; i < 4; i++) show(null)
    expect(log.some((e) => e.type === 'move' && e.dx > 0)).toBe(true)
    // Even a guess that looks like a closed pinch.
    const pinch = { ...seen({ pose: 'point', pinch: 'index' }), guessed: true }
    for (let i = 0; i < 6; i++) log.push(...air.frame(frame((t += 33), [pinch]), t))
    expect(log.filter((e) => e.type === 'down')).toEqual([])
  })
  it('lets go of the button as before', () => {
    const air = new AirEngine(cfg)
    const log: AirEvent[] = []
    let t = 1000
    const show = (h: VisionFrame['hands']) => log.push(...air.frame(frame((t += 33), h), t), ...air.tick(t))
    for (let i = 0; i < 15; i++) show([seen({ pose: 'point' })])
    for (let i = 0; i < 8; i++) show([seen({ pose: 'point', pinch: 'index' })])
    expect(log.some((e) => e.type === 'down')).toBe(true)
    for (let i = 0; i < 8; i++) show([{ ...seen({ pose: 'point', pinch: 'index' }), guessed: true }])
    expect(log.some((e) => e.type === 'up')).toBe(true)
  })
})

describe('why a hand was lost', () => {
  /** A hand for half a second, a gap, and the hand again. */
  const lose = (gap: number, o: { step?: number; x?: number; light?: number; scale?: number; sure?: number } = {}) => {
    const w = new LossWatch()
    let t = 0
    const x = (i: number) => (o.x ?? 0.8) + i * (o.step ?? 0)
    const hand = (i: number) => [seen({ pose: 'palm', x: x(i), scale: o.scale ?? 0.15 }, { sure: o.sure ?? 0.8 })]
    for (let i = 0; i < 16; i++) w.frame(frame((t += 33), hand(i), o.light), t)
    for (let g = 33; g < gap; g += 33) expect(w.frame(frame(t + g, [], o.light), t + g)).toBeNull()
    return w.frame(frame(t + gap, hand(16), o.light), t + gap)
  }
  it('names the reason', () => {
    expect(lose(400)).toMatchObject({ why: 'other', ms: 400 })
    expect(lose(400, { x: 0.05 })).toMatchObject({ why: 'edge' })
    expect(lose(400, { light: 0.05 })).toMatchObject({ why: 'dark' })
    expect(lose(400, { step: 0.03, x: 0.6 })).toMatchObject({ why: 'fast' })
    expect(lose(400, { scale: 0.05 })).toMatchObject({ why: 'small' })
    expect(lose(400, { sure: 0.4 })).toMatchObject({ why: 'unclear' })
  })
  it('does not count a bridged gap or a hand that was put down', () => {
    expect(lose(150)).toBeNull()
    expect(lose(5000)).toBeNull()
  })
})
