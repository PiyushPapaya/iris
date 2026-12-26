import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AirEngine } from '../src/engine/hand'
import { Observer } from '../src/engine/observe'
import { buildScript, estimate } from '../src/engine/script'
import { gazeFeatures, synthFace, synthHand, type HandPose } from '../src/engine/synth'
import { emptyLive, type Core } from '../src/main/core'
import { Recorder, type Sound } from '../src/main/recorder/controller'
import { RecordingFiles } from '../src/main/recorder/files'
import { replay } from '../src/replay/replay'
import { recFrame, type RecFrame, type Recording, type Step } from '../src/shared/recording'
import { DEFAULT_COMMANDS, defaultSettings } from '../src/shared/settings'

const main = { id: 1, dip: { x: 0, y: 0, width: 1536, height: 960 }, scale: 1.25 }
const second = { id: 2, dip: { x: 1848, y: -1080, width: 1920, height: 1080 }, scale: 1 }
const shown = [main, second].map((d, i) => ({ ...d, primary: i === 0, pxPerCm: i === 0 ? 50 : null }))

describe('recording script', () => {
  const script = buildScript(shown, DEFAULT_COMMANDS)
  it('stays under 15 minutes with two displays and trained commands', () => {
    expect(script.reduce((n, s) => n + estimate(s), 0) / 60_000).toBeLessThan(15)
  })
  it('asks for every gesture ten times and for both displays', () => {
    for (const id of ['click', 'right-click', 'wheel', 'fist', 'scroll', 'swipe-left', 'swipe-right', 'zoom', 'openMouth', 'browRaise']) expect(script.find((s) => s.id === id)?.cues, id).toHaveLength(10)
    expect(script.filter((s) => s.kind === 'dots').map((s) => s.display!.id)).toEqual([1, 2])
  })
  it('has unique names that are safe as file names', () => {
    const ids = script.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[\w-]+$/)
  })
})

