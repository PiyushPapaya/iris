import type { HabitSample } from '../src/engine/habits'
import { afterEach, expect, it } from 'vitest'
import { AirEngine, handShape, handSize } from '../src/engine/hand'
import { MotionBook, motionBook, MotionDetector, setMotions, type Motion } from '../src/engine/motion'
import { netPose, setOwnHand } from '../src/engine/nets'
import { TAUGHT, type HandSample, type Taught } from '../src/engine/personal'
import { lesson } from '../src/engine/lesson'
import { synthHand } from '../src/engine/synth'
import { said, Teacher } from '../src/main/air/teach'
import type { Core } from '../src/main/core'
import type { Store } from '../src/main/store'
import { defaultSettings } from '../src/shared/settings'
import type { HandPoints } from '../src/shared/signals'

afterEach(() => {
  setOwnHand(null)
  setMotions(null)
})

/** A pinch with the little finger as a camera reports it when the fingertip is covered: the tip sits far from the thumb. */
const covered = (shift = 0): HandPoints => {
  const p = synthHand({ pose: 'point', pinch: 'pinky', x: 0.8 + shift })
  const s = handSize(p)
  for (const i of [18, 19, 20]) p[i] = [p[i]![0] + 0.5 * s, p[i]![1] + 0.35 * s, 0]
  return p
}
const show = (sign: Taught, shift: number): HandPoints =>
  sign === 'pinky' ? covered(shift) : sign === 'other' ? synthHand({ pose: 'palm', x: 0.8 + shift }).map(([x, y, z], i) => [i % 4 === 0 ? x + 0.03 : x, y + (i % 3) * 0.02, z])
  : synthHand(sign === 'index' || sign === 'middle' ? { pose: 'point', pinch: sign, x: 0.8 + shift } : { pose: sign, x: 0.8 + shift })

function rig() {
  let t = 0
  let saved: HandSample[] = []
  let moves: Motion[] = []
  const settings = defaultSettings()
  const core = { settings, state: { teach: null, handTaught: false, habitsTaught: false, trained: [] }, now: () => t, changed: () => {} } as unknown as Core
  let poses: HabitSample[] = []
  const teacher = new Teacher(core, { hands: () => saved, saveHands: (h: HandSample[]) => (saved = h), motions: () => moves, habits: () => poses, face: () => null, saveHabits: (h: HabitSample[]) => (poses = h), addTraining: () => {}, saveMotions: (m: Motion[]) => (moves = m) } as unknown as Store)
  const take = (points: (i: number) => HandPoints | null) => {
    teacher.record()
    for (let i = 0; i < 165 && core.state.teach?.phase === 'recording'; i++) {
      t += 33
      const p = points(i)
      teacher.onFrame({ t, latency: 0, fps: 30, light: 0.5, hands: p ? [{ score: 0.9, right: true, points: p }] : [] })
    }
  }
  /** `cue` counts the prompts, `at` is the time since the last one. */
  const cued = (points: (cue: number, at: number) => HandPoints | null) => {
    let [n, from] = [0, t]
    teacher.record()
    for (let i = 0; i < 3000 && core.state.teach?.phase === 'recording'; i++) {
      t += 33
      const p = points(n, t - from)
      teacher.onFrame({ t, latency: 0, fps: 30, light: 0.5, hands: p ? [{ score: 0.9, right: true, points: p }] : [] })
      if (core.state.teach?.phase === 'recording' && core.state.teach.cue > n) [n, from] = [core.state.teach.cue, t]
    }
  }
  return { core, teacher, take, cued, saved: () => saved, moves: () => moves }
}

