import { WebSocket } from 'ws'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Bridge, newToken, proofOf } from '../src/main/bridge'
import { cleanUp } from '../src/main/speech/text'
import { DEFAULT_RULES, defaultSettings, migrateSettings, SETTINGS_VERSION } from '../src/shared/settings'
import { pillKind } from '../src/shared/pill'
import type { MinuteDot, SessionRecord, UiState } from '../src/shared/state'
import { bucket, week } from '../src/shared/stats'

describe('settings migration', () => {
  it('starts from defaults with nothing or rubbish', () => {
    for (const raw of [undefined, null, 'x', [], 7]) expect(migrateSettings(raw)).toEqual(defaultSettings())
  })
  it('moves the dim strength of files without a version', () => {
    const s = migrateSettings({ general: { dim: 0.5 }, gaze: { dwellMs: 500 } })
    expect(s.version).toBe(SETTINGS_VERSION)
    expect(s.gaze).toMatchObject({ dim: 0.5, dwellMs: 500 })
  })
  it('replaces only the broken field', () => {
    const s = migrateSettings({ version: 1, guard: { mode: 'ruthless', screenChecks: true }, air: { sensitivity: 99, scrollSpeed: 2 } })
    expect(s.guard).toMatchObject({ mode: 'escalate', screenChecks: true })
    expect(s.air).toMatchObject({ sensitivity: 1, scrollSpeed: 2 })
  })
  it('drops one bad rule and keeps the others', () => {
    const mine = { id: 'a', field: 'site', pattern: 'mine', cls: 'work', source: 'user' }
    expect(migrateSettings({ version: SETTINGS_VERSION, guard: { rules: [mine, { id: 'b' }, DEFAULT_RULES[0]] } }).guard.rules).toEqual([mine, DEFAULT_RULES[0]])
  })
  it('teaches older settings the start page of YouTube, once', () => {
    const rules = migrateSettings({ version: 2, guard: { rules: [] } }).guard.rules
    expect(rules.map((r) => r.pattern)).toEqual(['=youtube', 'youtube.com/$', 'youtube.com/feed'])
    expect(migrateSettings({ version: SETTINGS_VERSION, guard: { rules: [] } }).guard.rules).toEqual([])
  })
  it('survives a file from a newer version', () => {
    expect(migrateSettings({ version: 9, features: { gaze: true }, future: 1 })).toMatchObject({ version: SETTINGS_VERSION, features: { gaze: true } })
  })
})

describe('statistics', () => {
  const now = new Date(2026, 5, 10, 12).getTime()
  const record = (daysAgo: number, o: Partial<SessionRecord> = {}): SessionRecord => ({
    id: 'x', goal: 'g', startedAt: now - daysAgo * 86_400_000, endedAt: 0, plannedMin: 50, mode: 'adaptive', places: ['laptop'], focused: 100, drift: 10, away: 0, unknown: 0,
    onBreak: 0, longest: 60, strikes: [], distractions: {}, minutes: [], falseAlarms: 0, finished: null, early: false, ...o
  })
  it('sums the last seven days only', () => {
    const w = week([record(0), record(6, { longest: 90 }), record(7), record(30)], now)
    expect(w).toMatchObject({ focused: 200, drift: 20, longest: 90 })
    expect(w.days.map((d) => d.focused)).toEqual([100, 0, 0, 0, 0, 0, 100])
  })
  it('leaves out strikes that were wrong and ranks distractions', () => {
    const s = (wrong: boolean) => ({ id: 's', at: 0, label: '', reason: '', wrong })
    const w = week([record(0, { strikes: [s(true), s(false)], distractions: { YouTube: 30, Reddit: 90 } }), record(1, { distractions: { YouTube: 80 } })], now)
    expect(w.strikes).toBe(1)
    expect(w.distractions).toEqual([['YouTube', 110], ['Reddit', 90]])
  })
  it('finds the hour of the drift', () => {
    const minutes: MinuteDot[] = [{ s: 'f', reason: '' }, { s: 'd', reason: '' }]
    expect(week([record(0, { minutes })], now).hours[12]).toBe(60)
  })
  it('shares dots in long sessions and shows the worst minute', () => {
    const minutes = Array.from({ length: 240 }, (_, i): MinuteDot => ({ s: i === 7 ? 'd' : 'f', reason: '' }))
    const dots = bucket(minutes)
    expect(dots).toHaveLength(120)
    expect(dots[3]).toMatchObject({ dot: { s: 'd' }, from: 7, to: 8 })
  })
})

