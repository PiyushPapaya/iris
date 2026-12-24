import { clipboard, ClipboardItem } from 'electron'
import { handShape, PINCH_START } from '../../engine/hand'
import { LipRecognizer, prepare, type LipSequence, type LipTemplate, type Match } from '../../engine/lips'
import type { Action } from '../../shared/settings'
import type { VisionFrame } from '../../shared/signals'
import type { Core } from '../core'
import type { ModelHost } from '../models/host'
import type { Store } from '../store'
import { keyDown } from '../win32/windows'
import { cleanUp } from './text'

export const TAKES = 8
const CANCEL_MS = 700

export interface Recorder { start(): void; stop(): void }

/** Silent commands and whisper dictation. */
export class SpeechController {
  private templates: LipTemplate[]
  private recognizer: LipRecognizer
  private frames: LipSequence | null = null
  private until: number | null = null
  private pending: { match: Match; at: number } | null = null
  private preview = 0
  private clearAt = 0
  private triggerSince: number | null = null
  private triggerRest = false
  private recording = false
  /** Bumped by abort, so a dictation that was still being written is dropped. */
  private dictation = 0
  private current = 0
  private idleTimer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly core: Core,
    private readonly store: Store,
    private readonly whisper: ModelHost,
    private readonly mic: Recorder,
    private readonly whisperReady: () => boolean,
    private readonly run: (a: Action) => void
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

  private show(phase: Core['state']['lips']['phase'], text = '', forMs = 0): void {
    this.core.state.lips = { phase, text }
    this.clearAt = forMs > 0 ? this.core.now() + forMs : 0
    this.core.changed()
  }
  private label(id: string): string {
    return this.core.settings.lips.commands.find((c) => c.id === id)?.label ?? id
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

  startListening(forMs: number | null): void {
    if (!this.core.settings.features.lips || this.core.state.paused || this.frames || this.core.state.training) return
    if (this.recognizer.commands.length === 0) return this.show('result', 'Train a command first', 2500)
    this.pending = null
    this.frames = []
    this.until = forMs === null ? null : this.core.now() + forMs
    this.show('listening')
  }

  stopListening(): void {
    const frames = this.frames
    if (!frames || this.core.state.training) return
    this.frames = null
    this.until = null
    const match = this.recognizer.recognize(frames)
    if (!match || !this.core.settings.lips.commands.some((c) => c.id === match.command)) return this.show('result', "Didn't catch that", 1600)
    // A short moment in which a pinch can still call it off.
    this.pending = { match, at: this.core.now() + CANCEL_MS }
    this.show('result', this.label(match.command))
  }

  private cancel(): void {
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
    if (this.needsHands && !this.core.state.training && f.hands?.some((h) => handShape(h.points).pinch.index < PINCH_START)) return this.cancel()
    const face = f.face
    if (!face) return
    this.core.live.mouth = face.jawOpen
    this.trigger(face, now)
    if (!this.frames) return
    this.frames.push(face.lips)
    if (this.core.state.training || now - this.preview < 200) return
    this.preview = now
    const best = this.recognizer.best(this.frames)
    if (best && best.margin > 0.05) this.show('listening', this.label(best.command))
  }

  private trigger(face: NonNullable<VisionFrame['face']>, now: number): void {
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
      const c = this.core.settings.lips.commands.find((x) => x.id === this.pending!.match.command)
      this.pending = null
      this.clearAt = now + 700
      if (c) this.run(c.action)
    }
    if (this.clearAt > 0 && now >= this.clearAt) this.show('idle')
  }

  // Training ----------------------------------------------------------------

  train(command: string): void {
    if (!this.core.settings.lips.commands.some((c) => c.id === command)) return
    this.frames = null
    this.core.state.training = { command, take: this.templates.filter((t) => t.command === command).length, phase: 'ready' }
    this.core.changed()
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
      this.templates = [...this.templates, { command: t.command, frames }]
      t.take++
      this.store.saveLips(this.templates)
      if (t.take >= TAKES) this.stopTraining()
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

  // Whisper dictation -------------------------------------------------------

  startDictation(): void {
    if (!this.core.settings.features.lips || this.core.state.paused || this.recording) return
    if (!this.whisperReady()) return this.show('result', 'Download a speech model first', 2500)
    clearTimeout(this.idleTimer)
    this.whisper.start(this.core.settings.dictation.modelId)
    this.recording = true
    this.current = this.dictation
    this.show('whisper')
    this.mic.start()
  }
  stopDictation(): void {
    if (!this.recording) return
    this.recording = false
    this.show('transcribing')
    this.mic.stop()
  }

  async onAudio(pcm: Float32Array, error: string | null): Promise<void> {
    // The memory of a speech model is given back after five quiet minutes.
    clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => this.whisper.stop(), 300_000)
    this.recording = false
    const mine = this.current
    const dropped = () => mine !== this.dictation || this.core.state.paused || !this.core.settings.features.lips
    if (dropped()) return
    if (error) return this.show('result', error, 2500)
    let peak = 0
    for (const v of pcm) peak = Math.max(peak, Math.abs(v))
    if (pcm.length < 16_000 * 0.3 || peak < 0.004) return this.show('result', "Didn't hear anything", 1800)
    // Whispering is quiet. Bring it up to a normal level.
    const gain = Math.min(30, 0.7 / peak)
    for (let i = 0; i < pcm.length; i++) pcm[i]! *= gain
    for (let i = 0; i < 300 && this.whisper.status === 'starting'; i++) await wait(100)
    const r = await this.whisper.run('model.whisper', { pcm, language: this.core.settings.dictation.language })
    if (dropped()) return
    if (!r.ok) return this.show('result', 'Dictation failed. Try again', 2500)
    const text = this.core.settings.dictation.cleanUp ? cleanUp(r.text) : r.text.trim()
    if (!text) return this.show('result', "Didn't hear anything", 1800)
    if (!(await this.insert(text, dropped))) return
    this.show('result', 'Typed', 900)
  }

  /** Pastes through the clipboard and puts back what was there. */
  private async insert(text: string, dropped: () => boolean): Promise<boolean> {
    for (let i = 0; i < 40 && [0x11, 0x12, 0x10].some(keyDown); i++) await wait(25)
    const before = await Promise.all((await clipboard.read()).map(copyItem))
    if (dropped()) return false
    await clipboard.writeText(text)
    this.core.actuator.keys('ctrl+v')
    await wait(400)
    // Something else was copied in the meantime; leave it alone.
    if ((await clipboard.readText()) !== text) return true
    if (before.length > 0) await clipboard.write(before)
    else clipboard.clear()
    return true
  }
}

/** Reads every format now, because the original item is gone once the clipboard changes. */
async function copyItem(item: ClipboardItem): Promise<ClipboardItem> {
  return new ClipboardItem(Object.fromEntries(await Promise.all(item.types.map(async (t) => [t, await item.getType(t)] as const))))
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