describe('recorder', () => {
  let t = 0
  let dir = ''
  let core: Core
  let rec: Recorder
  let sounds: Sound[] = []
  let target: (number | null)[] = []
  const frame = (over: Partial<RecFrame> = {}): RecFrame => ({ t, at: t, ms: {}, latency: 1, fps: 30, light: 0.5, face: synthFace(), hands: [{ score: 0.9, right: true, points: synthHand({ pose: 'palm' }) }], ...over })
  const run = (ms: number, f: () => RecFrame | null = frame) => {
    for (const end = t + ms; t < end;) {
      t += 50
      const x = f()
      if (x) rec.onFrame(x)
      rec.tick()
    }
  }
  const view = () => core.state.recorder!
  beforeEach(() => {
    t = 10_000
    dir = mkdtempSync(join(tmpdir(), 'iris-rec-'))
    sounds = []
    target = []
    core = {
      settings: defaultSettings(), live: emptyLive(), now: () => t, idleMs: () => 5000, changed: () => {}, hint: () => {}, displays: [main, second],
      state: { room: { places: [] }, camera: 'on', recorder: null, lipStats: { counts: {} } }
    } as unknown as Core
    rec = new Recorder(core, new RecordingFiles(join(dir, 'recordings')), { sound: (s) => sounds.push(s), target: (d) => target.push(d), changed: () => {}, pxPerCm: () => 50 })
    rec.run('open')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const saved = () => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => f.name)
  const load = (id: string) => JSON.parse(readFileSync(join(dir, 'recordings', `${id}.json`), 'utf8')) as Recording

  it('waits for the user before and after every step', () => {
    run(60_000)
    expect(view().phase).toBe('ready')
    rec.run('go')
    run(3100)
    expect(view().phase).toBe('recording')
    run(16_000)
    expect(view()).toMatchObject({ phase: 'saved', index: 0 })
    run(60_000)
    expect(view()).toMatchObject({ phase: 'saved', index: 0 })
    rec.run('next')
    expect(view()).toMatchObject({ phase: 'ready', index: 1 })
  })
  it('marks every prompt with its time and plays a sound at the start and the end', () => {
    rec.run('go')
    run(20_000)
    const r = load('palm-near')
    expect(r.marks.map((m) => m.label)).toEqual(['palm-straight', 'palm-tilted', 'palm-straight', 'palm-tilted', 'palm-straight', 'palm-tilted'])
    // One tick of 50 ms is the precision of a prompt; its recorded time is the real one.
    expect(Math.abs(r.marks[1]!.t - r.marks[0]!.t - 2600)).toBeLessThanOrEqual(50)
    expect([sounds[0], sounds.at(-1), sounds.filter((s) => s === 'cue').length]).toEqual(['start', 'end', 5])
  })
  it('stops without saving, and skipping saves nothing', () => {
    rec.run('go')
    run(5000)
    rec.run('stop')
    expect(view().phase).toBe('ready')
    rec.run('next')
    expect(saved()).toEqual([])
  })
  it('continues at the first step that is missing', () => {
    rec.run('go')
    run(20_000)
    rec.run('close')
    expect(core.state.recorder).toBeNull()
    rec.run('open')
    expect(view()).toMatchObject({ index: 1, phase: 'ready' })
    expect(view().steps[0]!.done).toBe(true)
  })
  it('keeps every dot until the key is pressed, and records only then', () => {
    rec.goTo(view().steps.find((s) => s.title === 'Dots on display 2')!.id)
    rec.run('go')
    expect(target.at(-1)).toBe(2)
    run(30_000)
    expect(view().dot).toMatchObject({ display: 2, x: 0.06, recording: false })
    for (let i = 0; i < 13; i++) {
      rec.run('dot')
      run(1500)
    }
    expect(view().phase).toBe('saved')
    expect(target.at(-1)).toBeNull()
    const r = load('dots-1920x1080-1848-m1080')
    expect(r.marks).toHaveLength(13)
    expect(r.frames.every((f) => r.marks.some((m) => f.t >= m.t && f.t <= m.t + 950))).toBe(true)
  })
  it('repeats the last dot on request', () => {
    rec.goTo(view().steps.find((s) => s.title === 'Dots on display 1')!.id)
    rec.run('go')
    rec.run('dot')
    run(1500)
    rec.run('undo')
    expect(view().dot).toMatchObject({ x: 0.06, y: 0.06 })
  })
  it('says when the eyes could not be seen', () => {
    rec.goTo('look-tablet')
    rec.run('go')
    run(10_000, () => frame({ face: null }))
    expect(view().problem).toMatch(/eyes were only visible 0 %/)
  })
  it('saves nothing without signals', () => {
    rec.run('go')
    run(20_000, () => null)
    expect(view().problem).toMatch(/nothing was saved/)
    expect(saved()).toEqual([])
  })
  it('does not start without a camera', () => {
    core.state.camera = 'busy'
    rec.run('go')
    expect(view()).toMatchObject({ phase: 'ready' })
    expect(view().problem).toMatch(/camera/)
  })
  it('deletes everything', () => {
    rec.run('go')
    run(20_000)
    expect(saved()).toEqual(['palm-near.json'])
    rec.run('delete')
    expect(saved()).toEqual([])
    expect(view().steps.some((s) => s.done)).toBe(false)
  })
  it('writes JSON made of numbers and known words only', () => {
    rec.run('go')
    run(20_000)
    expect(saved()).toEqual(['palm-near.json'])
    const strings = new Set<string>()
    const walk = (v: unknown): void => {
      if (typeof v === 'string') strings.add(v)
      else if (v && typeof v === 'object') Object.values(v).forEach(walk)
    }
    walk(load('palm-near').frames)
    expect([...strings]).toEqual([])
  })
})

describe('recorded frames cannot carry a picture', () => {
  const base = { t: 1, at: 1, ms: {}, latency: 1, fps: 1, light: 1 }
  it('drops unknown fields', () => {
    expect(recFrame.parse({ ...base, image: 'data:image/png;base64,AAAA', extra: { pixels: [1, 2] } })).toEqual({ ...base, extra: {} })
  })
  it('refuses lists of any other size and free text', () => {
    expect(recFrame.safeParse({ ...base, faceRaw: { points: new Array(640 * 480).fill(1), shapes: new Array(52).fill(0), matrix: new Array(16).fill(0) } }).success).toBe(false)
    expect(recFrame.safeParse({ ...base, extra: { gestures: [{ name: 'something', score: 1 }] } }).success).toBe(false)
  })
})

describe('live view explanations', () => {
  const play = (steps: [HandPose, number][]): string[] => {
    const air = new AirEngine(defaultSettings().air)
    const o = new Observer()
    let t = 1000
    for (const [pose, frames] of steps) for (let i = 0; i < frames; i++) {
      t += 33
      const f = { t, latency: 1, fps: 30, light: 0.5, hands: [{ score: 0.9, right: true, points: synthHand(pose) }] }
      o.events([...air.frame(f, t), ...air.tick(t)], t)
      o.frame(f, t, { ...air.state, scrollOff: false, swipe: air.swipes.best })
    }
    return o.history.map((h) => h.text)
  }
  it('says how far a pinch was from a click', () => {
    const near = { pose: 'point', pinch: 'index', gap: 0.36 } as const
    expect(play([[{ pose: 'point' }, 10], [near, 5], [{ pose: 'point' }, 3]])[0]).toBe('Pinch not reached: gap 0.36, needs 0.3')
  })
  it('names the sign it sees and how sure it is', () => {
    const o = new Observer()
    o.frame({ t: 0, latency: 1, fps: 30, light: 0.5, hands: [{ score: 0.9, right: true, points: synthHand({ pose: 'two' }) }] }, 0, { engaged: true, frozen: false, scrollOff: false, swipe: { id: 'swipeLeft', score: 0.6 } })
    expect(o.gesture.name).toBe('Two fingers')
    expect(o.gesture.checks[0]).toMatchObject({ text: expect.stringMatching(/^Two fingers \d+ %$/) as string, ok: true })
    expect(o.gesture.checks.at(-1)).toEqual({ text: 'Swipe left 60 %', ok: false })
  })
  it('reports a normal scroll', () => {
    expect(play([[{ pose: 'palm' }, 16], [{ pose: 'two' }, 5]])[0]).toBe('Scroll started')
  })
})

describe('replay', () => {
  const step = (o: Partial<Step>): Step => ({ id: 'x', group: 'hands', title: 'x', how: '', kind: 'hold', label: 'none', cues: [], seconds: 6, needs: null, rates: { face: 0, hands: 30, phone: 1.5 }, extra: '', dots: [], ...o })
  const settings = defaultSettings()
  const go = (r: Recording, part: 'tune' | 'held' = 'tune') => replay({ recordings: [r], part, air: settings.air, guard: settings.guard, templates: [] })
  const f = (t: number, o: object): Recording['frames'][number] => ({ t, at: t, ms: {}, latency: 1, fps: 30, light: 0.5, idle: 60_000, ...o })
  const hand = (p: HandPose) => ({ hands: [{ score: 0.9, right: true, points: synthHand(p) }] })
  const cues = (id: string, label: string, n: number, ms: number, make: (i: number, u: number) => object): Recording => ({
    step: step({ id, title: id, group: id.startsWith('phone') ? 'phone' : 'hands', kind: 'cues', cues: Array.from({ length: n }, () => ({ label, text: '', ms })) }), startedAt: 0, endedAt: n * ms, camera: '', commands: [],
    marks: Array.from({ length: n }, (_, i) => ({ t: i * ms, index: i, label })), frames: Array.from({ length: Math.floor((n * ms) / 33) }, (_, k) => f(k * 33, make(Math.floor((k * 33) / ms), ((k * 33) % ms) / ms)))
  })

  it('counts clicks per prompt and keeps three of ten aside', () => {
    // Every second prompt is ignored.
    const r = cues('click', 'pinch', 10, 1900, (i, u) => hand({ pose: 'point', ...(i % 2 === 0 && u > 0.3 && u < 0.6 ? { pinch: 'index' as const } : {}) }))
    expect(go(r)[0]).toMatchObject({ hits: 3, of: 7, wrong: 0 })
    expect(go(r, 'held')[0]).toMatchObject({ hits: 2, of: 3 })
  })
  it('measures a palm from the moment the hand is seen', () => {
    const r = cues('palm-near', 'palm-straight', 6, 2600, (_, u) => (u > 0.2 && u < 0.7 ? hand({ pose: 'palm' }) : { hands: [] }))
    const [row] = go(r)
    expect(row).toMatchObject({ hits: 4, of: 4 })
    expect(row!.delayMs).toBeGreaterThanOrEqual(90)
    expect(row!.delayMs).toBeLessThan(150)
  })
  it('counts false triggers per minute', () => {
    const r: Recording = { step: step({ id: 'typing', title: 'Typing' }), startedAt: 0, endedAt: 60_000, camera: '', commands: [], marks: [], frames: Array.from({ length: 1800 }, (_, k) => f(k * 33.3, { ...hand({ pose: 'palm' }), phone: { visible: false, confidence: 0 } })) }
    const [typing, phone] = go(r)
    expect(typing!.wrong).toBeGreaterThan(0)
    expect(typing!.minutes).toBeCloseTo(0.7)
    expect(phone).toMatchObject({ area: 'Phone', wrong: 0 })
  })
  it('notices a phone only when the detector does', () => {
    const phone = (visible: boolean) => cues('phone-one', 'phone', 1, 8000, () => ({ face: synthFace(), phone: { visible, confidence: visible ? 0.8 : 0.3 } }))
    expect(go(phone(true)).find((r) => r.name === 'phone-one')).toMatchObject({ hits: 1, of: 1 })
    expect(go(phone(false)).find((r) => r.name === 'phone-one')).toMatchObject({ hits: 0, of: 1 })
  })
  it('reports what recordings hold since format 2, and keeps the last part aside', () => {
    const points = synthHand({ pose: 'palm' })
    const make = (k: number) => ({
      ...hand({ pose: 'palm' }), face: synthFace({ signs: { brows: [0.05, 0.08, 0.08], lids: [0.1, 0.1], smile: 0, up: 0 } }),
      nets: { rough: [{ score: 0.95, points }], fine: [{ hand: 0, joints: points.map(([x, y]) => [x, y, k <= 700 ? 0.9 : 0.1]) }] },
      body: Array.from({ length: 8 }, (_, j) => [0.5, 0.5, j < 2 ? 0.9 : 0.1]),
      sight: { at: k * 33, face: synthFace() }, room: { display: null, place: 'p1', phone: false },
      things: [{ kind: 'drink', score: 0.8, held: true, box: [0, 0, 0.1, 0.1] }], around: [{ name: 'couch', score: 0.7, box: [0, 0, 1, 0.5] }]
    })
    const r: Recording = { format: 2, places: [{ id: 'p1', name: 'Window' }], step: step({ id: 'look-room', title: 'Room', group: 'eyes' }), startedAt: 0, endedAt: 33_000, camera: '', commands: [], marks: [], frames: Array.from({ length: 1000 }, (_, k) => f(k * 33, make(k))) }
    // Saved and read back, every part has to pass the same gate as from the camera window.
    expect(recFrame.safeParse(r.frames[0]).data).toMatchObject({ nets: { fine: [{ hand: 0 }] }, around: [{ name: 'couch' }] })
    const of = (part: 'tune' | 'held', name: string) => go(r, part).find((x) => x.name === name)
    expect(of('tune', 'Finer network, joints it is sure of')).toMatchObject({ hits: 21 * 701, of: 21 * 701 })
    expect(of('held', 'Finer network, joints it is sure of')!.hits).toBeLessThanOrEqual(21)
    expect(of('tune', 'Both networks on one picture')!.note).toContain('0.0 %')
    expect(of('tune', 'Both shoulders')).toMatchObject({ hits: 701, of: 701 })
    expect(of('tune', 'Both wrists')).toMatchObject({ hits: 0 })
    expect(of('tune', 'Room, meets')!.note).toBe('Window 100 %')
    expect(of('tune', 'Room')!.note).toBe('Bottle or cup 100 %, Sofa 100 %')
    expect(of('tune', 'Room, no sign meant')).toMatchObject({ wrong: 0 })
  })
  it('tells two recorded displays apart', () => {
    const dots = (d: typeof shown[number], where: (x: number, y: number) => [number, number]): Recording => {
      const s = buildScript([d], []).find((x) => x.kind === 'dots')!
      return { step: { ...s, title: d.primary ? 'main' : 'other', id: d.primary ? 'main' : 'other' }, startedAt: 0, endedAt: 13_000, camera: '', commands: [], marks: s.dots.map((_, i) => ({ t: i * 1000, index: i, label: 'dot' })), frames: s.dots.flatMap(([x, y], i) => Array.from({ length: 20 }, (_, k) => f(i * 1000 + k * 40, { face: synthFace({ gaze: gazeFeatures(...where(x, y)) }) }))) }
    }
    const rows = replay({ recordings: [dots(shown[0]!, (x, y) => [x, y]), dots(shown[1]!, (x, y) => [1.2 + x * 0.8, y])], part: 'tune', air: settings.air, guard: settings.guard, templates: [] })
    for (const name of ['main', 'other']) expect(rows.find((r) => r.name === `Place: ${name}`)).toMatchObject({ hits: 40, of: 40 })
  })
})
