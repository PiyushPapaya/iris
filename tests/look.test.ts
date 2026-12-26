import { describe, expect, it } from 'vitest'
import names from '../assets/models/things_fine.json'
import { buildSurface, GazeModel, hasRay, type GazeProfile, type Spot } from '../src/engine/gaze'
import { gazeFeatures } from '../src/engine/synth'
import { rayOf } from '../src/renderer/vision/features'
import { Calm, cutOf, joints, same, type Joint } from '../src/renderer/vision/fine'
import { faceCut } from '../src/renderer/vision/look'
import { namesOf, read, WORDS } from '../src/renderer/vision/spot'

const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
const PX = 40
/** A display 60 cm wide whose upper edge lies at the camera. */
const rect = { x: 0, y: 0, width: 60 * PX, height: 34 * PX }

/** MediaPipe's column-major head pose for a head at x, y, z (cm) that is turned by `yaw`. */
const pose = (x: number, y: number, z: number, yaw: number) => [Math.cos(yaw), 0, -Math.sin(yaw), 0, 0, 1, 0, 0, Math.sin(yaw), 0, Math.cos(yaw), 0, x, y, -z, 1]
/** Somebody at this place looks at this point of the display. The camera picture is not mirrored. */
function look(target: { x: number; y: number }, head: { x: number; y: number; z: number; yaw: number }, r: () => number): number[] {
  const [sx, sy] = [30 - target.x / PX, -target.y / PX]
  const n = () => (r() - 0.5) * 0.02
  // The network measures from the line between the face and the camera, so a look into the camera is always 0.
  const from = (at: number, h: number) => Math.atan2(at - h, head.z) + Math.atan2(h, head.z) + n()
  const ray = rayOf([from(sy, head.y), from(sx, head.x)], pose(head.x, head.y, head.z, head.yaw))
  // The picture features only know the way of sitting from the calibration.
  return [...gazeFeatures(target.x / rect.width + head.x / 20, target.y / rect.height, r), ...ray]
}
const still = { x: 0, y: -5, z: 55, yaw: 0 }
const spot = (x: number, y: number, r: () => number, of = rect): Spot => {
  const target = { x: of.x + x * of.width, y: of.y + y * of.height }
  return { target, rows: Array.from({ length: 12 }, () => look(target, still, r)) }
}
const GRID = [0.05, 0.5, 0.95].flatMap((x) => [0.06, 0.5, 0.94].map((y) => [x, y] as const))
const profile = (r: () => number): GazeProfile => {
  const half = (id: string, x: number) => {
    const of = { ...rect, x, width: rect.width / 2 }
    return buildSurface({ id, kind: 'display', name: id, rect: of, pxPerCm: PX }, GRID.map(([a, b]) => spot(a, b, r, of)), [])
  }
  return { id: 'g', name: '', createdAt: 0, displays: '', surfaces: [half('left', 0), half('right', rect.width / 2)] }
}

