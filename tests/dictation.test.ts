import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RATE, Segments } from '../src/engine/segments'
import type { Core } from '../src/main/core'
import { SpeechController } from '../src/main/speech/controller'
import { cleanUp } from '../src/main/speech/text'
import { RecordingActuator } from '../src/main/win32/actuator'
import { defaultSettings } from '../src/shared/settings'

const tone = (s: number, v = 0.2) => Float32Array.from({ length: s * RATE }, (_, i) => Math.sin(i / 5) * v)
const feed = (s: Segments, pcm: Float32Array) => {
  const out: Float32Array[] = []
  for (let i = 0; i < pcm.length; i += 3200) out.push(...s.push(pcm.slice(i, i + 3200)))
  return out
}

describe('cutting speech while it is spoken', () => {
  it('cuts in a pause once there is enough, and loses nothing', () => {
    const s = new Segments()
    const parts = [tone(4), tone(1, 0), tone(3), tone(1, 0.001), tone(2)]
    const cut = parts.flatMap((p) => feed(s, p))
    expect(cut).toHaveLength(1)
    // In the middle of the second pause, not in the first, which comes too early.
    expect(cut[0]!.length / RATE).toBeGreaterThan(8.1)
    expect(cut[0]!.length / RATE).toBeLessThan(8.9)
    expect(cut[0]!.length + s.end().length).toBe(11 * RATE)
  })
  it('works for a whisper and for somebody who never pauses', () => {
    const quiet = new Segments()
    expect(feed(quiet, tone(7, 0.02))).toHaveLength(0)
    expect(feed(quiet, tone(1, 0.0005))).toHaveLength(1)
    expect(feed(new Segments(), tone(30)).length).toBe(1)
  })
})

describe('dictation', () => {
  let core: Core
  let speech: SpeechController
  let act: RecordingActuator
  let ready = true
  const run = vi.fn<(pcm: Float32Array, languages: string[]) => Promise<string[] | null>>()
  beforeEach(() => {
    ready = true
    act = new RecordingActuator({ x: 0, y: 0 })
    core = { settings: defaultSettings(), state: { paused: false, lips: { phase: 'idle', text: '' }, dictated: null }, actuator: act, now: () => 0, changed: () => {} } as unknown as Core
    core.settings.features.lips = true
    run.mockReset()
    speech = new SpeechController(core, { lips: () => [] } as never, { start: vi.fn(), stop: vi.fn(), run }, { start: vi.fn(), stop: vi.fn() }, () => ready, () => {})
  })
  const say = (pcm: Float32Array) => { for (let i = 0; i < pcm.length; i += 3200) speech.onChunk(pcm.slice(i, i + 3200)) }

  it('writes down the first part before the key is let go, and types the parts in order', async () => {
    let first!: (t: string[]) => void
    run.mockImplementationOnce(() => new Promise((r) => (first = r))).mockResolvedValueOnce(['second part'])
    speech.startDictation()
    say(tone(7)); say(tone(1, 0)); say(tone(2))
    expect(run).toHaveBeenCalledTimes(1)
    speech.stopDictation()
    const end = speech.onAudioEnd(null)
    expect(run).toHaveBeenCalledTimes(2)
    first(['First part.'])
    await end
    expect(act.log).toEqual(['type First part. Second part.'])
    expect(core.state.dictated!.seconds).toBe(10)
  })
  it.each([
    ['a silent microphone', tone(2, 0), 'The microphone is silent'],
    ['a short press', tone(0.1), 'Too short'],
    ['sound without words', tone(2), 'no words']
  ])('gives the reason for %s', async (_, pcm, why) => {
    run.mockResolvedValue([''])
    speech.startDictation()
    say(pcm)
    speech.stopDictation()
    await speech.onAudioEnd(null)
    expect(core.state.lips.text).toContain(why)
    expect(act.log).toEqual([])
  })
  it('gives the reason when the model is missing or stops', async () => {
    ready = false
    speech.startDictation()
    expect(core.state.lips.text).toContain('Download')
    ready = true
    run.mockResolvedValue(null)
    speech.startDictation()
    say(tone(2))
    speech.stopDictation()
    await speech.onAudioEnd(null)
    expect(core.state.lips.text).toContain('stopped')
  })
  it('types nothing after a pause', async () => {
    let done!: (t: string[]) => void
    run.mockImplementation(() => new Promise((r) => (done = r)))
    speech.startDictation()
    say(tone(2))
    speech.stopDictation()
    const end = speech.onAudioEnd(null)
    core.state.paused = true
    done(['secret'])
    await end
    expect(act.log).toEqual([])
  })
  it('turns spoken line breaks into real ones, but only between pauses', () => {
    expect(cleanUp('Hallo Anna, neuer Absatz, wie geht es dir?')).toBe('Hallo Anna\n\nWie geht es dir?')
    expect(cleanUp('First point. New line. second point.')).toBe('First point.\nSecond point.')
    expect(cleanUp('This is a new line of work.')).toBe('This is a new line of work.')
  })
})