it('learns a sign the network cannot read, and measures it on a second round', () => {
  expect(said(netPose(covered(), handSize(covered())))).not.toBe('pinky')
  const r = rig()
  r.teacher.open()
  for (let n = 0; n < TAUGHT.length * 2; n++) r.take((i) => show(TAUGHT[n % TAUGHT.length]!, (i % 20) * 0.002))
  const t = r.core.state.teach!
  expect(t.phase).toBe('done')
  expect(t.result!.find((x) => x.id === 'pinky')).toMatchObject({ before: 0, after: 1 })
  expect(t.kept).toBe(true)
  expect(r.saved().length).toBeGreaterThan(TAUGHT.length * 100)
  // And the hand engine opens the wheel with it, although the fingertips never meet in the picture.
  const air = new AirEngine(defaultSettings().air)
  let at = 0
  const run = (p: HandPoints, n: number) => Array.from({ length: n }, () => air.frame({ t: (at += 33), latency: 0, fps: 30, light: 0.5, hands: [{ score: 0.9, right: true, points: p }] }, at)).flat()
  run(synthHand({ pose: 'point' }), 10)
  expect(run(covered(), 5).map((e) => e.type)).toContain('wheelOpen')
  expect(run(synthHand({ pose: 'point' }), 3).map((e) => e.type)).toContain('wheelRun')
})
it('asks again when the hand was not visible', () => {
  const r = rig()
  r.teacher.open()
  r.take(() => null)
  expect(r.core.state.teach).toMatchObject({ step: 0, phase: 'ready' })
  expect(r.core.state.teach!.problem).toMatch(/hardly visible/)
})
it('keeps the open hand when the relaxed hand was shown just as open', () => {
  const r = rig()
  r.teacher.open()
  const open = (shift: number) => synthHand({ pose: 'palm', x: 0.8 + shift })
  for (let n = 0; n < TAUGHT.length * 2; n++) r.take((i) => (TAUGHT[n % TAUGHT.length] === 'other' ? open((i % 20) * 0.002) : show(TAUGHT[n % TAUGHT.length]!, (i % 20) * 0.002)))
  const t = r.core.state.teach!
  expect(t.kept).toBe(true)
  expect(t.result!.find((x) => x.id === 'palm')!.after).toBe(1)
  expect(handShape(open(0.01)).pose.palm).toBeGreaterThan(0.8)
})

it('leaves shapes alone that were never taught', () => {
  const p = synthHand({ pose: 'palm' })
  const before = handShape(p).pose
  const r = rig()
  r.teacher.open()
  for (let n = 0; n < TAUGHT.length * 2; n++) r.take(() => covered().map(([x, y, z]) => [x * 3, y, z + 2]))
  expect(handShape(p).pose.palm).toBeCloseTo(before.palm, 1)
})

const ACTION = { id: 'own-circle', label: 'Circle', action: { type: 'hotkey' as const, keys: 'ctrl+t' } }
/** A gesture no network knows: a fist that moves down in a bow. */
const bow = (at: number, wobble: number): HandPoints => {
  const u = Math.min(1, Math.max(0, (at - 300 - wobble * 40) / 500))
  const back = Math.min(1, Math.max(0, (at - 1100) / 500))
  const k = u * (1 - back)
  return synthHand({ pose: k > 0.15 ? 'fist' : 'point', x: 0.8 + Math.sin(k * 2.4) * (0.2 + wobble * 0.01), y: 0.5 + k * 0.25 })
}
const idle = (_: number, at: number) => synthHand({ pose: 'palm', x: 0.8 + Math.sin(at / 900) * 0.05, y: 0.6 + Math.cos(at / 700) * 0.04 })

