import { beforeEach, describe, expect, it } from 'vitest'
import { EXIT_PHRASE } from '../src/shared/app'
import { GuardEngine, type Facts } from '../src/main/guard/engine'
import { classify, type Classified, isFeed } from '../src/main/guard/rules'
import { defaultSettings, type GuardMode } from '../src/shared/settings'

const settings = defaultSettings()
const win = (process: string, title = '', hwnd = 1): Classified => classify({ hwnd, process, path: '', title }, settings.guard.rules, '')
const PDF = win('sumatrapdf.exe', 'Sheet 8.pdf', 1)
const INSTA = win('zen.exe', 'Instagram — Zen Browser', 2)
const base: Facts = { front: PDF, beside: [], sensitive: null, offGoal: null, onGoal: false, eyes: 'laptop', face: true, phone: false, headDown: false, tabs: [], camera: 'ok', idleMs: 0, screenStillMs: 0 }

let g: GuardEngine
let now: number
const start = (mode: GuardMode, minutes = 50) => g.start({ goal: 'Analysis 1, sheet 8', minutes, mode, places: ['laptop', 'paper'] }, now)
/** Runs the clock with one tick per second. */
const run = (seconds: number, f: Partial<Facts> = {}) => {
  for (let i = 0; i < seconds; i++) g.tick((now += 1000), { ...base, ...f })
}
const view = () => g.view(now)!

beforeEach(() => {
  now = 1_000_000
  g = new GuardEngine(settings.guard)
})

