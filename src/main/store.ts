import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { OwnFace } from '../engine/face'
import { GAZE_FEATURES, type GazeProfile } from '../engine/gaze'
import type { LipTemplate } from '../engine/lips'
import type { Motion } from '../engine/motion'
import { migrateSettings, type Settings } from '../shared/settings'
import { HABITS, type HabitSample } from '../engine/habits'
import { TAUGHT, type HandSample } from '../engine/personal'
import type { RoomPlace } from '../engine/room'
import type { RoomTest, SessionRecord, Thought, Trained } from '../shared/state'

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
  gaze = (): GazeProfile[] => this.read<GazeProfile[]>('gaze.json', []).filter((p) => Array.isArray(p.surfaces) && p.surfaces.every((s) => (s.samples[0]?.f.length ?? 0) >= GAZE_FEATURES))
  saveGaze = (p: GazeProfile[]): void => this.write('gaze.json', p)
  lips = (): LipTemplate[] => this.read('lips.json', [])
  saveLips = (t: LipTemplate[]): void => this.write('lips.json', t)
  /** A sign that is not taught any more is left out. */
  hands = (): HandSample[] => this.read<HandSample[]>('hands.json', []).filter((h) => TAUGHT.includes(h.sign))
  saveHands = (h: HandSample[]): void => this.write('hands.json', h)
  habits = (): HabitSample[] => this.read<HabitSample[]>('habits.json', []).filter((s) => HABITS.includes(s.habit))
  saveHabits = (h: HabitSample[]): void => this.write('habits.json', h)
  /** Both rounds of the last head training as numbers, also when nothing was kept. Without them nobody can say why. */
  saveHabitRounds = (r: HabitSample[][]): void => this.write('habit-rounds.json', r)
  /** Results of every training, so that it can be seen what helped. Numbers only. */
  trainings = (): Trained[] => this.read('trainings.json', [])
  addTraining = (t: Trained): void => this.write('trainings.json', [...this.trainings(), t].slice(-60))
  /** The resting face of the user and how far it goes when they make a sign. Eighteen numbers. */
  face = (): OwnFace | null => this.read<OwnFace | null>('face.json', null)
  saveFace = (f: OwnFace | null): void => this.write('face.json', f)
  /** Lines of sight to places in the room and the results of the tests. Numbers and the names the user gave. */
  room = (): { places: RoomPlace[]; tests: RoomTest[] } => this.read('room.json', { places: [], tests: [] })
  saveRoom = (r: { places: RoomPlace[]; tests: RoomTest[] }): void => this.write('room.json', r)
  motions = (): Motion[] => this.read('motions.json', [])
  saveMotions = (m: Motion[]): void => this.write('motions.json', m)
  thoughts = (): Thought[] => this.read('thoughts.json', [])
  saveThoughts = (t: Thought[]): void => this.write('thoughts.json', t)
  /** Numbers of the dictation test, newest last. */
  speechTests = (): unknown[] => this.read('speech-tests.json', [])
  addSpeechTest = (t: unknown): void => this.write('speech-tests.json', [...this.speechTests(), t].slice(-50))
  exportAll = (): string => JSON.stringify({ settings: this.settings(), sessions: this.sessions(), gaze: this.gaze(), lips: this.lips(), hands: this.hands(), motions: this.motions(), habits: this.habits(), face: this.face(), room: this.room(), trainings: this.trainings(), speechTests: this.speechTests(), thoughts: this.thoughts() }, null, 2)
  deleteAll(): void {
    for (const f of ['settings.json', 'sessions.json', 'gaze.json', 'lips.json', 'hands.json', 'motions.json', 'habits.json', 'habit-rounds.json', 'face.json', 'room.json', 'trainings.json', 'speech-tests.json', 'thoughts.json']) for (const s of ['', '.tmp', '.damaged']) rmSync(join(this.dir, f + s), { force: true })
    for (const d of ['recordings', 'journal']) rmSync(join(this.dir, d), { recursive: true, force: true })
  }
}
