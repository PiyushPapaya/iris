import { afterEach, describe, expect, it } from 'vitest'
import { HabitBook, HabitSense, HABITS, isPhone, setHabits, type Habit, type HabitSample } from '../src/engine/habits'
import { lesson } from '../src/engine/lesson'
import { gazeFeatures, synthFace } from '../src/engine/synth'
import { misheard } from '../src/engine/words'
import { Teacher } from '../src/main/air/teach'
import type { Core } from '../src/main/core'
import { SoundPlan } from '../src/main/guard/sounds'
import type { Store } from '../src/main/store'
import { defaultSettings, migrateSettings } from '../src/shared/settings'
import type { SessionView, Trained } from '../src/shared/state'

afterEach(() => setHabits(null))

let seed = 1
const rng = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
/** Where the eyes go, in shares of the display. The lap lies between tablet and laptop, as on the real desk. */
const PLACE: Record<Habit, [number, number]> = { screen: [0.5, 0.4], keys: [0.5, 1.2], tablet: [-0.5, 1.4], think: [0.9, -0.6], lap: [0.4, 2.2], aside: [1.7, 0.9] }
const face = (h: Habit) => synthFace({ gaze: gazeFeatures(PLACE[h][0] + (rng() - 0.5) * 0.2, PLACE[h][1] + (rng() - 0.5) * 0.2, rng) })

function rig() {
  let t = 0
  let saved: HabitSample[] = []
  const log: Trained[] = []
  const core = { settings: defaultSettings(), state: { teach: null, handTaught: false, habitsTaught: false, trained: [] }, now: () => t, changed: () => {} } as unknown as Core
  const store = { hands: () => [], motions: () => [], habits: () => saved, face: () => null, saveHabits: (h: HabitSample[]) => (saved = h), saveHabitRounds: () => {}, addTraining: (r: Trained) => log.push(r) } as unknown as Store
  const teacher = new Teacher(core, store)
  const all = (look: (h: Habit, round: number) => ReturnType<typeof face> | null) => {
    teacher.open('habits')
    const takes = lesson('habits')
    for (const [n, k] of takes.entries()) {
      teacher.record()
      for (let i = 0; i < 400 && core.state.teach?.phase === 'recording'; i++) teacher.onFrame({ t: (t += 100), latency: 0, fps: 10, light: 0.5, face: look(k.id as Habit, n < HABITS.length ? 0 : 1) })
    }
    return core.state.teach!
  }
  return { core, teacher, all, saved: () => saved, log }
}

describe('head habits', () => {
  it('learns to tell a phone in the lap from the tablet', () => {
    const r = rig()
    const t = r.all((h) => face(h))
    expect(t.phase).toBe('done')
    expect(t.kept).toBe(true)
    expect(t.result!.every((x) => x.after > 0.9)).toBe(true)
    expect(r.core.state.habitsTaught).toBe(true)
    expect(r.log).toMatchObject([{ kind: 'habits', kept: true }])
    const s = new HabitSense()
    const book = new HabitBook(r.saved())
    const read = (h: Habit, from: number) => {
      for (let i = 0; i < 50; i++) s.add(face(h).gaze, from + i * 100, book)
      return s.phone(from + 4900)
    }
    expect(read('lap', 0)).toBeGreaterThan(0.7)
    expect(read('tablet', 5000)).toBeLessThan(0.25)
  })
  it('does not mind work that looks like nothing it was shown', () => {
    const r = rig()
    const t = r.all((h, round) => (h === 'think' && round === 1 ? synthFace({ gaze: gazeFeatures(0.5, 0.5).map((v) => v + 3) }) : face(h)))
    expect(t.result!.find((x) => x.id === 'think')!.after).toBe(1)
    expect(t.kept).toBe(true)
  })
  it('keeps nothing when phone and work look the same, but writes the numbers down', () => {
    const r = rig()
    const t = r.all((h) => face(isPhone(h) ? 'tablet' : h))
    expect(t.kept).toBe(false)
    expect(r.saved()).toEqual([])
    expect(r.log).toMatchObject([{ kind: 'habits', kept: false }])
  })
  it('does not fill in a face that was never there', () => {
    const r = rig()
    r.teacher.open('habits')
    r.teacher.record()
    for (let i = 1; i < 140; i++) r.teacher.onFrame({ t: i * 100, latency: 0, fps: 10, light: 0.5, face: null })
    expect(r.core.state.teach!.step).toBe(0)
  })
  it('says nothing about a pose that is like nothing it was shown', () => {
    const r = rig()
    r.all((h) => face(h))
    const far = new HabitSense()
    const book = new HabitBook(r.saved())
    for (let i = 0; i < 50; i++) far.add(gazeFeatures(0.5, 0.5).map((v) => v * 1 + 3), i * 100, book)
    expect(far.phone(4900)).toBeNull()
  })
  it('learns from an answer how the head was before it came up', () => {
    const s = new HabitSense()
    for (let i = 0; i < 100; i++) s.add(face('lap').gaze, i * 100, null)
    s.mark()
    for (let i = 100; i < 160; i++) s.add(face('screen').gaze, i * 100, null)
    const got = s.take()
    expect(got.length).toBeGreaterThan(10)
    const book = new HabitBook([...got.map((x) => ({ habit: 'lap' as const, x })), ...got.map((x) => ({ habit: 'screen' as const, x: x.map((v) => v - 5) }))])
    expect(book.phone(got[0]!)).toBeGreaterThan(0.9)
    expect(s.take()).toEqual([])
  })
})

it('asks about the phone with one soft sound', () => {
  const p = new SoundPlan()
  const v = (text: string | null) => ({ phase: 'running', step: 'none', activity: { sure: 1 }, question: text && { kind: 'phone', text }, reason: null }) as unknown as SessionView
  expect([p.next(v(null), 0), p.next(v('Tablet or phone?'), 1000), p.next(v('Tablet or phone?'), 2000), p.next(v(null), 3000), p.next(v('Tablet or phone?'), 4000)]).toEqual([null, 'nudge', null, null, 'nudge'])
})

it('finds the words that were misheard', () => {
  expect(misheard('Die Fourierreihe hilft bei der Schwingung.', 'Die Furie Reihe hilft bei der Schwingung.')).toEqual([expect.objectContaining({ word: 'Fourierreihe' })])
  expect(misheard('Heute lerne ich Analysis.', 'Heute lerne ich Analysis')).toEqual([])
})

it('turns swipes on that nobody had switched off', () => {
  const of = (unsure: string[]) => migrateSettings({ version: 6, air: { unsure } }).air.unsure
  expect(of(['swipeLeft', 'swipeRight', 'swipeUp', 'swipeDown'])).toEqual([])
  // Only some of them: that was measured.
  expect(of(['swipeUp', 'fist'])).toEqual(['swipeUp', 'fist'])
})

it('moves the ring finger settings to the little finger', () => {
  const s = migrateSettings({ version: 4, air: { mapping: { ringPinch: 'click', pinch: 'rightClick' }, unsure: ['ringPinch', 'swipeUp'] } })
  const air = 'settings' in s ? (s as { settings: ReturnType<typeof defaultSettings> }).settings.air : (s as ReturnType<typeof defaultSettings>).air
  expect(air.mapping).toMatchObject({ pinkyPinch: 'click', pinch: 'rightClick' })
  expect(air.unsure).toEqual(['pinkyPinch', 'swipeUp'])
})
