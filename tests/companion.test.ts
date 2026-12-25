import { describe, expect, it } from 'vitest'
import { checkSentence, CHECK_IN, fixedSentence, isMoment, parseTitle, type Moment } from '../src/main/guard/companion'
import { Schedule } from '../src/main/guard/schedule'
import { SoundPlan } from '../src/main/guard/sounds'
import { review } from '../src/shared/review'
import type { StudyTime } from '../src/shared/settings'
import type { MinuteDot, SessionFacts, SessionRecord, SessionView } from '../src/shared/state'

const F: SessionFacts = { goal: 'Analysis 1, sheet 8', minutes: 40, focused: 36, longest: 22, detours: 1, pulled: 'Instagram' }
const CLEAN: SessionFacts = { ...F, detours: 0, pulled: null }

describe('what the model may say', () => {
  it.each([
    ['40 minutes in, one short detour. How is it going?', F],
    ['Forty minutes on sheet 8, one detour. How is it going?', F],
    ['You have been focused for 36 minutes. How does it feel?', F],
    ['40 minutes and no detour. Still going well?', CLEAN],
    ['"Your longest stretch was twenty-two minutes. How is it going?"', F]
  ])('keeps "%s"', (text, f) => expect(checkSentence(text, f)).toBe(text.replaceAll('"', '')))
  it.each([
    ['45 minutes in, one short detour. How is it going?', F],
    ['fifty minutes so far. How is it going?', F],
    ['40 minutes in, three detours. How is it going?', F],
    // A true number that stands for something else.
    ['1 minute in and 40 detours. How is it going?', F],
    ['40 minutes so far and no detour. How is it going?', F],
    ['40 minutes in, a few detours. How is it going?', CLEAN],
    ['40 minutes in and Instagram again. How is it going?', CLEAN],
    ['You are at 90 % after 40 minutes. How is it going?', F],
    ['You have been at it for half an hour. How is it going?', F],
    ['You finished sheet 8 in 40 minutes. How is it going?', F],
    ['40 minutes in. Two more detours and I block it, ok?', F],
    ['How are you?', F],
    ['40 minutes in. Keep going', F],
    ['You are doing great! 40 minutes. How is it going?', F],
    ['40 minutes in <b>now</b>. How is it going?', F],
    ['Sheet 9 is next after 40 minutes. How is it going?', F],
    ['', F]
  ])('refuses "%s"', (text, f) => expect(checkSentence(text, f)).toBeNull())
  it('always has a fixed sentence that passes its own check', () => {
    for (const f of [F, CLEAN, { ...F, minutes: 1, detours: 7 }]) expect(checkSentence(fixedSentence(f), f)).toBe(fixedSentence(f))
    expect(fixedSentence(F)).toBe('40 minutes on Analysis 1, sheet 8, one detour. How is it going?')
    expect(fixedSentence({ ...F, goal: 'x'.repeat(200) }).length).toBeLessThan(110)
  })
  it('reads the verdict about a title and nothing else', () => {
    expect(parseTitle('{"titleSubject": "yes", "answer": "no"}')).toBe('no')
    expect(parseTitle('yes, of course')).toBe('unsure')
  })
})

describe('natural moments', () => {
  const m = (o: Partial<Moment>) => isMoment({ sinceMs: CHECK_IN.from, remainingMs: 1e7, calm: true, sinceKeyMs: 6000, sinceSwitchMs: 1000, ...o })
  it('waits for a change of windows or a rest, and stops waiting after 25 minutes', () => {
    expect(m({})).toBe(true)
    expect(m({ sinceSwitchMs: 60_000 })).toBe(false)
    expect(m({ sinceSwitchMs: 60_000, sinceKeyMs: 21_000 })).toBe(true)
    expect(m({ sinceSwitchMs: 60_000, sinceMs: CHECK_IN.until })).toBe(true)
  })
  it('never interrupts typing, a detour or the last minutes', () => {
    expect(m({ sinceMs: 1e7, sinceKeyMs: 4000 })).toBe(false)
    expect(m({ calm: false })).toBe(false)
    expect(m({ remainingMs: 60_000 })).toBe(false)
    expect(m({ sinceMs: CHECK_IN.from - 1 })).toBe(false)
  })
})

