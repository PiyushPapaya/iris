import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ALSO, ANSWERS_SAID, understand, type Target } from '../src/engine/commands'
import type { Core } from '../src/main/core'
import { launchTarget, openWindow, usable } from '../src/main/speech/apps'
import { SpeechController } from '../src/main/speech/controller'
import { classify, modeRules } from '../src/main/guard/rules'
import { RecordingActuator } from '../src/main/win32/actuator'
import { defaultSettings } from '../src/shared/settings'

const APPS = ['Access', 'Arduino IDE', 'Blender 5.3.1.0', 'Calculator', 'Camera', 'Canva', 'CapCut', 'Claude', 'Clock', 'Excel', 'Explorer', 'Google Chrome', 'Google Calendar', 'KiCad 10.0', 'KiCad 10.0 Command Prompt', 'Media Player', 'Microsoft Teams', 'Notepad', 'Notion', 'Obsidian', 'OneDrive', 'OneNote', 'Outlook', 'Outlook (classic)', 'Paint', 'Photos', 'PowerPoint', 'Settings', 'Slack', 'Spotify', 'Steam', 'Terminal', 'Visual Studio Code', 'WhatsApp', 'Word', 'Zen Browser']
const lips = defaultSettings().lips.commands
const base: Target[] = [
  ...lips.map((c): Target => ({ kind: 'command', id: c.id, label: c.label, says: [c.label, ...(ALSO[c.id] ?? [])] })),
  { kind: 'mode', id: 'maths', label: 'Mathe', says: ['Mathe', 'Lernmodus Mathe', 'starte Mathe', 'Mathe lernen'] },
  ...APPS.map((name): Target => ({ kind: 'app', id: name, label: name, says: [] }))
]
const got = (...texts: string[]) => {
  const u = understand(texts, base)
  return u && (u.kind === 'park' ? `park:${u.text}` : `${u.kind}:${u.id}`)
}

describe('understanding a spoken command', () => {
  it.each([
    ['Öffne OneNote.', 'command:open-onenote'], ['Öffne One Note bitte.', 'app:OneNote'], ['Open OneNote', 'command:open-onenote'], ['Öffne Notepad.', 'app:Notepad'], ['OneNote öffnen', 'app:OneNote'],
    ['Starte mal den Arduino IDE.', 'app:Arduino IDE'], ['Öffne KiCad.', 'app:KiCad 10.0'], ['Öffne Teams', 'app:Microsoft Teams'], ['Mach Spotify an.', 'app:Spotify'], ['Open Visual Studio Code.', 'app:Visual Studio Code'], ['Öffne Zen.', 'app:Zen Browser'], ['Öffne Outlook.', 'app:Outlook'], ['Öffne Obsidien.', 'app:Obsidian'],
    ['next tab', 'command:next-tab'], ['Nächster Tab.', 'command:next-tab'], ['Lauter!', 'command:volume-up'], ['Bitte minimieren.', 'command:minimize'], ['Eine Seite zurück.', 'command:go-back'],
    ['Mathe.', 'mode:maths'], ['Starte Mathe.', 'mode:maths'],
    ['Merke dir, dass ich die Mail an die Uni schreiben muss.', 'park:Ich die Mail an die Uni schreiben muss.'], ['Park a thought: buy resistors', 'park:Buy resistors'], ['Notiz: Thévenin nachlesen.', 'park:Thévenin nachlesen.']
  ])('"%s" means %s', (said, want) => expect(got(said)).toBe(want))
  it.each(['', 'Ähm.', 'Der Strom fließt durch den Widerstand.', 'Öffne die Tür.', 'Open the window please.', 'Öffne.', 'OneNote ist ein gutes Programm.', 'Spotify', 'Lösche alle Dateien.', 'Öffne cmd.exe /c del C:\\', 'Shut down the computer', 'Ich habe gestern Mathe gelernt und dann gegessen.', 'Merke dir'])('"%s" does nothing', (said) => expect(got(said)).toBeNull())
  it('takes the better of two readings of the same sound', () => {
    expect(got('Nächst Tepp', 'Next tab.')).toBe('command:next-tab')
  })
  it('does nothing when two things fit equally well', () => {
    const two: Target[] = ['Editor Blau', 'Editor Grau'].map((name) => ({ kind: 'app', id: name, label: name, says: [] }))
    expect(understand(['Öffne Editor Glau'], two)).toBeNull()
  })
  it('hears an answer only while a question is open, and prefers it', () => {
    const answers = ['Good', 'Stuck', 'Need a break'].map((o): Target => ({ kind: 'answer', id: o, label: o, says: [o, ...ANSWERS_SAID[o]!] }))
    expect(understand(['Pause.'], [...answers, ...base])).toMatchObject({ kind: 'answer', id: 'Need a break' })
    expect(understand(['Pause.'], base)).toMatchObject({ kind: 'command' })
    expect(understand(['Ich stecke fest.'], [...answers, ...base])).toMatchObject({ kind: 'answer', id: 'Stuck' })
    expect(understand(['Ich stecke fest.'], base)).toBeNull()
  })
})

