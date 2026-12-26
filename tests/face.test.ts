import { describe, expect, it } from 'vitest'
import { FaceSigns, ownFace, type FaceRow, type OwnFace } from '../src/engine/face'
import { lesson } from '../src/engine/lesson'
import { synthFace } from '../src/engine/synth'
import { Teacher } from '../src/main/air/teach'
import { emptyLive, type Core } from '../src/main/core'
import type { Store } from '../src/main/store'
import { defaultSettings, FACE_SIGNS, type FaceSign } from '../src/shared/settings'
import type { VisionFrame } from '../src/shared/signals'
import type { TeachView, Trained } from '../src/shared/state'

interface Look { brows?: number; left?: number; right?: number; lids?: number; jaw?: number; smile?: number; up?: number; pitch?: number }
const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
const random = rng(7)
const REST: FaceRow = [0.12, 0.2, 0.17, 0.15, 0.14, 0.03]
const face = (l: Look = {}) => {
  const n = () => (random() - 0.5) * 0.03
  const f = synthFace()
  f.gaze[9] = (l.pitch ?? 0) + n() / 3
  return { ...f, jawOpen: REST[5] + (l.jaw ?? 0) + n(), signs: { brows: [REST[0] + (l.brows ?? 0) + n(), REST[1] + (l.left ?? l.brows ?? 0) + n(), REST[2] + (l.right ?? l.brows ?? 0) + n()] as [number, number, number], lids: [REST[3] + (l.lids ?? 0) + n(), REST[4] + (l.lids ?? 0) + n()] as [number, number], smile: l.smile ?? 0.02, up: l.up ?? 0.05 } }
}
const mine: OwnFace = ownFace(Array.from({ length: 200 }, () => { const f = face(); return [...f.signs.brows, ...f.signs.lids, f.jawOpen] }))
/** A smooth way from 0 to 1 and back: `rise` ms up, held, `fall` ms down. */
const bump = (t: number, from: number, rise: number, held: number, fall = rise) => Math.max(0, Math.min(1, (t - from) / rise, (from + rise + held + fall - t) / fall))
const run = (ms: number, look: (t: number) => Look, wanted: readonly FaceSign[] = FACE_SIGNS, step = 50) => {
  const e = new FaceSigns(mine)
  const out: FaceSign[] = []
  for (let t = 0; t < ms; t += step) {
    const id = e.frame(face(look(t)), t, new Set(wanted))
    if (id) out.push(id)
  }
  return out
}

describe('signs of the face', () => {
  it('reads each one, once', () => {
    for (const step of [33, 50, 80]) {
      expect(run(4000, (t) => ({ brows: 0.6 * bump(t, 1000, 150, 900) }), FACE_SIGNS, step), `${step} ms`).toEqual(['browsUp'])
      expect(run(4000, (t) => ({ brows: 0.6 * Math.max(bump(t, 1000, 120, 120), bump(t, 1600, 120, 120)) }), FACE_SIGNS, step)).toEqual(['browsTwice'])
      expect(run(4000, (t) => ({ jaw: 0.6 * bump(t, 1000, 200, 1100) }), FACE_SIGNS, step)).toEqual(['mouthOpen'])
      expect(run(4000, (t) => ({ lids: 0.65 * bump(t, 1000, 120, 1100) }), FACE_SIGNS, step)).toEqual(['longBlink'])
    }
  })
  it('counts from the resting face, not from a fixed number', () => {
    // Brows that are high by nature are no sign, and a small raise of a calm face is one.
    const calm = ownFace([REST], { brows: [[0.3, 0.42, 0.4, 0.15, 0.14, 0.03]] })
    const e = new FaceSigns(calm)
    let got: FaceSign | null = null
    for (let t = 0; t < 2000; t += 50) got ??= e.frame(face({ brows: 0.2 * bump(t, 500, 150, 900) }), t, new Set(FACE_SIGNS))
    expect(got).toBe('browsUp')
  })
  it('needs both brows', () => {
    expect(run(4000, (t) => ({ brows: 0.3 * bump(t, 1000, 150, 900), left: 0.7 * bump(t, 1000, 150, 900), right: 0 }))).toEqual([])
  })
  it('has a pause, and only looks for what was chosen', () => {
    const again = (t: number) => ({ brows: 0.6 * Math.max(bump(t, 1000, 150, 700), bump(t, 2200, 150, 700)) })
    expect(run(6000, again)).toEqual(['browsUp'])
    expect(run(4000, (t) => ({ brows: 0.6 * bump(t, 1000, 150, 900) }), ['mouthOpen'])).toEqual([])
  })
  it('does not take a normal blink for a long one, nor a nap', () => {
    expect(run(20_000, (t) => ({ lids: 0.65 * bump(t % 3000, 1000, 80, 120) }))).toEqual([])
    expect(run(8000, (t) => ({ lids: 0.65 * bump(t, 1000, 120, 5000) }))).toEqual([])
  })
})

