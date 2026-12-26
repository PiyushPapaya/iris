import type { LessonId } from '../engine/lesson'
import type { RoomKind } from '../engine/room'
import type { RecorderView } from './recording'
import type { DeviceKind, GestureId, GuardMode, LipCommand, Place, Settings, StudyTime } from './settings'
import type { SeenThing, Thing, ThingKind, CameraStatus, Point, Rect, Verdict, Zone } from './signals'

export type GuardState = 'FOCUSED' | 'DRIFTING' | 'SLACKING' | 'AWAY' | 'BREAK' | 'UNKNOWN'
export type GuardStep = 'none' | 'nudge' | 'dim' | 'block'

export interface Strike { id: string; at: number; label: string; reason: string; wrong: boolean }
/** One dot of the report: focused, drifting, away or unclear. */
export interface MinuteDot { s: 'f' | 'd' | 'a' | 'u'; reason: string }
export interface Question { kind: 'video' | 'goal' | 'away' | 'tabs' | 'phone' | 'checkin'; key: string; text: string; options: string[]; /** Milliseconds until it goes away unanswered. */ lasts?: number }
export type SoundName = 'nudge' | 'dim' | 'block'
/** What Guard measured so far. Minutes are whole minutes. */
export interface SessionFacts { goal: string; minutes: number; focused: number; longest: number; detours: number; /** What took the most time. */ pulled: string | null }
/** What Iris thinks is happening, how sure it is from 0 to 1, and why. */
export interface Activity { text: string; fits: 'yes' | 'no' | 'unknown'; sure: number; reason: string }

export interface SessionRecord {
  id: string; goal: string; startedAt: number; endedAt: number; plannedMin: number; mode: GuardMode; places: Place[]
  /** Seconds. */
  focused: number; drift: number; away: number; unknown: number; onBreak: number; longest: number
  strikes: Strike[]
  distractions: Record<string, number>
  minutes: MinuteDot[]
  falseAlarms: number
  finished: 'yes' | 'partly' | 'no' | null
  /** Missing in sessions of older versions. */
  detours?: number; stuck?: number
  early: boolean
}

export interface SessionView {
  goal: string; mode: GuardMode; effectiveMode: GuardMode; places: Place[]
  phase: 'running' | 'break' | 'asking'
  state: GuardState; step: GuardStep
  reason: { text: string; since: number; camera: boolean; phone: boolean } | null
  /** The study window that "Back to work" returns to. */
  back: string | null
  block: { hwnd: number | null; unlockAt: number } | null
  notice: string | null
  question: Question | null
  /** Milliseconds. */
  remaining: number; total: number; breakLeft: number; breaksLeft: number
  strikes: number; allowancesLeft: number; focused: number
  minutes: MinuteDot[]
  activity: Activity
}

export interface VerdictLog { at: number; app: string; verdict: Verdict; reused: boolean; ms: number }
export type JudgeStatus = 'off' | 'noModel' | 'starting' | 'ready' | 'failed'

export interface ModelView { id: string; kind: string; label: string; size: number; installed: boolean; progress: number | null; error: string | null }

export interface LipView {
  phase: 'idle' | 'listening' | 'result' | 'dictating' | 'transcribing'
  text: string
  /** What the mouth looks like so far, best first, 0 to 1. */
  guesses?: { label: string; score: number }[]
}

/** A display or device as the setup page draws it, on one common desk in DIP. */
export interface SurfaceView { id: string; kind: 'display' | DeviceKind; name: string; rect: Rect; /** Null: not calibrated, so nobody knows when it is looked at. */ errorCm: number | null; distraction: boolean }

export interface RoomTest { at: number; of: number; right: number; unknown: number; wrong: string[] }
export interface RoomRunView {
  kind: 'place' | 'test'; name: string
  /** Where the head should be. */
  side: 'middle' | 'left' | 'right' | null
  index: number; total: number; recording: boolean; problem: string | null; over: boolean
}
/** Places beside the desk, see engine/room.ts. `far` in centimetres, `error` in degrees. */
export interface RoomView {
  places: { id: string; kind: RoomKind; name: string; far: number | null; error: number }[]
  /** Pairs that cannot be told apart. */
  close: { ids: [string, string]; names: [string, string]; deg: number }[]
  test: RoomTest | null
  run: RoomRunView | null
}

export interface CalibrationView {
  kind: 'full' | 'touchup'
  name: string
  surface: SurfaceView['kind']
  step:
    | { type: 'intro'; index: number; total: number }
    /** The place as a share of the surface. */
    | { type: 'dot'; at: Point; index: number; total: number; recording: boolean; /** Keep looking there and move. */ move: boolean }
    | { type: 'done'; results: { name: string; errorCm: number }[]; /** How often the right display was picked, if there was a choice. */ right: number | null }
    | { type: 'failed'; message: string }
  /** 0 to 1: how much of this step has been recorded. */
  progress: number
  problem: string | null
}