describe('states', () => {
  it('counts work as focused and runs the timer down', () => {
    start('adaptive')
    run(60)
    expect(view().state).toBe('FOCUSED')
    expect(view().focused).toBe(60_000)
    expect(view().remaining).toBe(49 * 60_000)
  })
  it('drifts at once when a distracting app is in front', () => {
    start('adaptive')
    run(1, { front: INSTA })
    expect(view()).toMatchObject({ state: 'DRIFTING', step: 'nudge', reason: { text: 'Instagram' } })
  })
  it('drifts for a distraction visible beside the work window', () => {
    start('adaptive')
    run(1, { beside: [INSTA] })
    expect(view().state).toBe('DRIFTING')
  })
  it('only mentions what plays unwatched on the other display, and forgives a glance', () => {
    start('hardcore')
    run(30, { beside: [{ ...INSTA, watched: false }] })
    expect(view()).toMatchObject({ state: 'FOCUSED', strikes: 0 })
    run(2, { beside: [{ ...INSTA, watched: true }] })
    expect(view()).toMatchObject({ state: 'FOCUSED', strikes: 0 })
    run(3, { beside: [{ ...INSTA, watched: true }] })
    expect(view().step).toBe('block')
  })
  it('shows why something drifts before any question', () => {
    start('nudge')
    run(1, { tabs: ['TikTok'], front: INSTA })
    expect(view()).toMatchObject({ step: 'nudge', question: null })
    run(1)
    expect(view().question?.kind).toBe('tabs')
  })
  it('needs five seconds of phone and fifteen of looking away', () => {
    start('adaptive')
    run(5, { phone: true, eyes: null, idleMs: 60_000 })
    expect(view().state).not.toBe('DRIFTING')
    run(1, { phone: true, eyes: null, idleMs: 60_000 })
    expect(view().reason?.text).toBe('Phone in hand')
    start('adaptive')
    run(15, { eyes: 'none', idleMs: 60_000 })
    expect(view().state).toBe('UNKNOWN')
    run(1, { eyes: 'none', idleMs: 60_000 })
    expect(view().state).toBe('DRIFTING')
  })
  it('takes a head bent down for long as a phone, but not while typing or with paper', () => {
    const lap = { headDown: true, eyes: null, idleMs: 60_000 }
    const go = (places: ('laptop' | 'paper' | 'tablet')[], f: Partial<Facts>, s: number) => {
      g.start({ goal: 'x', minutes: 50, mode: 'adaptive', places }, now)
      run(s, f)
      return view().reason?.text
    }
    expect(go(['laptop'], lap, 20)).toBeUndefined()
    expect(go(['laptop'], lap, 21)).toMatch(/^Head down for 20 s/)
    expect(go(['laptop'], { ...lap, idleMs: 500 }, 120)).toBeUndefined()
    expect(go(['laptop', 'paper'], lap, 120)).toBeUndefined()
    // Without a tablet in this session there is nothing down there to work on.
    expect(go(['laptop'], { ...lap, eyes: 'tablet' }, 21)).toMatch(/^Head down for 2/)
  })
  describe('looking down where the tablet lies', () => {
    const down = { headDown: true, eyes: 'tablet', idleMs: 60_000 } as const
    const go = (mode: GuardMode) => g.start({ goal: 'x', minutes: 50, mode, places: ['laptop', 'tablet'] }, now)
    it('asks, and takes no answer for a phone', () => {
      go('hardcore')
      run(24, down)
      expect(view().question).toBeNull()
      run(2, down)
      expect(view().question?.text).toBe('Tablet or phone?')
      run(16, down)
      expect(view()).toMatchObject({ state: 'DRIFTING', reason: { text: 'Looking down, no answer' } })
      run(30, down)
      expect(view().strikes).toBeGreaterThan(0)
    })
    it('waits longer in a gentle mode', () => {
      go('nudge')
      run(55, down)
      expect(view().question).toBeNull()
      run(7, down)
      expect(view().question?.text).toBe('Tablet or phone?')
    })
    it('believes the tablet for ten minutes, but still sees a phone', () => {
      go('hardcore')
      run(26, down)
      g.answer('Tablet', now)
      run(300, down)
      expect(view().question).toBeNull()
      expect(view().state).toBe('FOCUSED')
      run(8, { ...down, eyes: 'phone', phone: true, inHand: true })
      expect(view().reason?.phone).toBe(true)
    })
    it('counts an admitted phone until the head comes up', () => {
      go('escalate')
      run(61, down)
      g.answer('Phone', now)
      run(8, down)
      expect(view()).toMatchObject({ reason: { phone: true } })
      run(5)
      expect(view().state).toBe('FOCUSED')
    })
    it('asks again the next time', () => {
      go('hardcore')
      run(45, down)
      run(10)
      expect(view().state).toBe('FOCUSED')
      run(27, down)
      expect(view().question?.text).toBe('Tablet or phone?')
    })
    it('lets the taught habits decide', () => {
      go('hardcore')
      run(120, { ...down, habit: 0.05 })
      expect(view()).toMatchObject({ state: 'FOCUSED', question: null })
      run(8, { ...down, habit: 0.95 })
      expect(view()).toMatchObject({ reason: { phone: true } })
    })
    it('lets someone eat and drink', () => {
      go('hardcore')
      run(120, { ...down, held: 'food' })
      expect(view()).toMatchObject({ state: 'FOCUSED', question: null })
      g.start({ goal: 'x', minutes: 50, mode: 'hardcore', places: ['laptop'] }, now)
      run(60, { headDown: true, eyes: null, idleMs: 60_000, held: 'drink' })
      expect(view().state).toBe('FOCUSED')
    })
    it('leaves someone alone who uses the laptop', () => {
      go('hardcore')
      run(120, { ...down, idleMs: 500 })
      expect(view()).toMatchObject({ state: 'FOCUSED', question: null })
    })
  })
  it('mentions an open distracting tab once and never punishes it', () => {
    start('hardcore')
    run(1, { tabs: ['TikTok'] })
    expect(view().question).toMatchObject({ kind: 'tabs', text: 'Still open: TikTok' })
    run(60, { tabs: ['TikTok'] })
    expect(view()).toMatchObject({ question: null, notice: null, strikes: 0, state: 'FOCUSED' })
  })
  it('accepts eyes on paper when paper was selected', () => {
    start('adaptive')
    run(300, { eyes: 'paper', front: win('explorer.exe'), idleMs: 300_000 })
    expect(view().state).toBe('FOCUSED')
  })
  it('goes away without a strike, pauses the timer and asks after five minutes', () => {
    start('hardcore')
    run(400, { face: false, eyes: null, idleMs: 400_000 })
    expect(view()).toMatchObject({ state: 'AWAY', strikes: 0 })
    const left = view().remaining
    run(10, { face: false, eyes: null, idleMs: 400_000 })
    expect(view().remaining).toBe(left)
    run(1)
    expect(view().question?.kind).toBe('away')
  })
  it('never punishes when it cannot tell', () => {
    start('hardcore')
    run(1200, { front: win('zen.exe', 'Some page'), eyes: null, face: null, phone: null, camera: 'unknown', idleMs: 1e6, screenStillMs: 1e6 })
    expect(view()).toMatchObject({ state: 'UNKNOWN', strikes: 0, step: 'none' })
  })
  it('treats typing with a phone in view as a conflict', () => {
    start('hardcore')
    run(60, { phone: true, idleMs: 200 })
    expect(view().strikes).toBe(0)
  })
  it('asks for the camera, then pauses the timer', () => {
    start('adaptive')
    run(10, { camera: 'blocked', eyes: null, face: null })
    expect(view().notice).toMatch(/^Camera covered/)
    run(15, { camera: 'blocked', eyes: null, face: null })
    expect(view()).toMatchObject({ state: 'AWAY', strikes: 0 })
  })
  it('does not count sleep as focus', () => {
    start('adaptive')
    run(5)
    now += 3_600_000
    g.tick(now, base)
    expect(view().focused).toBe(5000)
  })
  it('flags private windows after 30 s and other excluded apps after 3 min', () => {
    start('escalate')
    run(30, { sensitive: 'private', front: win('zen.exe', 'A page') })
    expect(view().state).toBe('UNKNOWN')
    run(2, { sensitive: 'private', front: win('zen.exe', 'A page') })
    expect(view().state).toBe('DRIFTING')
    start('escalate')
    run(179, { sensitive: 'excluded', front: win('signal.exe') })
    expect(view().state).toBe('UNKNOWN')
    run(3, { sensitive: 'excluded', front: win('signal.exe') })
    expect(view().state).toBe('DRIFTING')
  })
})