describe('ten minutes of everything else', () => {
  const MIN = 10 * 60_000
  it('talking', () => {
    // Syllables four times per second, sentences with pauses, and brows that go along with some words.
    const said = (t: number): Look => {
      const on = t % 7000 < 5200 ? 1 : 0
      return { jaw: on * 0.35 * Math.max(0, Math.sin(t / 80) * 0.6 + Math.sin(t / 53) * 0.5), brows: on * 0.45 * bump(t % 5600, 2000, 200, 500), smile: 0.1 }
    }
    expect(run(MIN, said).length).toBeLessThanOrEqual(1)
  })
  it('laughing', () => {
    expect(run(MIN, (t) => { const u = bump(t % 9000, 2000, 300, 2500); return { smile: 0.8 * u, jaw: 0.55 * u, lids: 0.45 * u, brows: 0.4 * bump(t % 9000, 2100, 300, 1500) } }).length).toBeLessThanOrEqual(1)
  })
  it('yawning', () => {
    expect(run(MIN, (t) => { const u = bump(t % 12_000, 2000, 1300, 2200); return { jaw: 0.85 * u, lids: 0.6 * bump(t % 12_000, 3300, 400, 1500), brows: 0.35 * u } }).length).toBeLessThanOrEqual(1)
  })
  it('looking up and around', () => {
    expect(run(MIN, (t) => { const u = bump(t % 8000, 2000, 250, 1800); return { pitch: -0.4 * u, up: 0.6 * u, brows: 0.55 * u } }).length).toBeLessThanOrEqual(1)
    // Only the eyes go up.
    expect(run(MIN, (t) => { const u = bump(t % 8000, 2000, 120, 1800); return { up: 0.65 * u, brows: 0.5 * u } }).length).toBeLessThanOrEqual(1)
  })
})

describe('teaching the face', () => {
  const steps = lesson('face')
  /** A user whose brows go up only a little. */
  const act = (id: string, t: number): Look => {
    const u = t % 3200
    if (id === 'browsUp') return { brows: 0.3 * bump(u, 400, 150, 900) }
    if (id === 'browsTwice') return { brows: 0.3 * Math.max(bump(u, 400, 120, 120), bump(u, 950, 120, 120)) }
    if (id === 'mouthOpen') return { jaw: 0.4 * bump(u, 400, 200, 1000) }
    if (id === 'longBlink') return { lids: 0.55 * bump(u, 400, 120, 1100) }
    return id === 'others' ? { jaw: 0.3 * Math.max(0, Math.sin(t / 80)), brows: 0.2 * Math.max(0, Math.sin(t / 700)) } : {}
  }
  const teach = (does: (id: string, t: number) => Look) => {
    let clock = 0
    let saved: OwnFace | null = null
    const log: Trained[] = []
    const core = { settings: defaultSettings(), state: { teach: null as TeachView | null, trained: [] }, live: emptyLive(), now: () => clock, changed: () => {} } as unknown as Core
    const none = () => []
    const store = { hands: none, motions: none, habits: none, face: () => saved, saveFace: (f: OwnFace | null) => (saved = f), addTraining: (r: Trained) => log.push(r) } as unknown as Store
    const teacher = new Teacher(core, store)
    teacher.open('face')
    for (const s of steps) {
      teacher.record()
      const start = clock + 1200
      for (const end = clock + 1200 + s.ms + 60; clock <= end; clock += 50) teacher.onFrame({ t: clock, latency: 0, fps: 20, light: 0.5, face: face(clock < start ? {} : does(s.id, clock - start)) } as VisionFrame)
    }
    return { view: core.state.teach!, saved: () => saved, log }
  }
  it('learns from the first round and measures the second', () => {
    const t = teach(act)
    expect(t.view.phase).toBe('done')
    expect(t.view.kept).toBe(true)
    expect(t.view.result!.map((r) => [r.id, r.wrong])).toEqual(FACE_SIGNS.map((id) => [id, 0]))
    for (const r of t.view.result!) expect(r.after, r.id).toBeGreaterThanOrEqual(0.9)
    expect(t.saved()!.full[1]).toBeLessThan(0.6)
    expect(t.log[0]!.kind).toBe('face')
  })
  it('keeps nothing when no sign was made', () => {
    const t = teach(() => ({}))
    expect(t.view.kept).toBe(false)
    expect(t.saved()).toBeNull()
  })
})