/** Share of the tries kept aside that were read right, without and with what was taught, and how often it fired for nothing. */
export interface TeachResult { id: string; name: string; before: number | null; after: number; wrong: number }
export interface Thought { id: string; at: number; goal: string; text: string }
export interface SpeechTestView {
  room: 'quiet' | 'noisy'
  step: number; total: number; sentence: string
  phase: 'ready' | 'recording' | 'working' | 'done'
  problem: string | null
  /** The microphone is open. */
  open: boolean
  /** The loudest moment of each sentence, on average. */
  loud: number
  /** `corrected` counts what is still wrong after the user's own words were put in. */
  results: { id: string; label: string; errors: number; corrected: number; words: number; ms: number; seconds: number }[]
  wrong: { model: string; want: string; got: string }[]
}
export interface Trained { kind: LessonId | 'speech'; at: number; score: number; kept: boolean; results: { name: string; before: number | null; after: number; wrong: number }[] }
export interface TeachView {
  step: number; total: number
  lesson: LessonId; title: string; how: string
  /** How often it is asked for, and how often it was. 0 for signs that are held. */
  cues: number; cue: number
  phase: 'ready' | 'recording' | 'working' | 'done'
  progress: number
  problem: string | null
  result: TeachResult[] | null
  /** Only kept when it reads the hand better. */
  kept: boolean
}

export interface DayStat { day: string; focused: number; drift: number; strikes: number }

export interface UiState {
  settings: Settings
  sim: boolean
  paused: boolean
  /** Why control is suspended although nothing was paused by hand. */
  suspended: 'fullscreen' | 'admin' | null
  camera: CameraStatus
  cameraReleased: boolean
  onBattery: boolean
  reducedMotion: boolean
  air: { engaged: boolean; frozen: boolean; practice: boolean; lastGesture: { id: GestureId; at: number } | null }
  teach: TeachView | null
  handTaught: boolean
  /** Iris knows how the head is held at work and on the phone. */
  habitsTaught: boolean
  /** Iris knows the resting face and the signs of the user. */
  faceTaught: boolean
  /** The last result of every training. */
  trained: Trained[]
  speechTest: SpeechTestView | null
  /** Thoughts the user parked, newest first. Stored until they are deleted. */
  thoughts: Thought[]
  gaze: { calibrated: boolean; errorCm: number | null; touchUp: boolean; /** Set up before Iris could read the line of sight. */ outdated: boolean; surfaces: SurfaceView[] }
  room: RoomView
  calibration: CalibrationView | null
  lips: LipView
  /** How long the last dictation was, and how long its text took after the keys were let go. */
  dictated: { seconds: number; ms: number } | null
  training: { command: string; take: number; phase: 'ready' | 'recording'; /** What comes afterwards. */ queue: string[] } | null
  lipStats: { counts: Record<string, number>; report: { command: string; accuracy: number; confusedWith: string | null }[]; similar: [string, string][] }
  judge: { status: JudgeStatus; detail: string; checking: boolean; log: VerdictLog[] }
  models: ModelView[]
  session: SessionView | null
  report: SessionRecord | null
  /** A study time that is due. */
  reminder: StudyTime | null
  today: { focused: number }
  bridge: { connected: boolean }
  /** Set while the recorder is open. All control is off then. */
  recorder: RecorderView | null
  hotkeyProblems: string[]
  hint: string | null
}

/** High rate values, sent apart from the state so they never re-render whole screens. */
export interface Live {
  gaze: Point | null
  /** Gaze direction for the eye glyph, -1 to 1. */
  look: Point | null
  zone: Zone | null
  /** The surface looked at and where on it, 0 to 1. */
  spot: { id: string; x: number; y: number } | null
  /** What the line of sight meets beside displays and devices: a place, or a thing in the hand. */
  room: { place: string | null; thing: string | null; phone: boolean }
  pinch: number
  hand: { present: boolean; engageProgress: number }
  mouth: number
  level: number
  face: boolean | null
  /** Signs of a phone, see engine/phone.ts. */
  phone: boolean | null; phoneLike: boolean; inHand: boolean | null; headDown: boolean | null; thumb: boolean; scroll?: number; habit: number | null
  /** What else the camera recognizes, best first, and what of it is in the hand. */
  things: Thing[]; held: ThingKind | null
  /** Things that are only shown. */
  around: SeenThing[]
  /** How the person sits, see engine/body.ts. Weak signs. */
  body: { slouch: boolean | null; lean: boolean | null; reach: boolean | null }
  fps: number
  latency: number
  light: number
  signalConfidence: { face: number; hands: number; phone: number }
}

/** What each overlay window draws, in its own DIP coordinates. */
export interface OverlayView {
  dim: number
  /** The bright area left out of the dimming. */
  hole: Rect | null
  frame: Rect | null
  wheel: { x: number; y: number; items: LipCommand[]; index: number | null } | null
}

/** The ring that follows the hand. Sent far more often than the rest. */
export interface CursorView { x: number; y: number; pinch: number; frozen: boolean; /** Increases by one with every click. */ clicks: number }

export interface BlockerView {
  goal: string
  remaining: number
  reason: string
  since: number
  unlockAt: number
  allowancesLeft: number
}
