import { describe, expect, it } from 'vitest'
import { buildSurface, DriftWatch, GAZE_FEATURES, GazeModel, robustMean, solve, Steady } from '../src/engine/gaze'
import { AirEngine, handShape, ownHands, wheelIndex, type AirEvent } from '../src/engine/hand'
import { LipRecognizer, prepare } from '../src/engine/lips'
import { OneEuro } from '../src/engine/oneEuro'
import { limitAt } from '../src/engine/pace'
import { gazeFeatures, lipFrames, synthFace, synthHand, type HandPose } from '../src/engine/synth'
import { defaultSettings, DEFAULT_COMMANDS } from '../src/shared/settings'
import type { VisionFrame } from '../src/shared/signals'

const cfg = { ...defaultSettings().air }
const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646

describe('one euro', () => {
  it('calms jitter and follows real movement', () => {
    const r = rng(3)
    const f = new OneEuro(1, 0.02)
    let max = 0
    for (let i = 0; i < 90; i++) {
      const y = f.filter(10 + (r() - 0.5), i * 33)
      if (i > 30) max = Math.max(max, Math.abs(y - 10))
    }
    expect(max).toBeLessThan(0.3)
    let y = 0
    for (let i = 90; i < 180; i++) y = f.filter(100, i * 33)
    expect(y).toBeCloseTo(100, 0)
  })
})

class Rig {
  t = 1000
  air = new AirEngine(cfg)
  log: AirEvent[] = []
  constructor(private readonly step = 33) {}
  hand(p: HandPose, frames = 1, step?: (i: number) => Partial<HandPose>): this {
    for (let i = 0; i < frames; i++) {
      this.t += this.step
      const f: VisionFrame = { t: this.t, latency: 10, fps: 30, light: 0.5, face: synthFace(), hands: [{ score: 0.9, right: true, points: synthHand({ ...p, ...step?.(i) }) }] }
      this.log.push(...this.air.frame(f, this.t), ...this.air.tick(this.t))
    }
    return this
  }
  none(ms: number): this {
    for (let i = 0; i < ms / 33; i++) this.log.push(...this.air.tick((this.t += 33)))
    return this
  }
  engage(): this {
    this.hand({ pose: 'palm' }, 16)
    this.log = []
    return this
  }
  types(): string[] {
    return this.log.map((e) => (e.type === 'down' || e.type === 'up' ? `${e.type}:${e.button}` : e.type)).filter((t) => t !== 'move' && t !== 'gesture')
  }
}

