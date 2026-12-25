import { afterEach, expect, it } from 'vitest'
import { AirEngine, handShape, handSize } from '../src/engine/hand'
import { netPose, setOwnHand } from '../src/engine/nets'
import { TAUGHT, type HandSample, type Taught } from '../src/engine/personal'
import { synthHand } from '../src/engine/synth'
import { said, Teacher } from '../src/main/air/teach'
import type { Core } from '../src/main/core'
import type { Store } from '../src/main/store'
import { defaultSettings } from '../src/shared/settings'
import type { HandPoints } from '../src/shared/signals'

afterEach(() => setOwnHand(null))

/** A ring pinch as a camera reports it when the ring fingertip is covered: the tip sits far from the thumb. */
const covered = (shift = 0): HandPoints => {
  const p = synthHand({ pose: 'point', pinch: 'ring', x: 0.8 + shift })
  const s = handSize(p)
  for (const i of [14, 15, 16]) p[i] = [p[i]![0] + 0.5 * s, p[i]![1] + 0.35 * s, 0]
  return p
}
const show = (sign: Taught, shift: number): HandPoints =>
  sign === 'ring' ? covered(shift) : sign === 'other' ? synthHand({ pose: 'palm', x: 0.8 + shift }).map(([x, y, z], i) => [i % 4 === 0 ? x + 0.03 : x, y + (i % 3) * 0.02, z])
  : synthHand(sign === 'index' || sign === 'middle' ? { pose: 'point', pinch: sign, x: 0.8 + shift } : { pose: sign, x: 0.8 + shift })

function rig() {
  let t = 0
  let saved: HandSample[] = []
  const core = { state: { teach: null, handTaught: false }, now: () => t, changed: () => {} } as unknown as Core
  const teacher = new Teacher(core, { hands: () => [], saveHands: (h: HandSample[]) => (saved = h) } as unknown as Store)
  const take = (points: (i: number) => HandPoints | null) => {
    teacher.record()
    for (let i = 0; i < 165 && core.state.teach?.phase === 'recording'; i++) {
      t += 33
      const p = points(i)
      teacher.onFrame({ t, latency: 0, fps: 30, light: 0.5, hands: p ? [{ score: 0.9, right: true, points: p }] : [] })
    }
  }
  return { core, teacher, take, saved: () => saved }
}

it('learns a sign the network cannot read, and measures it on a second round', () => {
  expect(said(netPose(covered(), handSize(covered())))).not.toBe('ring')
  const r = rig()
  r.teacher.open()
  for (let n = 0; n < TAUGHT.length * 2; n++) r.take((i) => show(TAUGHT[n % TAUGHT.length]!, (i % 20) * 0.002))
  const t = r.core.state.teach!
  expect(t.phase).toBe('done')
  expect(t.result!.find((x) => x.sign === 'ring')).toEqual({ sign: 'ring', before: 0, after: 1 })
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
it('leaves shapes alone that were never taught', () => {
  const p = synthHand({ pose: 'palm' })
  const before = handShape(p).pose
  const r = rig()
  r.teacher.open()
  for (let n = 0; n < TAUGHT.length * 2; n++) r.take(() => covered().map(([x, y, z]) => [x * 3, y, z + 2]))
  expect(handShape(p).pose.palm).toBeCloseTo(before.palm, 1)
})
