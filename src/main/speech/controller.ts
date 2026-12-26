import { handShape, PINCH_START } from '../../engine/hand'
import { LipRecognizer, prepare, type LipSequence, type LipTemplate, type Match } from '../../engine/lips'
import { understand, type Target, type Understood } from '../../engine/commands'
import { join, RATE, Segments } from '../../engine/segments'
import { correct } from '../../engine/words'
import type { Action } from '../../shared/settings'
import type { VisionFrame } from '../../shared/signals'
import type { LipView } from '../../shared/state'
import type { Core } from '../core'
import type { Store } from '../store'
import type { Transcriber } from './host'
import { cleanUp } from './text'

export const TAKES = 8
/** More takes made fewer commands be rejected, never more be mixed up. */
const MOST_TAKES = 24
const CANCEL_MS = 700
/** Quieter than this is a muted microphone, not a whisper. */
const SILENT = 0.0015
const LONGEST_COMMAND = RATE * 12
/** A mouth that stays within this is still: pictures of a word are 0.1 apart, of a resting mouth 0.04. */
const MOUTH_MOVES = 0.15
const MOUTH_RESTS = 700
const LONGEST_MOUTH = 6000

export interface Recorder { start(): void; stop(): void }
/** What may be said right now, and what happens then. */
export interface Voice { targets(): Target[]; run(u: Understood): void }

/** Silent commands and dictation. */
export class SpeechController {
  private templates: LipTemplate[]
  private recognizer: LipRecognizer
  private frames: LipSequence | null = null
  private until: number | null = null
  private pending: { run: () => void; at: number } | null = null
  /** Set while a command is spoken instead of a text. Its sound is kept in one piece. */
  private command: Float32Array[] | null = null
  private preview = 0
  private clearAt = 0
  private triggerSince: number | null = null
  private triggerRest = false
  private recording = false
  /** Set when the mouth itself ends the listening. */
  private ends: { from: number[] | null; last: number[] | null; still: number; moved: boolean } | null = null
  /** Thumb and index finger were seen apart since the listening began. */
  private apart = false
  /** Bumped by abort, so a dictation that was still being written is dropped. */
  private dictation = 0
  private current = 0
  private segments = new Segments()
  private pieces: Promise<string | null>[] = []
  /** Loudest sample and number of samples so far. */
  private heard = 0
  private spoken = 0

  constructor(
    private readonly core: Core,
    private readonly store: Store,
    private readonly asr: Transcriber,
    private readonly mic: Recorder,
    private readonly modelReady: () => boolean,
    private readonly run: (a: Action) => void,
    private readonly voice: Voice = { targets: () => [], run: () => {} }
  ) {
    this.templates = store.lips()
    this.recognizer = new LipRecognizer(this.templates)
    this.publish()
  }

  /** Used by the simulator. */
  install(t: LipTemplate[]): void {
    this.templates = t
    this.rebuild()
  }
  private rebuild(): void {
    this.recognizer = new LipRecognizer(this.templates)
    this.publish()
  }
  private publish(): void {
    const counts: Record<string, number> = {}
    for (const t of this.templates) counts[t.command] = (counts[t.command] ?? 0) + 1
    this.core.state.lipStats = { counts, report: this.recognizer.evaluate(), similar: this.recognizer.similarPairs() }
    this.core.changed()
  }

  private show(phase: Core['state']['lips']['phase'], text = '', forMs = 0, guesses: LipView['guesses'] = []): void {
    this.core.state.lips = { phase, text, guesses }
    this.clearAt = forMs > 0 ? this.core.now() + forMs : 0
    this.core.changed()
  }
  private label(id: string): string {
    return this.core.settings.lips.commands.find((c) => c.id === id)?.label ?? id
  }

  /** Speaking and writing down. */
  private get busy(): boolean {
    return this.recording || this.core.state.lips.phase === 'dictating' || this.core.state.lips.phase === 'transcribing'
  }
  /** True while lip frames are needed. */
  get listening(): boolean {
    return this.frames !== null
  }
  get watching(): boolean {
    return this.core.settings.features.lips && this.core.settings.lips.trigger !== 'none' && !this.core.state.paused
  }
  get needsHands(): boolean {
    return this.frames !== null || this.pending !== null
  }

  // Silent commands ---------------------------------------------------------

  /** For so long, until the key is let go (null), or until the mouth has moved and rests again. */
  startListening(forMs: number | 'mouth' | null): void {
    if (!this.core.settings.features.lips || this.core.state.paused || this.frames || this.core.state.training) return
    // One at a time: the mouth moves while somebody dictates.
    if (this.busy) return
    if (this.recognizer.commands.length === 0) return this.show('result', 'Train a command first', 2500)
    this.pending = null
    this.frames = []
    this.until = forMs === null ? null : this.core.now() + (forMs === 'mouth' ? LONGEST_MOUTH : forMs)
    this.ends = forMs === 'mouth' ? { from: null, last: null, still: this.core.now(), moved: false } : null
    this.apart = false
    this.show('listening')
  }

