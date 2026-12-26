import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyLive, type Core } from '../src/main/core'
import { describe as say } from '../src/main/guard/activity'
import { GuardController } from '../src/main/guard/controller'
import type { Facts } from '../src/main/guard/engine'
import { classify, type WindowInfo } from '../src/main/guard/rules'
import { Tabs } from '../src/main/tabs/controller'
import { RecordingActuator } from '../src/main/win32/actuator'
import type { DisplayMap } from '../src/main/win32/coords'
import { sureWord } from '../src/shared/labels'
import { DEFAULT_RULES, defaultSettings } from '../src/shared/settings'

vi.mock('electron', () => ({}))
vi.mock('../src/main/win32/input', () => ({ comboEvents: () => [] }))

const c = (process: string, title: string) => classify({ hwnd: 1, process, path: '', title }, DEFAULT_RULES, '')
const base: Facts = { front: c('onenote.exe', 'x'), beside: [], sensitive: null, offGoal: null, onGoal: false, eyes: 'laptop', face: true, phone: false, headDown: false, tabs: [], camera: 'ok', idleMs: 0, screenStillMs: 0 }

describe('the current activity', () => {
  it('is surer the more signs agree, and says which', () => {
    const a = say('FOCUSED', null, base, { place: 'display 2', because: 'OneNote counts as work' })
    expect(a).toEqual({ text: 'In OneNote', fits: 'yes', sure: 1, reason: 'OneNote counts as work, keyboard or mouse in use, eyes on display 2' })
    const b = say('FOCUSED', null, { ...base, eyes: null, idleMs: 60_000 }, { place: null, because: null })
    expect(b.sure).toBeLessThan(a.sure)
    expect(b.reason).toBe('No clear sign yet')
  })
  it('never sounds sure when Guard is not', () => {
    const a = say('UNKNOWN', null, base, { place: null, because: null })
    expect([a.fits, sureWord(a.sure)]).toEqual(['unknown', 'Not clear'])
  })
  it('names what is looked at, not where the keyboard is', () => {
    const a = say('FOCUSED', null, base, { place: 'display 1', because: null, looking: 'Claude' })
    expect(a).toMatchObject({ text: 'Looking at Claude', fits: 'yes', reason: 'Eyes on display 1, typing or clicking in OneNote' })
  })
  it('names paper and the phone', () => {
    expect(say('FOCUSED', null, { ...base, eyes: 'paper' }, { place: 'paper', because: null }).text).toBe('Working on paper')
    expect(say('DRIFTING', { source: 'phone', key: 'phone', label: 'Phone', text: 'Phone in hand', target: null }, base, { place: null, because: null })).toMatchObject({ text: 'On your phone', fits: 'no' })
  })
})

const display = (id: number, x: number): DisplayMap => ({ id, dip: { x, y: 0, width: 1000, height: 800 }, physical: { x, y: 0, width: 1000, height: 800 }, scale: 1 })
const win = (hwnd: number, title: string, x: number, o: Partial<WindowInfo> = {}): WindowInfo => ({ hwnd, pid: hwnd, process: 'zen.exe', path: '', title, state: 'visible', visible: 1, maximized: false, rect: { x, y: 0, width: 500, height: 800 }, ...o })