describe('air control', () => {
  it('starts with any clear sign after a tenth of a second', () => {
    for (const pose of ['palm', 'point', 'two'] as const) {
      const r = new Rig().hand({ pose }, 3)
      expect(r.log).toEqual([])
      expect(r.hand({ pose }, 1).types()).toEqual(['engage'])
    }
  })
  it('takes the hand that makes a sign, not the one that rests', () => {
    const rest = synthHand({ pose: 'fist', x: 1.1, y: 0.8 })
    const sign = synthHand({ pose: 'point', x: 0.5, y: 0.5 })
    const air = new AirEngine(cfg)
    const log = Array.from({ length: 8 }, (_, i) => air.frame({ t: i * 33, latency: 1, fps: 30, light: 0.5, hands: [rest, sign].map((points) => ({ score: 0.9, right: true, points })) }, i * 33)).flat()
    expect(log.map((e) => e.type)).toContain('engage')
  })
  it('does nothing for a hand that comes into view already closed', () => {
    expect(new Rig().hand({ pose: 'point', pinch: 'index' }, 40).hand({ pose: 'fist' }, 40).log).toEqual([])
  })
  it('waits for an open palm when that is wanted', () => {
    const r = new Rig()
    r.air.configure({ ...cfg, palmFirst: true })
    r.hand({ pose: 'point' }, 20).hand({ pose: 'palm' }, 8)
    expect(r.log).toEqual([])
    r.hand({ pose: 'palm' }, 8)
    expect(r.types()).toEqual(['engage'])
  })
  it('leaves a thumb that rests on the middle finger alone', () => {
    const r = new Rig().engage()
    r.hand({ pose: 'point', pinch: 'middle' }, 5).hand({ pose: 'point' }, 1)
    r.none(1000).hand({ pose: 'point', pinch: 'middle' }, 30)
    expect(r.types()).toEqual(['down:right', 'up:right'])
  })
  it('disengages after two seconds without a hand', () => {
    const r = new Rig().engage()
    r.none(1900)
    expect(r.air.state.engaged).toBe(true)
    r.none(200)
    expect(r.types()).toEqual(['disengage'])
  })
  it('clicks once per pinch and does not flicker between the thresholds', () => {
    const r = new Rig().engage()
    r.hand({ pose: 'point' }, 5).hand({ pose: 'point', pinch: 'index', gap: 0.2 }, 3)
    r.hand({ pose: 'point', pinch: 'index' }, 10, (i) => ({ gap: i % 2 ? 0.3 : 0.38 }))
    expect(r.types()).toEqual(['down:left'])
    r.hand({ pose: 'point' }, 3)
    expect(r.types()).toEqual(['down:left', 'up:left'])
  })
  it('works at any distance from the camera', () => {
    for (const scale of [0.06, 0.15, 0.35]) {
      const r = new Rig()
      r.hand({ pose: 'palm', scale }, 16).hand({ pose: 'point', scale }, 3).hand({ pose: 'point', pinch: 'index', scale }, 3).hand({ pose: 'point', scale }, 3)
      expect(r.types()).toEqual(['engage', 'down:left', 'up:left'])
    }
  })
  it('keeps the cursor still while a pinch begins, then drags', () => {
    const r = new Rig().engage()
    r.hand({ pose: 'point' }, 8)
    r.log = []
    r.hand({ pose: 'point', pinch: 'index' }, 3)
    expect(r.log.some((e) => e.type === 'move')).toBe(false)
    r.hand({ pose: 'point', pinch: 'index' }, 15, (i) => ({ x: 0.8 + i * 0.01 }))
    const dx = r.log.reduce((n, e) => n + (e.type === 'move' ? e.dx : 0), 0)
    expect(dx).toBeGreaterThan(50)
    r.hand({ pose: 'point', x: 0.95 }, 2)
    expect(r.types()).toEqual(['down:left', 'up:left'])
  })
  it('right clicks with the middle finger', () => {
    const r = new Rig().engage()
    r.hand({ pose: 'point' }, 3).hand({ pose: 'point', pinch: 'middle' }, 3).hand({ pose: 'point' }, 3)
    expect(r.types()).toEqual(['down:right', 'up:right'])
  })
  it('releases a held drag when the hand or the camera disappears', () => {
    const r = new Rig().engage()
    r.hand({ pose: 'point', pinch: 'index' }, 5).none(300)
    expect(r.types()).toEqual(['down:left', 'up:left'])
    const q = new Rig().engage()
    q.hand({ pose: 'point', pinch: 'index' }, 5)
    expect(q.air.reset().map((e) => e.type)).toEqual(['up', 'disengage'])
  })
  it('moves faster per distance when the hand moves faster', () => {
    const travel = (frames: number) => {
      const r = new Rig().engage()
      r.hand({ pose: 'point', x: 0.6 }, 6)
      r.log = []
      r.hand({ pose: 'point' }, frames + 20, (i) => ({ x: 0.6 + 0.3 * Math.min(1, i / frames) }))
      return r.log.reduce((n, e) => n + (e.type === 'move' ? e.dx : 0), 0)
    }
    expect(travel(6)).toBeGreaterThan(travel(60) * 1.8)
  })
  it('scrolls with momentum, and not while writing', () => {
    const go = (suppress: boolean) => {
      const r = new Rig().engage()
      r.air.suppressScroll = suppress
      r.hand({ pose: 'two' }, 10, (i) => ({ y: 0.6 - i * 0.015 }))
      const before = r.log.filter((e) => e.type === 'scroll').length
      r.hand({ pose: 'fist' }, 1).hand({ pose: 'two', y: 0.45 }, 0)
      return { before, r }
    }
    expect(go(false).before).toBeGreaterThan(3)
    expect(go(true).before).toBe(0)
    const r = new Rig().engage()
    r.hand({ pose: 'two' }, 10, (i) => ({ y: 0.6 - i * 0.015 })).hand({ pose: 'point', y: 0.45 }, 1)
    r.log = []
    r.none(150)
    expect(r.types()).toContain('scroll')
  })
  it('swipes in four directions', () => {
    for (const [dx, dy, action] of [[-1, 0, 'previousApp'], [1, 0, 'nextApp'], [0, -1, 'pageDown'], [0, 1, 'pageUp']] as const) {
      const r = new Rig().engage()
      r.hand({ pose: 'palm' }, 12).hand({ pose: 'palm' }, 14, (i) => ({ x: 0.8 + dx * Math.min(i, 8) * 0.045, y: 0.6 + dy * Math.min(i, 8) * 0.04 }))
      expect(r.log.filter((e) => e.type === 'swipe')).toEqual([{ type: 'swipe', action }])
    }
  })
  it('clicks, swipes and opens the wheel with seven or ten pictures a second too', () => {
    for (const step of [100, 140]) {
      const n = (ms: number) => Math.ceil(ms / step)
      const r = new Rig(step).hand({ pose: 'palm' }, n(700))
      expect(r.types()).toEqual(['engage'])
      r.hand({ pose: 'point' }, n(400)).hand({ pose: 'point', pinch: 'index' }, 2).hand({ pose: 'point' }, 2)
      expect(r.types()).toEqual(['engage', 'down:left', 'up:left'])
      const f = new Rig(step).hand({ pose: 'palm' }, n(700)).hand({ pose: 'fist' }, n(500))
      expect(f.types()).toEqual(['engage', 'wheelOpen'])
      const s = new Rig(step).hand({ pose: 'palm' }, n(900)).hand({ pose: 'palm' }, n(600), (i) => ({ x: 0.8 - Math.min(1, ((i + 1) * step) / 300) * 0.4 }))
      expect(s.log.filter((e) => e.type === 'swipe')).toEqual([{ type: 'swipe', action: 'previousApp' }])
    }
  })
  it('holds a drag through one late picture at a low rate, and lets go soon after', () => {
    const r = new Rig(180).hand({ pose: 'palm' }, 5).hand({ pose: 'point' }, 3).hand({ pose: 'point', pinch: 'index' }, 3)
    r.none(230)
    expect(r.types()).toEqual(['engage', 'down:left'])
    r.none(250)
    expect(r.types()).toEqual(['engage', 'down:left', 'up:left'])
  })
  it('stretches a limit only for a pace, not for one late picture', () => {
    expect(limitAt(120, [0, 33, 66, 99, 132])).toBe(120)
    expect(limitAt(120, [0, 33, 66, 266, 299])).toBe(120)
    expect(limitAt(120, [0, 100, 200, 300])).toBeCloseTo(220)
    expect(limitAt(120, [0, 390, 780, 1170])).toBeCloseTo(440)
    expect(limitAt(120, [0, 900, 1800, 2700])).toBe(120)
  })
  it('freezes with a fist', () => {
    const r = new Rig()
    r.air.configure({ ...cfg, mapping: { ...cfg.mapping, fist: 'freeze' } })
    r.engage().hand({ pose: 'fist' }, 10, (i) => ({ x: 0.8 + i * 0.02 }))
    expect(r.log).toEqual([])
    expect(r.air.state.frozen).toBe(true)
  })
  it('opens the wheel with the little finger and runs the chosen action', () => {
    const r = new Rig().engage()
    r.hand({ pose: 'point' }, 3).hand({ pose: 'point', pinch: 'pinky' }, 3).hand({ pose: 'point', pinch: 'pinky' }, 10, (i) => ({ y: 0.6 - i * 0.01 })).hand({ pose: 'point', y: 0.5 }, 3)
    expect(r.types()).toEqual(['wheelOpen', 'wheelMove', 'wheelRun'])
    expect(r.log.find((e) => e.type === 'wheelRun')).toEqual({ type: 'wheelRun', index: 0 })
    expect(wheelIndex({ x: 1, y: 0.4 })).toBe(2)
    expect(wheelIndex({ x: 0.1, y: 0 })).toBeNull()
  })
  it('opens the wheel with a fist and runs the action when the hand opens', () => {
    const r = new Rig().engage()
    r.hand({ pose: 'fist' }, 8).hand({ pose: 'fist' }, 10, (i) => ({ y: 0.6 - i * 0.01 })).hand({ pose: 'palm', y: 0.5 }, 8)
    expect(r.types()).toEqual(['wheelOpen', 'wheelMove', 'wheelRun'])
    expect(r.log.find((e) => e.type === 'wheelRun')).toEqual({ type: 'wheelRun', index: 0 })
  })
  it('keeps the wheel open when single frames are misread', () => {
    const r = new Rig().engage()
    r.hand({ pose: 'fist' }, 8)
    for (let i = 0; i < 6; i++) r.hand({ pose: 'point' }, 1).hand({ pose: 'fist' }, 4)
    expect(r.types()).toEqual(['wheelOpen'])
  })
  it('does not open the wheel for a short fist', () => {
    const r = new Rig().engage()
    r.hand({ pose: 'fist' }, 3).hand({ pose: 'palm' }, 10)
    expect(r.types()).toEqual([])
  })
  it('ignores hands far from the calibrated face', () => {
    const r = new Rig()
    for (let i = 0; i < 30; i++) {
      r.t += 33
      r.log.push(...r.air.frame({ t: r.t, latency: 0, fps: 30, light: 0.5, face: { ...synthFace(), x: 0.2, size: 0.12 }, hands: [{ score: 1, right: true, points: synthHand({ pose: 'palm', x: 1.5 }) }] }, r.t))
    }
    expect(r.log).toEqual([])
  })
  it('ignores them too when the hands come without the face', () => {
    const far = { t: 0, latency: 0, fps: 30, light: 0.5, hands: [{ score: 1, right: true, points: synthHand({ pose: 'palm', x: 1.5 }) }] }
    expect(ownHands(far)).toHaveLength(1)
    expect(ownHands({ ...far, user: { x: 0.2, y: 0.4, size: 0.12 } })).toEqual([])
    expect(ownHands({ ...far, user: { x: 1.4, y: 0.4, size: 0.12 } })).toHaveLength(1)
  })
  it('reads the basic hand shapes', () => {
    expect(handShape(synthHand({ pose: 'palm' }))).toMatchObject({ palmOpen: true, fist: false, scrollPose: false })
    expect(handShape(synthHand({ pose: 'fist' }))).toMatchObject({ palmOpen: false, fist: true })
    expect(handShape(synthHand({ pose: 'two' }))).toMatchObject({ scrollPose: true, palmOpen: false })
  })
})