describe('line of sight', () => {
  it('stays right when the head moves and turns after the calibration', () => {
    const r = rng(3)
    const model = new GazeModel(profile(r))
    expect(model.rays).toBe(true)
    const old = new GazeModel(model.profile, false)
    const errs = { ray: 0, old: 0, right: 0 }
    const N = 60
    for (let i = 0; i < N; i++) {
      const target = { x: (0.05 + r() * 0.9) * rect.width, y: (0.1 + r() * 0.8) * rect.height }
      const f = look(target, { x: (r() - 0.5) * 20, y: -5 + (r() - 0.5) * 6, z: 55 + (r() - 0.5) * 14, yaw: (r() - 0.5) * 0.7 }, r)
      const off = (m: GazeModel) => { const p = m.at(f).point; return Math.hypot(p.x - target.x, p.y - target.y) / PX / N }
      errs.ray += off(model)
      errs.old += off(old)
      if (model.at(f).surface?.id === (target.x < rect.width / 2 ? 'left' : 'right')) errs.right++
    }
    expect(errs.ray).toBeLessThan(4)
    expect(errs.ray).toBeLessThan(errs.old / 2)
    expect(errs.right / N).toBeGreaterThan(0.85)
  })

  it('knows the display and the place with the head turned far to the side, also beside a phone from before', () => {
    const p = profile(rng(3))
    p.surfaces.push({ ...structuredClone(p.surfaces[1]!), id: 'phone', kind: 'phone', samples: p.surfaces[1]!.samples.map((s) => ({ ...s, f: s.f.slice(0, 28) })) })
    const m = new GazeModel(p)
    expect(m.rays).toBe(true)
    for (const yaw of [-1.5, -1, 1, 1.5]) for (const [x, side] of [[0.2, 'left'], [0.8, 'right']] as const) {
      const target = { x: x * rect.width, y: 0.5 * rect.height }
      const { surface, point } = m.at(look(target, { ...still, yaw }, rng(5)))
      expect(surface?.id).toBe(side)
      expect(Math.hypot(point.x - target.x, point.y - target.y) / PX).toBeLessThan(5)
    }
  })

  it('uses the picture features when one display was set up without a line of sight', () => {
    const p = profile(rng(3))
    p.surfaces[1]!.samples = p.surfaces[1]!.samples.map((s) => ({ ...s, f: s.f.slice(0, 28) }))
    const m = new GazeModel(p)
    expect(m.rays).toBe(false)
    expect(hasRay(p.surfaces[0]!.samples[0]!.f)).toBe(true)
    expect(m.at(look({ x: 0.25 * rect.width, y: 0.5 * rect.height }, still, rng(5))).surface?.id).toBe('left')
  })

  it('learns from clicks that are all off by the same way, not from single ones', () => {
    const r = rng(9)
    const click = (m: GazeModel, wrong: number) => {
      const target = { x: (0.1 + r() * 0.3) * rect.width, y: (0.3 + r() * 0.4) * rect.height }
      return m.learn(look({ x: target.x + wrong * PX, y: target.y }, still, r), target)!
    }
    const moved = new GazeModel(profile(r))
    const first = [6, 6, 6, 6].map((w) => click(moved, w))
    expect(first.map((x) => x.used)).toEqual([false, false, false, true])
    expect(click(moved, 6).errorCm).toBeLessThan(first[0]!.errorCm - 1)
    const careless = new GazeModel(profile(r))
    expect([6, -6, 7, -7, 6, -6].some((w) => click(careless, w).used)).toBe(false)
  })

  it('drops clicks that make it worse and keeps clicks that help', () => {
    const clicks = (wrong: number) => {
      const r = rng(7)
      const p = profile(r)
      p.surfaces[0]!.clicks = Array.from({ length: 40 }, (_, i) => {
        const target = { x: (0.05 + r() * 0.4) * rect.width, y: (0.1 + r() * 0.8) * rect.height }
        const f = look(target, still, r)
        // The older half belongs to somebody whose eyes were elsewhere.
        return { f, target: i < 20 ? { x: target.x + wrong * PX, y: target.y } : target }
      })
      const m = new GazeModel(p)
      return [m.audit(), p.surfaces[0]!.clicks.length]
    }
    expect(clicks(8)).toEqual([true, 20])
    expect(clicks(0)).toEqual([false, 40])
  })
})

describe('cut-outs for the fine networks', () => {
  it('finds a joint again at its place in the picture, also of a tilted hand', () => {
    const hand = Array.from({ length: 21 }, (_, i) => [300 + i * 7, 420 - i * 9] as const)
    const c = cutOf(hand)
    const row = (axis: 0 | 1) => {
      const out = new Float32Array(21 * 512)
      hand.forEach(([x, y], j) => {
        const [u, v] = [x * c.cos + y * c.sin, y * c.cos - x * c.sin]
        const at = ((axis ? v - c.y : u - c.x) * c.zoom + 128) * 2
        for (let i = 0; i < 512; i++) out[j * 512 + i] = 0.8 * Math.exp(-((i - at) ** 2) / 8)
      })
      return out
    }
    joints(row(0), row(1), c).forEach(([x, y, sure], i) => {
      expect(Math.hypot(x - hand[i]![0], y - hand[i]![1])).toBeLessThan(0.3)
      expect(sure).toBeGreaterThan(0.75)
    })
  })

  it('cuts the face larger when it is closer', () => {
    const l = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.4 }))
    const at = (z: number) => faceCut(l, pose(0, 0, z, 0), 1280, 720)
    expect(at(50)).toMatchObject({ x: 640, y: 288 })
    expect(at(100).zoom / at(50).zoom).toBeCloseTo(2)
  })
})