/** Real rules, a fake clock and a list of windows. Nothing is touched. */
describe('guard controller', () => {
  let t = 0
  let core: Core
  let act: RecordingActuator
  let guard: GuardController
  let ready = false
  let said = ''
  const open = (...w: WindowInfo[]) => { core.windows = w; core.front = w.find((x) => x.state === 'front') ?? null }
  const run = (s: number) => { for (let i = 0; i < s; i++) { t += 1000; guard.tick() } }
  beforeEach(() => {
    t = 1_000_000
    ready = false
    act = new RecordingActuator({ x: 0, y: 0 })
    core = {
      settings: defaultSettings(), live: emptyLive(), actuator: act, windows: [], front: null, displays: [display(1, 0), display(2, 1000)], lastPhysical: 0, lastKey: 0,
      now: () => t, idleMs: () => 0, changed: () => {}, hint: vi.fn(),
      state: { camera: 'off', cameraReleased: false, onBattery: false, suspended: null, air: {}, lips: { phase: 'idle' }, judge: { log: [] }, session: null, report: null, gaze: { calibrated: false, surfaces: [] } } as never
    }
    const judge = { ready: () => ready, judge: () => Promise.resolve(null), say: () => Promise.resolve(said) }
    guard = new GuardController(core, { sessions: () => [] } as never, { judge }, () => Promise.resolve({ shots: [], hash: new Uint8Array() }), () => {}, () => {}, new Tabs([]))
    guard.start({ goal: 'Maths', minutes: 50, mode: 'hardcore', places: ['laptop'] })
  })
  it('covers and puts away every distracting window, and leaves the others alone', () => {
    open(win(1, 'Instagram', 0, { state: 'front' }), win(2, 'Instagram', 500), win(3, 'Clip - TikTok', 1000), win(4, 'Kurs | Moodle', 1500), win(5, 'Instagram', 0, { state: 'covered', visible: 0 }))
    run(1)
    expect(guard.blockedWindows().map((w) => w.hwnd)).toEqual([1, 2, 3])
    guard.backToWork()
    expect(act.log.filter((l) => l.startsWith('minimize'))).toEqual(['minimize 1', 'minimize 2', 'minimize 3'])
    run(1)
    expect(guard.engine.view(t)!.step).toBe('none')
  })
  it('asks how it is going after a while, once, and never while typing', async () => {
    open(win(1, 'Kurs | Moodle', 0, { state: 'front' }))
    const question = () => guard.engine.view(t)!.question
    run(20 * 60)
    for (let i = 0; i < 400; i++) { core.lastKey = t; run(1); await Promise.resolve() }
    expect(question()).toBeNull()
    run(6)
    await new Promise((r) => setTimeout(r))
    run(1)
    expect(question()).toMatchObject({ kind: 'checkin', text: '26 minutes on Maths, no detour. How is it going?' })
    guard.answer('Stuck')
    expect(core.hint).toHaveBeenCalledWith(expect.stringContaining('unclear'))
    run(600)
    expect(question()).toBeNull()
  })
  it('lets the model read the title of a video, and asks when it does not fit', async () => {
    core.settings.guard.screenChecks = true
    ready = true
    const watch = async (title: string, answer: string) => {
      said = `{"answer": "${answer}"}`
      open(win(1, `${title} - YouTube — Zen Browser`, 0, { state: 'front' }))
      run(1)
      await new Promise((r) => setTimeout(r))
      run(1)
      return guard.engine.view(t)!.question?.kind
    }
    expect(await watch('Series, Lecture 12', 'yes')).toBeUndefined()
    expect(await watch('100 days in Minecraft', 'no')).toBe('video')
    expect(guard.engine.view(t)!.strikes).toBe(0)
  })
  it('puts a game away that no cover can reach', () => {
    open(win(7, 'Steam', 0, { process: 'steam.exe', state: 'front' }))
    core.state.suspended = 'fullscreen'
    run(1)
    expect(act.log).toContain('minimize 7')
  })
  it('gives a loading video a moment before it is the start page', () => {
    open(win(1, 'YouTube', 0, { state: 'front' }))
    run(2)
    expect(guard.engine.view(t)!.step).toBe('none')
    run(3)
    expect(guard.engine.view(t)!.step).toBe('block')
  })
  it('knows on which display the eyes are', () => {
    open(win(1, 'Kurs | Moodle', 0, { state: 'front' }), win(2, 'Instagram', 1000))
    core.state.gaze.surfaces = [{ id: 'd0,0,1000,800', errorCm: 2, name: 'Display 1' }] as never
    core.live.spot = { id: 'nowhere', x: 0, y: 0 }
    run(5)
    expect(guard.engine.view(t)!.step).toBe('none')
    expect(guard.engine.view(t)!.question?.text).toBe('Still open: Instagram')
    guard.answer('Put it away')
    expect(act.log).toEqual(['minimize 2'])
  })
})