  stopListening(): void {
    const frames = this.frames
    if (!frames || this.core.state.training) return
    this.frames = null
    this.until = null
    const match: Match | null = this.recognizer.recognize(frames)
    const command = this.core.settings.lips.commands.find((c) => c.id === match?.command)
    if (!command) return this.show('result', "Didn't catch that", 1600)
    // A short moment in which a pinch can still call it off.
    this.pending = { run: () => this.run(command.action), at: this.core.now() + CANCEL_MS }
    this.show('result', command.label)
  }

  /** True for the short moment in which a command can still be called off. */
  get cancelable(): boolean {
    return this.pending !== null
  }
  cancel(): void {
    this.frames = null
    this.pending = null
    this.show('result', 'Cancelled', 900)
  }

  abort(): void {
    this.dictation++
    this.frames = null
    this.pending = null
    if (this.recording) {
      this.recording = false
      this.mic.stop()
    }
    if (this.core.state.lips.phase !== 'idle') this.show('idle')
  }

  onFrame(f: VisionFrame): void {
    const now = this.core.now()
    if (this.needsHands && !this.core.state.training && f.hands !== undefined) {
      const shut = f.hands.some((h) => !h.guessed && handShape(h.points).pinch.index < PINCH_START)
      // A hand that rests on the chin looks closed all the time. Only one that closes now calls it off.
      if (shut && this.apart) return this.cancel()
      this.apart ||= !shut
    }
    const face = f.face
    if (!face) return
    this.core.live.mouth = face.jawOpen
    this.trigger(face, now)
    if (!this.frames) return
    this.frames.push(face.lips)
    if (this.rested(face.lips, now)) return this.stopListening()
    if (this.core.state.training || now - this.preview < 200) return
    this.preview = now
    const guesses = this.recognizer.guesses(this.frames).map((g) => ({ label: this.label(g.command), score: g.share }))
    if (guesses.length > 0) this.show('listening', guesses[0]!.label, 0, guesses)
  }

  /** The word is over: the mouth moved and then stayed as it is. */
  private rested(lips: number[], now: number): boolean {
    const e = this.ends
    if (!e) return false
    const way = (a: number[] | null) => (a ? Math.hypot(...lips.map((v, i) => v - a[i]!)) : 0)
    e.from ??= lips
    e.last ??= lips
    if (way(e.last) > MOUTH_MOVES) {
      e.last = lips
      e.still = now
      e.moved ||= way(e.from) > MOUTH_MOVES
    }
    return e.moved && now - e.still > MOUTH_RESTS
  }

  private trigger(face: NonNullable<VisionFrame['face']>, now: number): void {
    if (this.busy) {
      this.triggerSince = null
      this.triggerRest = false
      return
    }
    if (!this.watching || this.frames || this.core.state.training) return
    const on = this.core.settings.lips.trigger === 'openMouth' ? face.jawOpen > 0.55 : face.browRaise > 0.6
    if (!on) {
      // Listening starts once the face is back at rest, so the trigger is not part of the command.
      if (this.triggerRest) {
        this.triggerRest = false
        this.startListening(3000)
      }
      this.triggerSince = null
      return
    }
    this.triggerSince ??= now
    if (now - this.triggerSince > 400) this.triggerRest = true
  }

  tick(): void {
    const now = this.core.now()
    if (this.frames && this.until !== null && now >= this.until) this.stopListening()
    if (this.pending && now >= this.pending.at) {
      const { run } = this.pending
      this.pending = null
      this.clearAt = now + 700
      run()
    }
    if (this.clearAt > 0 && now >= this.clearAt) this.show('idle')
  }

  // Training ----------------------------------------------------------------

  /** Eight more takes of a command. The ones it has stay. */
  train(command: string, queue: string[] = []): void {
    if (!this.core.settings.lips.commands.some((c) => c.id === command)) return
    this.frames = null
    this.core.state.training = { command, take: 0, phase: 'ready', queue }
    this.core.changed()
  }
  /** One command after the other, the ones with the fewest takes first. */
  trainAll(): void {
    const n = (id: string) => this.templates.filter((t) => t.command === id).length
    const ids = this.core.settings.lips.commands.map((c) => c.id).sort((a, b) => n(a) - n(b))
    const open = ids.filter((id) => n(id) < TAKES)
    const [first, ...rest] = open.length > 0 ? open : ids
    if (first) this.train(first, rest)
  }
  take(on: boolean): void {
    const t = this.core.state.training
    if (!t) return
    if (on) {
      this.frames = []
      t.phase = 'recording'
      this.core.changed()
      return
    }
    const frames = this.frames && prepare(this.frames)
    this.frames = null
    t.phase = 'ready'
    if (frames) {
      const old = this.templates.filter((x) => x.command === t.command)
      this.templates = [...this.templates.filter((x) => x.command !== t.command), ...old.slice(-(MOST_TAKES - 1)), { command: t.command, frames }]
      t.take++
      this.store.saveLips(this.templates)
      if (t.take >= TAKES) {
        const [next, ...rest] = t.queue
        this.stopTraining()
        if (next) this.train(next, rest)
      }
    } else this.core.hint('No mouth movement seen. Try once more')
    this.core.changed()
  }
  stopTraining(): void {
    this.frames = null
    this.core.state.training = null
    this.rebuild()
  }
  clear(command: string): void {
    this.templates = this.templates.filter((t) => t.command !== command)
    this.store.saveLips(this.templates)
    this.rebuild()
  }