describe('calm hand points', () => {
  const rough = Array.from({ length: 21 }, (_, i) => [100 + (i % 5) * 20, 300 - i * 8] as const)
  const exact = (dx: number, tip = 0, sure = 0.9): Joint[] => rough.map(([x, y], i) => [x + 3 + dx + (i === 8 ? tip : 0), y, i === 8 ? sure : 0.9])

  it('puts the last correction on every second picture', () => {
    const c = new Calm()
    expect(c.guess(rough, 0)).toBeNull()
    c.add(exact(0), 0, rough)
    const moved = rough.map(([x, y]) => [x + 10, y] as const)
    c.guess(moved, 33)!.forEach(([x], i) => expect(x).toBeCloseTo(rough[i]![0] + 13))
    expect(c.guess(moved, 66)).toBeNull()
  })

  it('follows the same hand, looks again after a quick move and lets go of a guess', () => {
    expect(same(rough, exact(5))).toBe('near')
    expect(same(rough, exact(60))).toBe('far')
    expect(same(rough, exact(400))).toBeNull()
    expect(same(rough, exact(5).map(([x, y]): Joint => [x, y, 0.2]))).toBeNull()
    expect(same(rough, exact(0).map(([x, y]): Joint => [x * 0.3, y * 0.3, 0.9]))).toBeNull()
  })

  it('holds a hidden fingertip back but not a clear one', () => {
    for (const [sure, most] of [[0.1, 9], [0.9, 21]] as const) {
      const c = new Calm()
      c.add(exact(0, 0, sure), 0, rough)
      const tip = c.add(exact(0, 20, sure), 33, rough)[8]!
      expect(tip[0] - rough[8]![0] - 3).toBeLessThan(most)
      if (sure > 0.5) expect(tip[0] - rough[8]![0] - 3).toBeCloseTo(20)
    }
  })
})

describe('things in the picture', () => {
  const NAMES = 366
  const kinds = namesOf({ 1: 'Person', 51: 'Couch', 62: 'Cell Phone', 244: 'Tablet', 282: 'Notepaper', 317: ' Calculator' })
  const area = { x: 100, y: 50, w: 640, h: 360 }
  const answer = (...found: [name: number, p: number, box: number[]][]) => {
    const scores = new Float32Array(found.length * NAMES).fill(-8)
    found.forEach(([name, p], i) => (scores[i * NAMES + name] = Math.log(p / (1 - p))))
    return read(scores, found.flatMap((f) => f[2]), NAMES, area, kinds)
  }
  it('names what lies there, in pixels of the whole picture', () => {
    const [phone, paper, ...rest] = answer([62, 0.9, [0.5, 0.5, 0.1, 0.2]], [282, 0.6, [0.2, 0.8, 0.2, 0.2]], [1, 0.99, [0.5, 0.5, 1, 1]], [62, 0.1, [0.9, 0.9, 0.1, 0.1]])
    expect(phone).toMatchObject({ kind: 'phone', x: 388, y: 194, w: 64, h: 72 })
    expect(paper!.kind).toBe('paper')
    expect(rest).toEqual([])
  })
  it('keeps things for Guard and things that are only shown apart, but a calculator is no phone', () => {
    expect(answer([62, 0.5, [0.5, 0.5, 0.3, 0.4]], [51, 0.9, [0.5, 0.5, 0.31, 0.4]]).map((x) => x.kind).sort()).toEqual(['couch', 'phone'])
    expect(answer([62, 0.5, [0.5, 0.5, 0.3, 0.4]], [317, 0.7, [0.5, 0.5, 0.31, 0.4]]).map((x) => x.kind)).toEqual(['calculator'])
  })
  it('knows every word it asks the network for', () => {
    expect(Object.values(names).length).toBe(NAMES)
    const known = new Set(Object.values(names).map((x) => x.trim()))
    expect(Object.values(WORDS).flat().filter((w) => !known.has(w))).toEqual([])
  })
  it('gives one place one name, tablet or phone', () => {
    expect(answer([62, 0.5, [0.5, 0.5, 0.3, 0.4]], [244, 0.7, [0.5, 0.51, 0.31, 0.4]]).map((x) => x.kind)).toEqual(['tablet'])
  })
})