describe('modes and strikes', () => {
  it('nudge mode never dims or blocks', () => {
    start('nudge')
    run(120, { front: INSTA })
    expect(view()).toMatchObject({ step: 'nudge', block: null, strikes: 1 })
  })
  it('escalates: nudge, dim after 10 s, block after 20 s', () => {
    start('escalate')
    run(5, { front: INSTA })
    expect(view().step).toBe('nudge')
    run(6, { front: INSTA })
    expect(view()).toMatchObject({ step: 'dim', strikes: 0 })
    run(10, { front: INSTA })
    expect(view()).toMatchObject({ step: 'block', state: 'SLACKING', strikes: 1, block: { hwnd: 2 } })
  })
  it('adaptive becomes hardcore after two strikes and covers at once', () => {
    start('adaptive')
    run(21, { front: INSTA })
    g.backToWork(now)
    run(400)
    expect(view().effectiveMode).toBe('escalate')
    run(21, { front: INSTA })
    expect(view().strikes).toBe(2)
    expect(view().effectiveMode).toBe('hardcore')
    g.backToWork(now)
    run(400)
    run(1, { front: win('steam.exe', 'Steam', 9) })
    expect(view().step).toBe('block')
  })
  it('hardcore gives camera drift one five second nudge', () => {
    start('hardcore')
    run(8, { phone: true, eyes: null, idleMs: 60_000 })
    expect(view().step).toBe('nudge')
    run(5, { phone: true, eyes: null, idleMs: 60_000 })
    expect(view()).toMatchObject({ step: 'block', block: { hwnd: null } })
  })
  it('notices long scrolling in a feed that is no distraction by itself', () => {
    const feed = { ...win('zen.exe', 'Feed | LinkedIn'), cls: 'neutral' as const, label: 'LinkedIn' }
    start('nudge')
    run(5, { front: feed, feedMs: 20_000 })
    expect(view().state).not.toBe('DRIFTING')
    run(1, { front: feed, feedMs: 31_000 })
    expect(view().reason?.text).toBe('Scrolling LinkedIn')
    expect(isFeed(win('zen.exe', 'Feed | LinkedIn — Zen Browser'))).toBe(true)
    expect(isFeed(win('zen.exe', 'Series - Mathematics Stack Exchange — Zen Browser'))).toBe(false)
  })
  it('keeps the camera cover until the button is pressed', () => {
    start('hardcore')
    run(12, { phone: true, eyes: null, idleMs: 60_000 })
    run(30)
    expect(view().step).toBe('block')
    expect(g.backToWork(now)).toBeTruthy()
    run(3)
    expect(view().state).toBe('FOCUSED')
  })
  it('lifts a window cover when the window is gone', () => {
    start('hardcore')
    run(1, { front: INSTA })
    expect(view().step).toBe('block')
    run(3)
    expect(view().step).toBe('none')
  })
  it('locks the button for 10, 30, then 60 seconds on repeats', () => {
    start('hardcore')
    run(1, { front: INSTA })
    expect(g.backToWork(now)).toBeTruthy()
    for (const lock of [10, 30, 60, 60]) {
      run(5)
      run(1, { front: INSTA })
      expect(view().block!.unlockAt - now).toBe(lock * 1000)
      expect(g.backToWork(now)).toBe(false)
      run(lock, { front: INSTA })
      expect(g.backToWork(now)).toBeTruthy()
    }
  })
  it('adds up short peeks to a strike', () => {
    start('escalate')
    for (let i = 0; i < 6; i++) {
      run(5, { front: INSTA })
      run(20)
    }
    expect(view().strikes).toBe(1)
  })
  it('nudges on app hopping', () => {
    start('adaptive')
    for (let i = 0; i < 10; i++) run(2, { front: win('sumatrapdf.exe', 'a', 100 + (i % 2)) })
    expect(view().notice).toMatch(/window switches/)
    expect(view().strikes).toBe(0)
  })
  it('only gets stricter during a session', () => {
    start('escalate')
    expect(g.setMode('nudge')).toBe(false)
    expect(g.setMode('hardcore')).toBe(true)
    expect(g.setMode('adaptive')).toBe(false)
  })
  it('custom mode uses its own delays and strike limit', () => {
    g = new GuardEngine({ ...settings.guard, custom: { nudge: false, dimAfter: 3, blockAfter: 6, strikeLimit: 1 } })
    start('custom')
    run(2, { front: INSTA })
    expect(view().step).toBe('none')
    run(3, { front: INSTA })
    expect(view().step).toBe('dim')
    run(3, { front: INSTA })
    expect(view().step).toBe('block')
    expect(view().effectiveMode).toBe('hardcore')
  })
})

