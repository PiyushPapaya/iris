import { RATE, join } from '../../engine/segments'
import { correct, wordErrors } from '../../engine/words'
import { SENTENCES } from '../../shared/sentences'
import type { SpeechTestView } from '../../shared/state'
import type { Core } from '../core'
import type { Recorder } from './controller'
import type { Transcriber } from './host'

const LONGEST = RATE * 40

export interface Candidate { id: string; label: string; asr: Transcriber; languages: string[] }

/** Measures dictation: the user reads sentences, every installed model writes down the same sound. The sound only stays in memory. */
export class SpeechTest {
  private takes: Float32Array[] = []
  private parts: Float32Array[] = []
  private round = 0

  constructor(private readonly core: Core, private readonly mic: Recorder, private readonly models: () => Candidate[], private readonly save: (r: SpeechTestView) => void) {}

  get active(): boolean {
    return this.core.state.speechTest !== null
  }
  open(room: SpeechTestView['room']): void {
    this.round++
    this.takes = []
    this.core.state.speechTest = { room, step: 0, total: SENTENCES.length, sentence: SENTENCES[0]!, phase: 'ready', problem: null, results: [], wrong: [], open: false, loud: 0 }
    this.core.changed()
  }
  close(): void {
    this.round++
    if (this.core.state.speechTest?.phase === 'recording') this.mic.stop()
    this.takes = []
    this.parts = []
    this.core.state.speechTest = null
    this.core.changed()
  }
  record(on: boolean): void {
    const t = this.core.state.speechTest
    if (!t || t.phase !== (on ? 'ready' : 'recording')) return
    if (on) {
      this.parts = []
      Object.assign(t, { phase: 'recording', problem: null, open: false })
      this.mic.start()
    } else this.mic.stop()
    this.core.changed()
  }
  /** Again, because of a slip of the tongue. */
  back(): void {
    const t = this.core.state.speechTest
    if (!t || t.phase !== 'ready' || t.step === 0) return
    this.takes.pop()
    t.step--
    t.sentence = SENTENCES[t.step]!
    this.core.changed()
  }
  onChunk(pcm: Float32Array): void {
    if (this.core.state.speechTest?.phase !== 'recording') return
    this.parts.push(pcm)
    if (!this.core.state.speechTest.open) {
      this.core.state.speechTest.open = true
      this.core.changed()
    }
    // The window may be gone while the button was held.
    if (this.parts.reduce((n, p) => n + p.length, 0) > LONGEST) this.record(false)
  }

  async onAudioEnd(error: string | null): Promise<void> {
    const t = this.core.state.speechTest
    if (!t || t.phase !== 'recording') return
    const pcm = join(this.parts)
    const peak = pcm.reduce((p, v) => Math.max(p, Math.abs(v)), 0)
    t.phase = 'ready'
    if (error || pcm.length < RATE || peak < 0.0015) t.problem = error ?? (pcm.length < RATE ? 'Too short. Hold the button until you have read it' : 'The microphone is silent')
    else {
      t.loud += peak / t.total
      this.takes.push(pcm.map((v) => v * Math.min(30, 0.7 / peak)))
      t.step++
      if (t.step < t.total) t.sentence = SENTENCES[t.step]!
      else await this.measure(t)
    }
    this.core.changed()
  }

  private async measure(t: SpeechTestView): Promise<void> {
    const round = this.round
    t.phase = 'working'
    this.core.changed()
    const own = this.core.settings.dictation.words
    const takes = this.takes
    for (const m of this.models()) {
      m.asr.start()
      // Loading is not part of the time.
      await m.asr.run(new Float32Array(RATE), m.languages)
      const r = { id: m.id, label: m.label, errors: 0, corrected: 0, words: 0, ms: 0, seconds: 0 }
      for (const [i, pcm] of takes.entries()) {
        const from = performance.now()
        const got = (await m.asr.run(pcm, m.languages))?.[0]
        if (round !== this.round) return m.asr.stop()
        if (got === undefined) break
        const fixed = correct(got, own)
        const e = wordErrors(SENTENCES[i]!, got)
        r.errors += e.errors
        r.words += e.words
        r.corrected += wordErrors(SENTENCES[i]!, fixed).errors
        r.ms += performance.now() - from
        r.seconds += pcm.length / RATE
        if (wordErrors(SENTENCES[i]!, fixed).errors > 0) t.wrong.push({ model: m.label, want: SENTENCES[i]!, got: fixed })
      }
      m.asr.stop()
      if (round !== this.round) return
      if (r.words > 0) t.results.push(r)
      this.core.changed()
    }
    this.takes = []
    t.phase = 'done'
    this.save(t)
  }
}
