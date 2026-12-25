import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { GAZE_FEATURES, type GazeProfile } from '../engine/gaze'
import type { LipTemplate } from '../engine/lips'
import type { Motion } from '../engine/motion'
import type { HandSample } from '../engine/personal'
import { migrateSettings, type Settings } from '../shared/settings'
import type { SessionRecord, Thought } from '../shared/state'

/** Plain JSON files. The only things Iris ever writes: settings, calibration, templates and session numbers. */
export class Store {
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true })
  }
  private read<T>(name: string, fallback: T): T {
    const file = join(this.dir, name)
    if (!existsSync(file)) return fallback
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as T
    } catch {
      // Keep a damaged file for a look instead of overwriting it.
      renameSync(file, `${file}.damaged`)
      return fallback
    }
  }
  private write(name: string, data: unknown): void {
    const file = join(this.dir, name)
    writeFileSync(`${file}.tmp`, JSON.stringify(data))
    renameSync(`${file}.tmp`, file)
  }
  settings = (): Settings => migrateSettings(this.read<unknown>('settings.json', {}))
  saveSettings = (s: Settings): void => this.write('settings.json', s)
  sessions = (): SessionRecord[] => this.read('sessions.json', [])
  addSession(r: SessionRecord): void {
    this.write('sessions.json', [...this.sessions(), r])
  }
  /** Calibrations of older versions measured other things and cannot be converted. */
  gaze = (): GazeProfile[] => this.read<GazeProfile[]>('gaze.json', []).filter((p) => Array.isArray(p.surfaces) && p.surfaces.every((s) => s.samples[0]?.f.length === GAZE_FEATURES))
  saveGaze = (p: GazeProfile[]): void => this.write('gaze.json', p)
  lips = (): LipTemplate[] => this.read('lips.json', [])
  saveLips = (t: LipTemplate[]): void => this.write('lips.json', t)
  hands = (): HandSample[] => this.read('hands.json', [])
  saveHands = (h: HandSample[]): void => this.write('hands.json', h)
  motions = (): Motion[] => this.read('motions.json', [])
  saveMotions = (m: Motion[]): void => this.write('motions.json', m)
  thoughts = (): Thought[] => this.read('thoughts.json', [])
  saveThoughts = (t: Thought[]): void => this.write('thoughts.json', t)
  /** Numbers of the dictation test, newest last. */
  speechTests = (): unknown[] => this.read('speech-tests.json', [])
  addSpeechTest = (t: unknown): void => this.write('speech-tests.json', [...this.speechTests(), t].slice(-50))
  exportAll = (): string => JSON.stringify({ settings: this.settings(), sessions: this.sessions(), gaze: this.gaze(), lips: this.lips(), hands: this.hands(), motions: this.motions(), speechTests: this.speechTests(), thoughts: this.thoughts() }, null, 2)
  deleteAll(): void {
    for (const f of ['settings.json', 'sessions.json', 'gaze.json', 'lips.json', 'hands.json', 'motions.json', 'speech-tests.json', 'thoughts.json']) for (const s of ['', '.tmp', '.damaged']) rmSync(join(this.dir, f + s), { force: true })
    rmSync(join(this.dir, 'recordings'), { recursive: true, force: true })
  }
}