describe('corrections', () => {
  it('removes the strike and allows the app, three times at most', () => {
    start('hardcore')
    const apps = ['steam.exe', 'battle.net.exe', 'epicgameslauncher.exe', 'robloxplayerbeta.exe']
    apps.forEach((a, i) => {
      run(1, { front: win(a, '', 20 + i) })
      expect(view().strikes).toBe(1)
      expect(g.wrong(now)?.allowed).toBe(i < 3)
      expect(view().strikes).toBe(0)
    })
    // The fourth one lost its strike but stays covered.
    expect(view().step).toBe('block')
  })
  it('limits "yes, part of my goal" to three', () => {
    start('adaptive')
    for (let i = 0; i < 4; i++) {
      g.ask({ kind: 'goal', key: `k${i}`, text: '', options: ['Yes', 'No'] })
      expect(g.answer('Yes', now)?.onGoal).toBe(i < 3 ? true : null)
    }
  })
  it('asks once per video title', () => {
    start('adaptive')
    const video = win('zen.exe', 'Lecture 4 - YouTube — Zen Browser')
    run(1, { front: video })
    expect(view().question).toBeNull()
    run(1, { front: video, askVideo: true })
    expect(view().question?.kind).toBe('video')
    g.answer('Yes', now)
    run(5, { front: video, askVideo: true })
    expect(view().question).toBeNull()
  })
})

describe('breaks and ending', () => {
  it('gives one break per 50 minutes in which nothing is blocked', () => {
    start('hardcore', 25)
    expect(g.takeBreak()).toBe(false)
    start('hardcore', 50)
    expect(g.takeBreak()).toBe(true)
    run(299, { front: INSTA })
    expect(view()).toMatchObject({ state: 'BREAK', strikes: 0, block: null })
    run(2)
    expect(view().phase).toBe('running')
    expect(g.takeBreak()).toBe(false)
  })
  it('hardcore needs the hold and the phrase to end early', () => {
    start('hardcore')
    expect(g.endEarly(EXIT_PHRASE)).toBe(false)
    g.holdExit(true, now)
    g.holdExit(false, now + 5000)
    expect(g.endEarly(EXIT_PHRASE)).toBe(false)
    g.holdExit(true, now)
    g.holdExit(false, now + 10_000)
    expect(g.endEarly('stop')).toBe(false)
    expect(g.endEarly(EXIT_PHRASE)).toBe(true)
    expect(g.close(null, now)).toMatchObject({ early: true })
  })
  it('ends by itself and records one dot per minute without window titles', () => {
    start('nudge', 3)
    run(60)
    run(60, { front: INSTA })
    run(61)
    expect(view().phase).toBe('asking')
    const r = g.close('yes', now)!
    expect(r.minutes.map((m) => m.s)).toEqual(['f', 'd', 'f'])
    expect(r.distractions).toEqual({ Instagram: 60 })
    expect(JSON.stringify(r)).not.toContain('Zen Browser')
  })
})