describe('dictated text', () => {
  it('fixes spacing, capitals and filler sounds', () => {
    expect(cleanUp('  um, hello   there , uh how are you?  fine')).toBe('Hello there, how are you? Fine.')
    expect(cleanUp('ähm das ist ein test')).toBe('Das ist ein test.')
  })
  it('keeps real words that look like fillers', () => {
    expect(cleanUp('er kommt um acht')).toBe('Er kommt um acht.')
  })
  it('gives nothing for nothing', () => {
    expect(cleanUp(' uhm ')).toBe('')
  })
})

describe('pill priority', () => {
  const ui = (o: object): UiState => ({ settings: defaultSettings(), session: null, hint: null, lips: { phase: 'idle' }, paused: false, air: { engaged: false }, gaze: { calibrated: false }, camera: 'on', ...o }) as unknown as UiState
  const session = { step: 'none', notice: null, question: null }
  it('goes Nudge, Lips, Hand, Session, Gaze, Idle', () => {
    const all = { session: { ...session, step: 'nudge' }, lips: { phase: 'watching' }, air: { engaged: true }, gaze: { calibrated: true } }
    expect(pillKind(ui(all))).toBe('nudge')
    expect(pillKind(ui({ ...all, session }))).toBe('lips')
    expect(pillKind(ui({ session, air: { engaged: true } }))).toBe('hand')
    expect(pillKind(ui({ session }))).toBe('session')
    const s = ui({ gaze: { calibrated: true } })
    s.settings.features.gaze = true
    expect(pillKind(s)).toBe('gaze')
    expect(pillKind(ui({}))).toBe('idle')
  })
  it('stays a way out while a cover is up', () => {
    expect(pillKind(ui({ session: { ...session, step: 'block' } }))).toBe('session')
  })
})

describe('browser link', () => {
  const token = newToken()
  const port = 47_993
  const onTab = vi.fn()
  const onConnected = vi.fn()
  let bridge: Bridge
  const open = async (origin: string) => {
    bridge = new Bridge(onTab, onConnected)
    bridge.start(port, token)
    await new Promise((r) => setTimeout(r, 50))
    const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin })
    const closed = new Promise<string>((r) => ws.on('close', () => r('closed')).on('error', () => r('refused')))
    return { ws, closed, opened: new Promise((r) => ws.on('open', r)) }
  }
  afterEach(() => {
    bridge.stop()
    vi.clearAllMocks()
  })
  it('turns web pages away', async () => {
    const { closed } = await open('https://example.com')
    expect(await closed).toBe('refused')
  })
  const pair = async (ws: WebSocket, code: string) => {
    const nonce = newToken()
    ws.send(JSON.stringify({ type: 'hello', nonce }))
    const m = await new Promise<{ nonce: string; proof: string }>((r) => ws.once('message', (d: Buffer) => r(JSON.parse(d.toString()) as never)))
    expect(m.proof === proofOf(code, 'iris', nonce, m.nonce)).toBe(code === token)
    ws.send(JSON.stringify({ type: 'proof', proof: proofOf(code, 'tab', nonce, m.nonce) }))
  }
  it('closes on a wrong code', async () => {
    const c = await open('moz-extension://x')
    await c.opened
    await pair(c.ws, newToken())
    expect(await c.closed).toBe('closed')
    expect(onConnected).not.toHaveBeenCalledWith(true)
  })
  it('closes on odd messages without falling over', async () => {
    for (const bad of [{ type: 'hello', nonce: 'ü'.repeat(32) }, { type: 'hello' }, { type: 'proof', proof: 'a'.repeat(64) }, { type: 'proof', proof: 7 }, null]) {
      const c = await open('moz-extension://x')
      await c.opened
      c.ws.send(JSON.stringify(bad))
      expect(await c.closed).toBe('closed')
      bridge.stop()
    }
    expect(onTab).not.toHaveBeenCalledWith(expect.objectContaining({ domain: expect.anything() as string }))
  })
  it('refuses a tab before pairing, and takes it after', async () => {
    const a = await open('chrome-extension://x')
    await a.opened
    a.ws.send('{"type":"tab","domain":"a.de","path":"/"}')
    expect(await a.closed).toBe('closed')
    bridge.stop()
    const b = await open('chrome-extension://x')
    await b.opened
    await pair(b.ws, token)
    await new Promise((r) => b.ws.once('message', r))
    b.ws.send('{"type":"tab","domain":"YouTube.com","path":"/shorts/1"}')
    await vi.waitFor(() => expect(onTab).toHaveBeenCalledWith({ domain: 'youtube.com', path: '/shorts/1' }))
    b.ws.close()
    await vi.waitFor(() => expect(onConnected).toHaveBeenLastCalledWith(false))
  })
})
