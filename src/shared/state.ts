import type { RecorderView } from './recording'
import type { GestureId, GuardMode, LipCommand, Place, Settings } from './settings'
import type { CameraStatus, Point, Rect, Verdict, Zone } from './signals'

export type GuardState = 'FOCUSED' | 'DRIFTING' | 'SLACKING' | 'AWAY' | 'BREAK' | 'UNKNOWN'
export type GuardStep = 'none' | 'nudge' | 'dim' | 'block'

export interface Strike { id: string; at: number; label: string; reason: string; wrong: boolean }
/** One dot of the report: focused, drifting, away or unclear. */
export interface MinuteDot { s: 'f' | 'd' | 'a' | 'u'; reason: string }
export interface Question { kind: 'video' | 'goal' | 'away'; key: string; text: string; options: string[] }

export interface SessionRecord {
  id: string; goal: string; startedAt: number; endedAt: number; plannedMin: number; mode: GuardMode; places: Place[]
  /** Seconds. */
  focused: number; drift: number; away: number; unknown: number; onBreak: number; longest: number
  strikes: Strike[]
  distractions: Record<string, number>
  minutes: MinuteDot[]
  falseAlarms: number
  finished: 'yes' | 'partly' | 'no' | null
  early: boolean
}

export interface SessionView {
  goal: string; mode: GuardMode; effectiveMode: GuardMode; places: Place[]
  phase: 'running' | 'break' | 'asking'
  state: GuardState; step: GuardStep
  reason: { text: string; since: number; camera: boolean } | null
  block: { hwnd: number | null; unlockAt: number } | null
  notice: string | null
  question: Question | null
  /** Milliseconds. */
  remaining: number; total: number; breakLeft: number; breaksLeft: number
  strikes: number; allowancesLeft: number; focused: number
  minutes: MinuteDot[]
}

export interface VerdictLog { at: number; app: string; verdict: Verdict; reused: boolean; ms: number }
export type JudgeStatus = 'off' | 'noModel' | 'starting' | 'ready' | 'failed'

export interface ModelView { id: string; kind: string; label: string; size: number; installed: boolean; progress: number | null; error: string | null }

export interface LipView {
  phase: 'idle' | 'listening' | 'result' | 'whisper' | 'transcribing'
  text: string
}

export interface CalibrationView {
  kind: 'full' | 'touchup'
  step: { type: 'dot'; at: Point; index: number; total: number; check: boolean } | { type: 'zone'; zone: 'tablet' | 'paper' | 'phone'; phase: 'ready' | 'recording' } | { type: 'done'; errorCm: number } | { type: 'failed'; message: string }
  /** 0 to 1: how much of this step has been recorded. */
  progress: number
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
  gaze: { calibrated: boolean; errorCm: number | null; profiles: { id: string; name: string; errorCm: number }[]; touchUp: boolean; zones: string[] }
  calibration: CalibrationView | null
  lips: LipView
  training: { command: string; take: number; phase: 'ready' | 'recording' } | null
  lipStats: { counts: Record<string, number>; report: { command: string; accuracy: number; confusedWith: string | null }[]; similar: [string, string][] }
  judge: { status: JudgeStatus; detail: string; checking: boolean; log: VerdictLog[] }
  models: ModelView[]
  session: SessionView | null
  report: SessionRecord | null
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
  pinch: number
  hand: { present: boolean; engageProgress: number }
  mouth: number
  level: number
  face: boolean | null
  phone: boolean | null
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