describe('gaze', () => {
  const left = { x: 0, y: 0, width: 1536, height: 960 }
  const right = { x: 1536, y: 0, width: 1536, height: 960 }
  const make = (seed: number, second = false) => {
    const r = rng(seed)
    const rows = (x: number, y: number) => Array.from({ length: 16 }, () => gazeFeatures(x, y, r))
    const display = (id: string, rect: typeof left) => {
      const spot = (x: number, y: number) => ({ target: { x: rect.x + x * 1536, y: y * 960 }, rows: rows(rect.x / 1536 + x, y) })
      return buildSurface({ id, kind: 'display', name: id, rect, pxPerCm: 50 }, [0.08, 0.5, 0.92].flatMap((y) => [0.08, 0.5, 0.92].map((x) => spot(x, y))), [spot(0.3, 0.3), spot(0.7, 0.3), spot(0.5, 0.6), spot(0.25, 0.75), spot(0.8, 0.8)])
    }
    const corner = (x: number, y: number) => ({ target: { x: x * 21, y: y * 30 }, rows: rows(0.5 + (x - 0.5) * 0.3, 1.9 + (y - 0.5) * 0.3) })
    const paper = buildSurface({ id: 'paper', kind: 'paper', name: 'Paper', rect: { x: 0, y: 0, width: 21, height: 30 }, pxPerCm: 1 }, [corner(0, 0), corner(1, 0), corner(0.5, 0.5), corner(1, 1), corner(0, 1)], [])
    return { r, profile: { id: 'a', name: '', createdAt: 0, displays: '', surfaces: [display('left', left), ...(second ? [display('right', right)] : []), paper] } }
  }
  it('solves linear systems', () => {
    expect(solve([[2, 1], [1, 3]], [[5], [10]]).map((r) => Math.round(r[0]!))).toEqual([1, 3])
  })
  it('finds the gaze point and reports the real error', () => {
    const { profile, r } = make(5)
    expect(profile.surfaces[0]!.errorCm).toBeLessThan(2.5)
    expect(profile.surfaces[1]!.errorCm).toBeGreaterThan(0)
    const { point } = new GazeModel(profile).at(gazeFeatures(0.25, 0.7, r))
    expect(Math.abs(point.x - 384)).toBeLessThan(150)
    expect(Math.abs(point.y - 672)).toBeLessThan(150)
  })
  it('tells two displays, the paper and the room apart', () => {
    const { profile, r } = make(7, true)
    const m = new GazeModel(profile)
    const on = (x: number, y: number) => m.at(gazeFeatures(x, y, r)).surface?.id ?? null
    expect([on(0.5, 0.5), on(0.1, 0.9), on(1.4, 0.5), on(1.9, 0.2), on(0.5, 1.9), on(-1.6, -0.5)]).toEqual(['left', 'left', 'right', 'right', 'paper', null])
    expect(m.at(gazeFeatures(1.5, 0.5, r)).point.x).toBeGreaterThan(1536 + 500)
  })
  it('survives a blink during calibration', () => {
    const { r } = make(1)
    const rows = Array.from({ length: 16 }, (_, i) => (i === 4 ? new Array<number>(GAZE_FEATURES).fill(9) : gazeFeatures(0.5, 0.5, r)))
    expect(robustMean(rows).every((v) => Math.abs(v) < 1)).toBe(true)
  })
  it('refuses a calibration in which the eyes were hardly seen', () => {
    const spots = Array.from({ length: 9 }, (_, i) => ({ target: { x: i, y: i }, rows: i < 5 ? [gazeFeatures(0.5, 0.5), gazeFeatures(0.5, 0.5), gazeFeatures(0.5, 0.5)] : [] }))
    expect(() => buildSurface({ id: 'a', kind: 'display', name: 'a', rect: left, pxPerCm: 50 }, spots, [])).toThrow('not visible')
  })
  it('learns from clicks, rejects outliers and notices drift', () => {
    const { profile, r } = make(11)
    const m = new GazeModel(profile)
    expect(m.learn(gazeFeatures(0.5, 0.5, r), { x: 768, y: 480 })?.used).toBe(true)
    expect(m.learn(gazeFeatures(0.1, 0.1, r), { x: 1400, y: 900 })?.used).toBe(false)
    expect(m.learn(gazeFeatures(0.1, 0.1, r), { x: 9000, y: 900 })).toBeNull()
    const w = new DriftWatch()
    for (let i = 0; i < 12; i++) w.add(1)
    expect(w.needsTouchUp(1)).toBe(false)
    for (let i = 0; i < 20; i++) w.add(6)
    expect(w.needsTouchUp(1)).toBe(true)
  })
  it('learns from clicks which display a new way of sitting belongs to', () => {
    const { profile, r } = make(13, true)
    const m = new GazeModel(profile)
    // Another posture: the head sits elsewhere and is turned less, so the second display looks like the first.
    const sat = (x: number, y: number) => gazeFeatures(x, y, r).map((v, i) => (i === 8 ? v * 0.4 : i === 12 ? v - 0.35 : v))
    const at = () => Array.from({ length: 10 }, (_, i) => m.at(sat(1.25 + i * 0.05, 0.5)).surface?.id).filter((id) => id === 'right').length
    const before = at()
    for (let i = 0; i < 20; i++) m.learn(sat(1.2 + (i % 5) * 0.15, 0.3 + (i % 3) * 0.2), { x: 1536 * (1.2 + (i % 5) * 0.15), y: 960 * (0.3 + (i % 3) * 0.2) })
    expect(at()).toBeGreaterThanOrEqual(Math.max(before, 9))
    expect(m.at(gazeFeatures(0.4, 0.5, r)).surface?.id).toBe('left')
  })
  it('rests while the eyes rest and jumps when they jump', () => {
    const s = new Steady()
    const r = rng(2)
    let p = { x: 0, y: 0 }
    const seen: number[] = []
    for (let i = 0; i < 40; i++) seen.push((p = s.add({ x: 500 + (r() - 0.5) * 100, y: 500 }, 50)).x)
    expect(Math.max(...seen.slice(15)) - Math.min(...seen.slice(15))).toBeLessThan(35)
    for (let i = 0; i < 3; i++) p = s.add({ x: 1200, y: 500 }, 50)
    expect(p.x).toBeGreaterThan(1150)
  })
})