describe('apps of the Start menu', () => {
  it('leaves out links, manuals and uninstallers', () => {
    expect(usable([{ Name: 'OneNote', AppID: 'Microsoft.Office.ONENOTE.EXE.15' }, { Name: 'Node.js website', AppID: 'https://nodejs.org/' }, { Name: '7-Zip Help', AppID: '{6D}\\7-zip.chm' }, { Name: 'Uninstall Node.js', AppID: 'x' }]).map((a) => a.name)).toEqual(['OneNote'])
  })
  it('never starts an address, a file or a share, whatever an id says', () => {
    expect(usable([{ Name: 'Game', AppID: 'steam://rungameid/1' }, { Name: 'File', AppID: 'file:///C:/x.exe' }, { Name: 'Share', AppID: '\\\\host\\x.exe' }])).toEqual([])
    for (const id of ['file:///C:/x.exe', 'steam://run/1']) expect(launchTarget(id)).toMatch(/^shell:AppsFolder\\/)
  })
  it('starts the id Windows gave, and finds a window that is already open', () => {
    expect(launchTarget('Microsoft.Office.ONENOTE.EXE.15')).toBe('shell:AppsFolder\\Microsoft.Office.ONENOTE.EXE.15')
    const windows = [{ process: 'zen.exe' }, { process: 'onenote.exe' }]
    expect(openWindow(windows, { name: 'OneNote', id: 'a' })).toBe(windows[1])
    expect(openWindow(windows, { name: 'Zen Browser', id: 'a' })).toBe(windows[0])
    expect(openWindow(windows, { name: 'Word', id: 'a' })).toBeUndefined()
  })
})

describe('rules of a study mode', () => {
  it('count only for its own goal', () => {
    const rules = modeRules(['youtube.com', 'geogebra', 'Matlab.exe'], 'maths')
    expect(rules.map((r) => [r.field, r.pattern])).toEqual([['domain', 'youtube.com'], ['title', 'geogebra'], ['process', 'matlab.exe']])
    const w = { hwnd: 1, process: 'matlab.exe', path: '', title: 'x' }
    expect(classify(w, rules, 'maths').cls).toBe('work')
    expect(classify(w, rules, 'physics').cls).toBe('neutral')
  })
})

describe('speaking a command', () => {
  let core: Core
  let act: RecordingActuator
  let now = 0
  const asr = vi.fn<(pcm: Float32Array, languages: string[]) => Promise<string[] | null>>()
  const done = vi.fn()
  let speech: SpeechController
  beforeEach(() => {
    now = 1000
    act = new RecordingActuator({ x: 0, y: 0 })
    core = { settings: defaultSettings(), state: { paused: false, lips: { phase: 'idle', text: '' }, dictated: null }, actuator: act, now: () => now, changed: () => {} } as unknown as Core
    core.settings.features.lips = true
    asr.mockReset()
    done.mockReset()
    speech = new SpeechController(core, { lips: () => [] } as never, { start: vi.fn(), stop: vi.fn(), run: asr }, { start: vi.fn(), stop: vi.fn() }, () => true, () => {}, { targets: () => base, run: done })
  })
  const later = (ms: number) => {
    now = 1000 + ms
    speech.tick()
  }
  const say = async (...texts: string[]) => {
    asr.mockResolvedValue(texts)
    speech.startCommand()
    speech.onChunk(Float32Array.from({ length: 32_000 }, (_, i) => Math.sin(i / 5) * 0.2))
    speech.stopDictation()
    await speech.onAudioEnd(null)
  }
  it('shows it for a moment, then does it once', async () => {
    await say('Öffne Obsidian.', 'Open obsidian.')
    expect(asr.mock.calls[0]![1]).toEqual(['de', 'en'])
    expect(core.state.lips.text).toBe('Obsidian')
    later(500)
    expect(done).not.toHaveBeenCalled()
    later(750)
    later(800)
    expect(done).toHaveBeenCalledOnce()
    expect(done.mock.calls[0]![0]).toMatchObject({ kind: 'app', id: 'Obsidian' })
  })
  it('can be called off in that moment', async () => {
    await say('next tab')
    expect(speech.cancelable).toBe(true)
    speech.cancel()
    later(2000)
    expect(done).not.toHaveBeenCalled()
  })
  it('never types a command that was spoken while the last one was still understood', async () => {
    let first!: (t: string[]) => void
    asr.mockImplementationOnce(() => new Promise((r) => (first = r))).mockResolvedValue(['Öffne Obsidian.'])
    const tone = Float32Array.from({ length: 32_000 }, (_, i) => Math.sin(i / 5) * 0.2)
    speech.startCommand()
    speech.onChunk(tone)
    speech.stopDictation()
    const old = speech.onAudioEnd(null)
    speech.startCommand()
    first(['next tab'])
    await old
    speech.onChunk(tone)
    speech.stopDictation()
    await speech.onAudioEnd(null)
    later(2000)
    expect(act.log).toEqual([])
    expect(done.mock.calls.map(([u]) => (u as { id: string }).id)).toEqual(['Obsidian'])
  })
  it('does nothing without a match, and never types the words', async () => {
    await say('Der Strom fließt durch den Widerstand.')
    later(2000)
    expect(done).not.toHaveBeenCalled()
    expect(act.log).toEqual([])
  })
})