it('learns a gesture of the user, connects it to an action and fires once', async () => {
  const r = rig()
  r.teacher.open('own', ACTION)
  r.cued((n, at) => bow(at, n % 3))
  expect(r.core.state.teach).toMatchObject({ step: 1, problem: null })
  r.cued(idle)
  r.cued((n, at) => bow(at, (n + 1) % 3))
  await r.teacher.working
  expect(r.core.state.teach!.result).toEqual([{ id: 'own-circle', name: 'Circle', before: null, after: 1, wrong: 0 }])
  expect(r.core.state.teach!.kept).toBe(true)
  expect(r.core.settings.air.own).toEqual([ACTION])
  r.teacher.removeOwn('own-circle')
  expect(r.moves().filter((m) => m.id === 'own-circle')).toHaveLength(0)
  expect(r.core.settings.air.own).toEqual([])
})
it('wins over the wheel that a slow fist opens on the way', async () => {
  const slow = (at: number) => {
    const u = Math.min(1, Math.max(0, (at - 300) / 400)) * (at < 1200 ? 1 : 0)
    return synthHand({ pose: u > 0 ? 'fist' : 'point', y: 0.5 + u * 0.24 })
  }
  const r = rig()
  r.teacher.open('own', ACTION)
  r.cued((_, at) => slow(at))
  r.cued(idle)
  r.cued((_, at) => slow(at))
  await r.teacher.working
  expect(r.core.state.teach!.result![0]).toMatchObject({ after: 1, wrong: 0 })
})
it('refuses a gesture that looks like everything else', async () => {
  const r = rig()
  r.teacher.open('own', ACTION)
  r.cued((n, at) => bow(at, n % 3))
  r.cued((_, at) => bow(at % 2000, 1))
  r.cued((n, at) => bow(at, n % 3))
  await r.teacher.working
  expect(r.core.state.teach!.kept).toBe(false)
  expect(r.core.settings.air.own).toEqual([])
  expect(r.moves()).toEqual([])
})
it('asks again when no movement was made', () => {
  const r = rig()
  r.teacher.open('own', ACTION)
  r.cued(() => synthHand({ pose: 'palm' }))
  expect(r.core.state.teach).toMatchObject({ step: 0, phase: 'ready' })
  expect(r.core.state.teach!.problem).toMatch(/not clear/)
})
it('counts a sign that is held only once', () => {
  const row = seenRow()
  setMotions(new MotionBook([{ id: 'own-x', ms: 300, rows: row }, { id: 'own-x', ms: 300, rows: row }]))
  const d = new MotionDetector()
  const p = synthHand({ pose: 'fist' })
  const hits = Array.from({ length: 200 }, (_, i) => d.add(p, handSize(p), i * 33)).filter(Boolean)
  expect(hits).toEqual(['own-x'])
})
const seenRow = (): number[][] => {
  const p = synthHand({ pose: 'fist' })
  const s = handSize(p)
  const [x, y] = [(p[5]![0] + p[9]![0]) / 2, (p[5]![1] + p[9]![1]) / 2]
  return Array.from({ length: 10 }, () => [...[4, 8, 12, 16, 20].flatMap((i) => [(p[i]![0] - x) / s, (p[i]![1] - y) / s]), 0, 0])
}
it('measures every gesture and switches off what misses its target', async () => {
  const r = rig()
  r.teacher.open('motion')
  // Five prompts per swipe, then three moving pinches, then the tests. This user never manages the fist.
  const way: Record<string, [number, number]> = { swipeLeft: [-1, 0], swipeRight: [1, 0], swipeUp: [0, -1], swipeDown: [0, 1] }
  for (const _ of Array(17)) {
    const id = lesson('motion')[r.core.state.teach!.step]!
    r.cued((_n, at) => {
      const w = way[id.id]
      if (w) {
        const u = Math.min(1, Math.max(0, (at - 300) / 250)) * (1 - Math.min(1, Math.max(0, (at - 900) / 900)))
        return synthHand({ pose: 'palm', x: 0.8 + w[0] * u * 0.45, y: 0.55 + w[1] * u * 0.4 })
      }
      const on = at > 400 && at < 800
      if (id.id === 'index' || id.id === 'middle' || id.id === 'pinky') return synthHand({ pose: 'point', pinch: id.id, x: 0.8 + Math.sin(at / 300) * 0.1 })
      if (id.id === 'scroll') return synthHand({ pose: on ? 'two' : 'palm' })
      if (id.id === 'others') return idle(0, at)
      const pinch = ({ pinch: 'index', middlePinch: 'middle', pinkyPinch: 'pinky' } as const)[id.id as 'pinch']
      return synthHand(pinch && on ? { pose: 'point', pinch } : { pose: 'point' })
    })
  }
  expect(r.core.state.teach!.phase).toBe('working')
  await r.teacher.working
  const t = r.core.state.teach!
  expect(t.phase).toBe('done')
  const of = (id: string) => t.result!.find((x) => x.id === id)
  expect(of('pinch')).toMatchObject({ after: 1, wrong: 0 })
  expect(of('pinkyPinch')).toMatchObject({ after: 1 })
  expect(of('fist')).toMatchObject({ after: 0 })
  expect(r.core.settings.air.unsure).toContain('fist')
  expect(r.core.settings.air.unsure).not.toContain('pinch')
}, 40_000)
it('keeps nothing when it is closed while measuring', async () => {
  const r = rig()
  r.teacher.open('own', ACTION)
  r.cued((n, at) => bow(at, n % 3))
  r.cued(idle)
  r.cued((n, at) => bow(at, n % 3))
  r.teacher.close()
  await r.teacher.working
  expect(r.core.state.teach).toBeNull()
  expect(r.moves()).toEqual([])
  expect(motionBook()).toBeNull()
})