describe('sounds', () => {
  const v = (step: SessionView['step'], phone = false, sure = 0.9) => ({ phase: 'running', step, reason: { text: '', since: 0, camera: phone, phone }, activity: { text: '', fits: 'no', sure, reason: '' } }) as SessionView
  it('plays once per step', () => {
    const p = new SoundPlan()
    expect([v('nudge'), v('nudge'), v('dim'), v('block'), v('block'), v('none'), v('nudge')].map((x, i) => p.next(x, i * 1000))).toEqual(['nudge', null, 'dim', 'block', null, null, 'nudge'])
  })
  it('repeats while the phone stays in the hand, and only then', () => {
    const p = new SoundPlan()
    const played = (phone: boolean) => Array.from({ length: 61 }, (_, i) => p.next(v('nudge', phone), i * 1000)).filter(Boolean).length
    expect(played(true)).toBe(4)
    p.next(null, 0)
    expect(played(false)).toBe(1)
  })
  it('is silent when Iris is not sure', () => {
    expect(new SoundPlan().next(v('nudge', false, 0.6), 0)).toBeNull()
  })
})

describe('study times', () => {
  // A Wednesday.
  const at = (h: number, m: number, day = 10) => new Date(2026, 5, day, h, m).getTime()
  const T: StudyTime = { id: 'a', days: [3], time: '16:00', goal: 'Analysis', minutes: 50 }
  it('reminds on the day, comes again after ten minutes, and gives up after three times', () => {
    const s = new Schedule()
    expect(s.tick([T], at(15, 59), false)).toBeNull()
    expect(s.tick([T], at(16, 0), false)).toBe(T)
    expect(s.tick([T], at(16, 2), false)).toBeNull()
    const seen = Array.from({ length: 300 }, (_, i) => s.tick([T], at(16, 3) + i * 60_000, false)).filter(Boolean).length
    expect(seen).toBe(2)
    expect(s.tick([T], at(16, 0, 11), false)).toBeNull()
    expect(s.tick([T], at(16, 0, 17), false)).toBe(T)
  })
  it('snoozes and skips', () => {
    const s = new Schedule()
    s.tick([T], at(16, 0), false)
    expect(s.answer('snooze', at(16, 0))).toBe(T)
    expect(s.tick([T], at(16, 9), false)).toBeNull()
    expect(s.tick([T], at(16, 10), false)).toBe(T)
    s.answer('skip', at(16, 10))
    expect(s.tick([T], at(16, 30), false)).toBeNull()
    expect(s.answer('start', at(16, 30))).toBeNull()
  })
  it('stays quiet in a session, when the laptop was off, and for a removed time', () => {
    expect(new Schedule().tick([T], at(16, 5), true)).toBeNull()
    expect(new Schedule().tick([T], at(17, 30), false)).toBeNull()
    const s = new Schedule()
    s.tick([T], at(16, 0), false)
    expect(s.tick([], at(16, 0), false)).toBeNull()
  })
  it('follows a time that was changed during the day', () => {
    const s = new Schedule()
    s.tick([T], at(12, 0), false)
    expect(s.tick([{ ...T, time: '13:00' }], at(13, 0), false)?.time).toBe('13:00')
  })
})

describe('the review', () => {
  const dots = (s: string): MinuteDot[] => [...s].map((c) => ({ s: c as 'f', reason: '' }))
  const r = (o: Partial<SessionRecord>): SessionRecord => ({ id: '', goal: 'g', startedAt: 0, endedAt: 0, plannedMin: 50, mode: 'nudge', places: ['laptop'], focused: 2400, drift: 0, away: 0, unknown: 0, onBreak: 0, longest: 1500, strikes: [], distractions: {}, minutes: dots('f'.repeat(50)), falseAlarms: 0, finished: 'yes', early: false, ...o })
  it('says only what was measured', () => {
    expect(review(r({}))).toEqual({ well: '25 minutes in one go was your longest stretch.', pulled: 'Nothing worth mentioning.', tip: 'Do it the same way next time.' })
    expect(review(r({ distractions: { Phone: 240, X: 60 }, detours: 3 }))).toMatchObject({ pulled: 'Phone took 4 minutes, in 3 detours altogether.', tip: 'Put the phone in another room before you start.' })
  })
  it('notices when only the end went badly', () => {
    expect(review(r({ minutes: dots('f'.repeat(37) + 'dfddfddd'), distractions: { Instagram: 360 } })).tip).toBe('It went well until about minute 37. Plan 35 minutes next time, then a break.')
  })
  it('reads sessions of older versions', () => {
    expect(review(r({ finished: 'partly' })).tip).toMatch(/smaller part/)
  })
})