describe('silent commands', () => {
  const ids = DEFAULT_COMMANDS.slice(0, 6).map((c) => c.id)
  const r = rng(42)
  const templates = ids.flatMap((id) => Array.from({ length: 8 }, () => ({ command: id, frames: prepare(lipFrames(id, r))! })))
  const rec = new LipRecognizer(templates)
  it('recognizes trained commands at different speeds', () => {
    let ok = 0
    for (const id of ids) for (let i = 0; i < 5; i++) if (rec.recognize(lipFrames(id, r, 0.8 + r() * 0.4))?.command === id) ok++
    expect(ok).toBeGreaterThanOrEqual(26)
  })
  it('rejects words it never learned and a still mouth', () => {
    let wrong = 0
    for (let i = 0; i < 20; i++) if (rec.recognize(lipFrames(`unknown-${i}`, r))) wrong++
    expect(wrong).toBeLessThanOrEqual(1)
    expect(rec.recognize(Array.from({ length: 30 }, () => new Array<number>(30).fill(0.1)))).toBeNull()
  })
  it('reports accuracy per command and warns about look-alikes', () => {
    expect(rec.evaluate().every((e) => e.accuracy >= 0.75)).toBe(true)
    expect(rec.similarPairs()).toEqual([])
    const twin = Array.from({ length: 8 }, () => ({ command: 'twin', frames: prepare(lipFrames(ids[0]!, r))! }))
    expect(new LipRecognizer([...templates, ...twin]).similarPairs()).toEqual([[ids[0], 'twin']])
  })
})
