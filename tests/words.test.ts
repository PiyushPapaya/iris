import { describe, expect, it, vi } from 'vitest'
import { correct, edits, numberWord, wordErrors } from '../src/engine/words'
import type { Core } from '../src/main/core'
import { SpeechTest } from '../src/main/speech/test'
import { SENTENCES } from '../src/shared/sentences'
import { defaultSettings } from '../src/shared/settings'
import type { SpeechTestView } from '../src/shared/state'

describe('word errors', () => {
  it('counts what differs, not how numbers and signs are written', () => {
    expect(wordErrors('Um zehn Uhr, zwanzig Dezibel und fünf Prozent.', 'um 10 Uhr 20 dB und 5 %')).toEqual({ errors: 0, words: 8 })
    expect(wordErrors('Der Strom fließt.', 'Der Sturm fliesst durch')).toEqual({ errors: 2, words: 3 })
    expect(edits('kitten', 'sitting')).toBe(3)
  })
  it.each([[1, 'eins'], [21, 'einundzwanzig'], [100, 'einhundert'], [4892, 'viertausendachthundertzweiundneunzig']])('writes %i', (n, w) => expect(numberWord(n)).toBe(w))
})

const OWN = ['Thévenin', 'Impedanz', 'Moodle', 'Faltungssatz', 'Kirchhoffsche Knotenregel', 'Fouriertransformation', 'Piyush', 'Gate', 'I2C'].map((word) => ({ word, heard: word === 'Thévenin' ? 'Tüfnin, Tifnin' : word === 'Impedanz' ? 'MPT-NZ' : word === 'Gate' ? 'Gaid' : '' }))
describe('own words', () => {
  it.each([
    ['Nach dem Satz von TÜFNIN gilt das.', 'Nach dem Satz von Thévenin gilt das.'],
    ['Nach dem Satz von Tevenin gilt das.', 'Nach dem Satz von Thévenin gilt das.'],
    ['Zuerst die MPT-NZ, dann der Strom.', 'Zuerst die Impedanz, dann der Strom.'],
    ['Die Fauriertransformation und der Faltungs Satz.', 'Die Fouriertransformation und der Faltungssatz.'],
    ['Die Kirchhoffs-CHE-Knotenregel gilt.', 'Die Kirchhoffsche Knotenregel gilt.'],
    ['Lade es in moodle hoch, sagt Piusch.', 'Lade es in Moodle hoch, sagt Piyush.'],
    ['Zwischen Gaid und Source.', 'Zwischen Gate und Source.']
  ])('repairs "%s"', (said, want) => expect(correct(said, OWN)).toBe(want))
  it.each(['Das Bild hängt gerade an der Wand.', 'Der Umsatz stieg, und die Distanz blieb gleich.', 'Die Transformation gelang.', 'Er ging mit der Puppe zum Modell.'])('leaves "%s" alone', (s) => expect(correct(s, OWN)).toBe(s))
  it('changes nothing in the sentences of the test that were written right', () => {
    for (const s of SENTENCES) expect(wordErrors(s, correct(s, OWN)).errors).toBe(0)
  })
})

describe('the reading test', () => {
  const rig = (answers: Record<string, (i: number) => string>) => {
    const core = { state: { speechTest: null as SpeechTestView | null }, settings: defaultSettings(), changed: vi.fn() } as unknown as Core
    const mic = { start: vi.fn(), stop: vi.fn() }
    const stops: string[] = []
    const save = vi.fn()
    const test = new SpeechTest(core, mic, () => Object.entries(answers).map(([id, say]) => {
      let i = -1
      return { id, label: id, languages: ['de'], asr: { start: () => {}, stop: () => void stops.push(id), run: () => Promise.resolve([say(i++)]) } }
    }), save)
    const read = async (seconds = 2, level = 0.3) => {
      test.record(true)
      test.onChunk(new Float32Array(16_000 * seconds).fill(level))
      test.record(false)
      await test.onAudioEnd(null)
    }
    return { core, test, read, stops, save }
  }
  it('gives both models the same sound and counts their errors', async () => {
    const r = rig({ good: (i) => SENTENCES[i] ?? '', bad: (i) => (SENTENCES[i] ?? '').replace('Thévenin', 'Tevenin').replace('Diode', 'Triode') })
    r.core.settings.dictation.words = [{ word: 'Thévenin', heard: '' }]
    r.test.open('quiet')
    for (const _ of SENTENCES) await r.read()
    const t = r.core.state.speechTest!
    expect(t.phase).toBe('done')
    expect(t.results.map(({ id, errors, corrected }) => ({ id, errors, corrected }))).toEqual([{ id: 'good', errors: 0, corrected: 0 }, { id: 'bad', errors: 2, corrected: 1 }])
    expect(t.wrong).toHaveLength(1)
    expect(r.stops).toEqual(['good', 'bad'])
    expect(r.save).toHaveBeenCalledOnce()
  })
  it('asks again after a silent or short take, and takes one back', async () => {
    const r = rig({})
    r.test.open('noisy')
    await r.read(0.2)
    expect(r.core.state.speechTest).toMatchObject({ step: 0, phase: 'ready' })
    await r.read(2, 0.001)
    expect(r.core.state.speechTest!.problem).toContain('silent')
    await r.read()
    expect(r.core.state.speechTest!.step).toBe(1)
    r.test.back()
    expect(r.core.state.speechTest!.step).toBe(0)
  })
  it('stops when it is closed in the middle', async () => {
    const r = rig({ a: (i) => SENTENCES[i] ?? '' })
    r.test.open('quiet')
    for (const _ of SENTENCES.slice(1)) await r.read()
    const last = r.read()
    r.test.close()
    await last
    expect(r.core.state.speechTest).toBeNull()
    expect(r.save).not.toHaveBeenCalled()
  })
})
