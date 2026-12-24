import { describe, expect, it } from 'vitest'
import { calibrate, DriftWatch, GazeModel, solve } from '../src/engine/gaze'
import { AirEngine, handShape, wheelIndex, type AirEvent } from '../src/engine/hand'
import { LipRecognizer, prepare } from '../src/engine/lips'
import { OneEuro } from '../src/engine/oneEuro'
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
  hand(p: HandPose, frames = 1, step?: (i: number) => Partial<HandPose>): this {
    for (let i = 0; i < frames; i++) {
      this.t += 33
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
  it('does nothing until an open palm was held for 400 ms', () => {
    const r = new Rig()
    r.hand({ pose: 'point', pinch: 'index' }, 20).hand({ pose: 'palm' }, 8)
    expect(r.log).toEqual([])
    r.hand({ pose: 'palm' }, 8)
    expect(r.types()).toEqual(['engage'])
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
  it('swipes with an open hand and freezes with a fist', () => {
    const r = new Rig().engage()
    r.none(33).hand({ pose: 'palm', x: 1.2 }, 22).hand({ pose: 'palm' }, 8, (i) => ({ x: 1.2 - i * 0.05 }))
    expect(r.log.filter((e) => e.type === 'swipe')).toEqual([{ type: 'swipe', action: 'previousApp' }])
    r.log = []
    r.hand({ pose: 'fist' }, 10, (i) => ({ x: 0.8 + i * 0.02 }))
    expect(r.log).toEqual([])
    expect(r.air.state.frozen).toBe(true)
  })
  it('opens the wheel with the ring finger and runs the chosen action', () => {
    const r = new Rig().engage()
    r.hand({ pose: 'point' }, 3).hand({ pose: 'point', pinch: 'ring' }, 3).hand({ pose: 'point', pinch: 'ring' }, 10, (i) => ({ y: 0.6 - i * 0.01 })).hand({ pose: 'point', y: 0.5 }, 3)
    expect(r.types()).toEqual(['wheelOpen', 'wheelMove', 'wheelRun'])
    expect(r.log.find((e) => e.type === 'wheelRun')).toEqual({ type: 'wheelRun', index: 0 })
    expect(wheelIndex({ x: 1, y: 0.4 })).toBe(2)
    expect(wheelIndex({ x: 0.1, y: 0 })).toBeNull()
  })
  it('ignores hands far from the calibrated face', () => {
    const r = new Rig()
    for (let i = 0; i < 30; i++) {
      r.t += 33
      r.log.push(...r.air.frame({ t: r.t, latency: 0, fps: 30, light: 0.5, face: { ...synthFace(), x: 0.2, size: 0.12 }, hands: [{ score: 1, right: true, points: synthHand({ pose: 'palm', x: 1.5 }) }] }, r.t))
    }
    expect(r.log).toEqual([])
  })
  it('reads the basic hand shapes', () => {
    expect(handShape(synthHand({ pose: 'palm' }))).toMatchObject({ palmOpen: true, fist: false, scrollPose: false })
    expect(handShape(synthHand({ pose: 'fist' }))).toMatchObject({ palmOpen: false, fist: true })
    expect(handShape(synthHand({ pose: 'two' }))).toMatchObject({ scrollPose: true, palmOpen: false })
  })
})

describe('gaze', () => {
  const screen = { x: 0, y: 0, width: 1536, height: 960 }
  const make = (seed: number) => {
    const r = rng(seed)
    const rows = (x: number, y: number, n = 16) => Array.from({ length: n }, () => gazeFeatures(x, y, r))
    const dots = [0.08, 0.5, 0.92].flatMap((y) => [0.08, 0.5, 0.92].map((x) => ({ target: { x: x * 1536, y: y * 960 }, rows: rows(x, y) })))
    const validation = [[0.3, 0.3], [0.7, 0.3], [0.5, 0.6], [0.25, 0.75], [0.8, 0.8]].map(([x, y]) => ({ target: { x: x! * 1536, y: y! * 960 }, rows: rows(x!, y!) }))
    const zones = [{ zone: 'paper' as const, rows: rows(0.5, 1.9) }, { zone: 'phone' as const, rows: rows(1.8, 1.4) }]
    return { r, profile: calibrate({ id: 'a', name: 'Desk', now: 0, screen, pxPerCm: 50, dots, validation, zones }) }
  }
  it('solves linear systems', () => {
    expect(solve([[2, 1], [1, 3]], [[5], [10]]).map((r) => Math.round(r[0]!))).toEqual([1, 3])
  })
  it('finds the gaze point and reports the real error', () => {
    const { profile, r } = make(5)
    expect(profile.errorCm).toBeLessThan(2.5)
    const p = new GazeModel(profile).predict(gazeFeatures(0.25, 0.7, r))
    expect(Math.abs(p.x - 384)).toBeLessThan(150)
    expect(Math.abs(p.y - 672)).toBeLessThan(150)
  })
  it('tells the screen from the extra zones and from nowhere', () => {
    const { profile, r } = make(7)
    const m = new GazeModel(profile)
    const zone = (x: number, y: number) => {
      const f = gazeFeatures(x, y, r)
      return m.zone(f, m.predict(f))
    }
    expect([zone(0.5, 0.5), zone(0.1, 0.9), zone(0.5, 1.9), zone(1.8, 1.4), zone(-1.6, -0.5)]).toEqual(['laptop', 'laptop', 'paper', 'phone', 'none'])
  })
  it('survives a blink during calibration', () => {
    const { r } = make(1)
    const rows = Array.from({ length: 16 }, (_, i) => (i === 4 ? new Array<number>(14).fill(9) : gazeFeatures(0.5, 0.5, r)))
    expect(Math.abs(calibrateOne(rows)[0]!)).toBeLessThan(1)
  })
  it('learns from clicks, rejects outliers and notices drift', () => {
    const { profile, r } = make(11)
    const m = new GazeModel(profile)
    expect(m.learn(gazeFeatures(0.5, 0.5, r), { x: 768, y: 480 })).toBe(true)
    expect(m.learn(gazeFeatures(0.1, 0.1, r), { x: 1400, y: 900 })).toBe(false)
    const w = new DriftWatch()
    for (let i = 0; i < 12; i++) w.add(1)
    expect(w.needsTouchUp(1)).toBe(false)
    for (let i = 0; i < 20; i++) w.add(6)
    expect(w.needsTouchUp(1)).toBe(true)
  })
  function calibrateOne(rows: number[][]) {
    return rows[0]!.map((_, i) => rows.map((x) => x[i]!).sort((a, b) => a - b)[8]!)
  }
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
