import { beforeEach, describe, expect, it, vi } from 'vitest'
import { calibrate } from '../src/engine/gaze'
import { gazeFeatures, synthFace } from '../src/engine/synth'
import { emptyLive, type Core } from '../src/main/core'
import { GazeController } from '../src/main/gaze/controller'
import type { WindowInfo } from '../src/main/guard/rules'
import type { Store } from '../src/main/store'
import { RecordingActuator } from '../src/main/win32/actuator'
import { defaultSettings } from '../src/shared/settings'

vi.mock('electron', () => ({}))
vi.mock('../src/main/win32/input', () => ({ comboEvents: () => [] }))

const screen = { x: 0, y: 0, width: 1536, height: 960 }
const win = (hwnd: number, x: number, extra: Partial<WindowInfo> = {}) => ({ hwnd, process: 'a.exe', title: `w${hwnd}`, state: 'visible', visible: 1, maximized: false, rect: { x: x * 1.25, y: 0, width: 768 * 1.25, height: 1200 }, ...extra }) as WindowInfo

/** Everything runs on a fake clock; no camera, no window and no mouse is touched. */
describe('gaze controller', () => {
  let t = 0
  let core: Core
  let act: RecordingActuator
  let gaze: GazeController
  const look = (x: number, y: number, ms: number) => {
    for (const end = t + ms; t < end; t += 33) gaze.onFrame({ face: synthFace({ gaze: gazeFeatures(x, y) }), light: 0.5 } as never)
  }
  beforeEach(() => {
    t = 10_000
    act = new RecordingActuator({ x: 0, y: 0 })
    const settings = defaultSettings()
    settings.features.gaze = true
    const windows = [win(1, 0, { state: 'front' }), win(2, 768)]
    core = {
      settings, live: emptyLive(), actuator: act, windows, front: windows[0]!, lastPhysical: 0, lastKey: 0, now: () => t, idleMs: () => 0, changed: () => {}, hint: vi.fn(),
      state: { paused: false, suspended: null } as never, displays: [{ id: 1, dip: screen, physical: { x: 0, y: 0, width: 1920, height: 1200 }, scale: 1.25 }]
    }
    gaze = new GazeController(core, { gaze: () => [], saveGaze: () => {} } as unknown as Store, () => false, () => 50, () => {})
    const rows = (x: number, y: number) => Array.from({ length: 8 }, () => gazeFeatures(x, y))
    const dots = [0.06, 0.5, 0.94].flatMap((y) => [0.06, 0.5, 0.94].map((x) => ({ target: { x: x * 1536, y: y * 960 }, rows: rows(x, y) })))
    gaze.install(calibrate({ id: 'a', name: 'Desk', now: 0, screen, pxPerCm: 50, dots, validation: dots.slice(3, 6), zones: [] }))
  })

  it('highlights after the look time and never acts by itself', () => {
    look(0.75, 0.5, 200)
    expect(gaze.highlight).toBeNull()
    look(0.75, 0.5, 5000)
    expect(gaze.highlight?.hwnd).toBe(2)
    expect(act.log).toEqual([])
  })
  it('brings the window forward on a pinch and puts the cursor inside it', () => {
    look(0.75, 0.5, 1000)
    const p = gaze.confirm()
    expect(act.log).toEqual(['focus 2'])
    expect(p!.x).toBeGreaterThan(960)
  })
  it('does nothing on a pinch without a highlight, while typing or while paused', () => {
    look(0.25, 0.5, 1000)
    expect(gaze.confirm()).toBeNull()
    look(0.75, 0.5, 1000)
    core.lastKey = t - 500
    expect(gaze.confirm()).toBeNull()
    core.lastKey = 0
    core.state.paused = true
    expect(gaze.confirm()).toBeNull()
    expect(act.log).toEqual([])
  })
  it('explains when Windows refuses', () => {
    act.focus = () => false
    look(0.75, 0.5, 1000)
    expect(gaze.confirm()).toBeNull()
    expect(core.hint).toHaveBeenCalled()
  })
  it('only focuses without a pinch when that is turned on, and not right after a key press', () => {
    core.settings.gaze.autoFocus = true
    core.lastKey = t
    look(0.75, 0.5, 1000)
    expect(act.log).toEqual([])
    look(0.75, 0.5, 1500)
    expect(act.log).toContain('focus 2')
  })
  it('leaves maximized windows alone', () => {
    core.front = { ...core.front!, maximized: true }
    look(0.75, 0.5, 2000)
    expect(gaze.highlight).toBeNull()
  })
})
