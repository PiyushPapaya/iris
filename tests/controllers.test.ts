import { beforeEach, describe, expect, it, vi } from 'vitest'
import { arrangement, buildSurface, type GazeProfile } from '../src/engine/gaze'
import { gazeFeatures, synthFace } from '../src/engine/synth'
import { emptyLive, type Core } from '../src/main/core'
import { displayId, GazeController } from '../src/main/gaze/controller'
import type { WindowInfo } from '../src/main/guard/rules'
import type { Store } from '../src/main/store'
import type { DisplayMap } from '../src/main/win32/coords'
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
  let saved: GazeProfile[] = []
  let page = vi.fn<(d: DisplayMap | null) => void>()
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
    saved = []
    page = vi.fn()
    gaze = new GazeController(core, { gaze: () => [], saveGaze: (p: GazeProfile[]) => (saved = p) } as unknown as Store, () => false, () => 50, page)
    const spot = (x: number, y: number) => ({ target: { x: x * 1536, y: y * 960 }, rows: Array.from({ length: 8 }, () => gazeFeatures(x, y)) })
    const dots = [0.06, 0.5, 0.94].flatMap((y) => [0.06, 0.5, 0.94].map((x) => spot(x, y)))
    gaze.install({ id: 'a', name: '', createdAt: 0, displays: arrangement([screen]), surfaces: [buildSurface({ id: displayId(core.displays[0]!), kind: 'display', name: 'a', rect: screen, pxPerCm: 50 }, dots, dots.slice(3, 6))] })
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

  const second: DisplayMap = { id: 2, dip: { ...screen, x: 1536 }, physical: { x: 1920, y: 0, width: 1920, height: 1200 }, scale: 1.25 }
  /** Presses the key at every step and looks where it asks. */
  const calibrate = (see = true) => {
    for (let n = 0; n < 200; n++) {
      const c = core.state.calibration
      if (!c || c.step.type === 'done' || c.step.type === 'failed') return
      const before = c.step
      gaze.step('next')
      if (before.type === 'intro') continue
      const d = page.mock.lastCall![0]!.dip
      const [x, y] = c.surface === 'display' ? [d.x / 1536 + before.at.x, before.at.y] : [0.5 + (before.at.x - 0.5) * 0.3, 1.9 + (before.at.y - 0.5) * 0.3]
      for (const end = t + 900; t < end; t += 33) {
        gaze.onFrame({ face: see ? synthFace({ gaze: gazeFeatures(x, y) }) : null, light: 0.5 } as never)
        gaze.tick()
      }
      if (!see) return
    }
  }
  it('waits at every step and calibrates two displays and a sheet of paper', () => {
    core.displays = [core.displays[0]!, second]
    core.settings.gaze.devices = [{ id: 'paper-1', kind: 'paper', name: 'Paper', x: 0, y: 1000 }]
    gaze.arrange()
    expect(core.state.gaze.calibrated).toBe(false)
    gaze.start('full', core.state.gaze.surfaces.map((s) => s.id))
    for (const end = t + 60_000; t < end; t += 500) gaze.tick()
    expect(core.state.calibration!.step).toMatchObject({ type: 'intro', index: 0, total: 3 })
    calibrate()
    expect(core.state.calibration!.step).toMatchObject({ type: 'done', right: 1 })
    expect(page.mock.calls.some(([d]) => d?.id === 2)).toBe(true)
    gaze.step('next')
    expect(core.state.calibration).toBeNull()
    expect(saved.map((p) => p.surfaces.length)).toEqual([1, 3])
    const at = (x: number, y: number) => { look(x, y, 800); return [core.live.zone, core.live.spot?.id] }
    expect(at(1.5, 0.5)).toEqual(['laptop', displayId(second)])
    expect(at(0.5, 1.9)).toEqual(['paper', 'paper-1'])
    core.settings.gaze.tracker = true
    look(1.5, 0.5, 800)
    expect(gaze.marker()!.x).toBeGreaterThan(1536 + 400)
    core.settings.gaze.distractions = [displayId(second)]
    look(1.5, 0.5, 100)
    expect(core.live.zone).toBe('none')
  })
  it('repeats a dot at which the eyes were not seen, goes back, and keeps nothing half done', () => {
    gaze.start('full', core.state.gaze.surfaces.map((s) => s.id))
    gaze.step('next')
    calibrate(false)
    expect(core.state.calibration).toMatchObject({ step: { type: 'dot', index: 0 }, problem: expect.stringContaining('not visible') as string })
    gaze.step('back')
    expect(core.state.calibration!.step.type).toBe('intro')
    gaze.step('stop')
    expect(core.state.calibration).toBeNull()
    expect(saved).toEqual([])
  })
  it('switches with the displays, and never calls an unknown one looking away', () => {
    look(0.5, 0.5, 300)
    expect(core.live.zone).toBe('laptop')
    core.displays = [core.displays[0]!, second]
    gaze.arrange()
    expect(core.state.gaze.calibrated).toBe(false)
    gaze.start('full', [displayId(core.displays[0]!)])
    calibrate()
    gaze.step('next')
    look(1.9, 0.5, 800)
    expect([core.live.zone, core.live.gaze]).toEqual([null, null])
    core.displays = [core.displays[0]!]
    gaze.arrange()
    expect(core.state.gaze.calibrated).toBe(true)
    look(1.9, 0.5, 800)
    expect(core.live.zone).toBe('none')
  })
})