  // Dictation ---------------------------------------------------------------

  /** Keeps the speech model ready while the feature is on. */
  sync(): void {
    if (this.core.settings.features.lips && this.modelReady()) this.asr.start()
    else if (!this.recording) this.asr.stop()
  }

  /** Speaks a command instead of a text. */
  startCommand(): void {
    this.pending = null
    this.startDictation(true)
  }
  startDictation(command = false): void {
    if (!this.core.settings.features.lips || this.core.state.paused || this.recording) return
    if (!this.modelReady()) return this.show('result', 'Download the speech model first', 2500)
    this.asr.start()
    this.frames = null
    this.pending = null
    this.recording = true
    this.current = ++this.dictation
    this.segments = new Segments()
    this.pieces = []
    this.command = command ? [] : null
    this.heard = 0
    this.spoken = 0
    this.mic.start()
  }
  stopDictation(): void {
    if (!this.recording) return
    this.recording = false
    this.show('transcribing')
    this.mic.stop()
  }

  /** Sound arrives while the key is held. Whatever ends in a pause is written down at once. */
  onChunk(pcm: Float32Array): void {
    if (this.current !== this.dictation) return
    // Seen only once the microphone is open, so nobody speaks too early.
    if (this.recording && this.core.state.lips.phase !== 'dictating') this.show('dictating')
    for (const v of pcm) this.heard = Math.max(this.heard, Math.abs(v))
    this.spoken += pcm.length
    if (this.command) {
      if (this.spoken < LONGEST_COMMAND) this.command.push(pcm)
      return
    }
    for (const s of this.segments.push(pcm)) this.pieces.push(this.write(s))
  }
  private async write(pcm: Float32Array): Promise<string | null> {
    const { language } = this.core.settings.dictation
    const texts = await this.hear(pcm, [language === 'en' ? 'en' : 'de'])
    return texts && (texts[0] ?? '')
  }
  private async hear(pcm: Float32Array, languages: string[]): Promise<string[] | null> {
    let peak = 0
    for (const v of pcm) peak = Math.max(peak, Math.abs(v))
    if (pcm.length < RATE * 0.3 || peak < SILENT) return []
    // Whispering is quiet. Bring it up to a normal level.
    const gain = Math.min(30, 0.7 / peak)
    return this.asr.run(pcm.map((v) => v * gain), languages)
  }

  /** No clear match means nothing happens. The words are shown, never typed. */
  understood(texts: string[]): void {
    const u = understand(texts, this.voice.targets())
    if (!u) return this.show('result', texts[0] ? `No command: ${texts[0].slice(0, 60)}` : "Didn't catch that", 2500)
    this.pending = { run: () => this.voice.run(u), at: this.core.now() + CANCEL_MS }
    this.show('result', u.kind === 'park' ? `Park: ${u.text}` : u.label)
  }

  /** The key was let go and all sound has arrived. */
  async onAudioEnd(error: string | null): Promise<void> {
    const mine = this.current
    const dropped = () => mine !== this.dictation || this.core.state.paused || !this.core.settings.features.lips
    if (dropped()) return
    const from = Date.now()
    this.recording = false
    if (error) return this.show('result', error, 4000)
    if (this.spoken < RATE * 0.3) return this.show('result', 'Too short. Hold the keys while you speak', 3000)
    if (this.heard < SILENT) return this.show('result', 'The microphone is silent. Check it in Settings', 4000)
    if (this.command) {
      const sound = join(this.command)
      // Cleared before waiting: by then the next recording may have begun, and it must stay what it is.
      this.command = null
      const texts = await this.hear(sound, ['de', 'en'])
      if (dropped()) return
      return texts ? this.understood(texts) : this.show('result', 'The speech model stopped. Try again', 3000)
    }
    this.pieces.push(this.write(this.segments.end()))
    const all = await Promise.all(this.pieces)
    if (dropped()) return
    if (all.includes(null)) return this.show('result', 'The speech model stopped. Try again', 3000)
    const { cleanUp: tidy, words } = this.core.settings.dictation
    const raw = correct(all.join(' '), words)
    const text = tidy ? cleanUp(raw) : raw.trim()
    if (!text) return this.show('result', 'Heard sound, but no words', 2500)
    const ms = Date.now() - from
    if (!(await this.core.actuator.type(text, () => !dropped()))) return void (dropped() || this.show('result', 'Windows did not let Iris type here', 3000))
    this.core.state.dictated = { seconds: this.spoken / RATE, ms }
    this.show('result', 'Typed', 900)
  }
}
