import { z } from 'zod'
import { visionFrame, type Rect } from './signals'

const num = z.number().finite()
const box = z.array(num).length(5)

/** Landmarks kept from the face: eyes, irises, brows, lips, nose, cheeks and chin. Enough to rebuild gaze, lip and head features. */
export const FACE_POINTS = [
  468, 469, 470, 471, 472, 473, 474, 475, 476, 477,
  33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246,
  263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466,
  70, 63, 105, 66, 107, 336, 296, 334, 293, 300,
  61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185,
  78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191,
  1, 4, 6, 168, 10, 151, 9, 152, 199, 175, 234, 454, 50, 280, 127, 356, 58, 288
]
export const SHAPES = 52
export const RECOGNIZED = ['None', 'Closed_Fist', 'Open_Palm', 'Pointing_Up', 'Thumb_Down', 'Thumb_Up', 'Victory', 'ILoveYou'] as const

/**
 * One moment of a recording: what the engines get, plus the raw numbers behind it.
 * Unknown fields are dropped and every list has a fixed size, so a picture cannot pass through here.
 */
export const recFrame = visionFrame.extend({
  /** When the picture arrived, and how long each model took. `t` is when everything was done. */
  at: num,
  ms: z.object({ face: num.optional(), hands: num.optional(), phone: num.optional() }),
  faceRaw: z.object({ points: z.array(num).length(FACE_POINTS.length * 3), shapes: z.array(num).length(SHAPES), matrix: z.array(num).length(16) }).optional(),
  handsWorld: z.array(z.array(z.tuple([num, num, num])).length(21)).max(4).optional(),
  /** Phone candidates as x, y, width, height, score, in units of the image height. */
  phones: z.array(box).max(5).optional(),
  /** Other models on the same moment: a larger detector, both detectors on an enlarged hand, and ready-made gestures. */
  extra: z.object({
    large: z.array(box).max(5).optional(), hand: z.array(box).max(5).optional(), handLarge: z.array(box).max(5).optional(),
    gestures: z.array(z.object({ name: z.enum(RECOGNIZED), score: num })).max(2).optional()
  }).optional()
})
export type RecFrame = z.infer<typeof recFrame>

export const recCommand = z.enum(['open', 'go', 'stop', 'next', 'back', 'again', 'dot', 'undo', 'close', 'delete'])
export type RecCommand = z.infer<typeof recCommand>

export type Group = 'hands' | 'eyes' | 'phone' | 'mouth'
export interface Cue { label: string; text: string; ms: number }
export interface Step {
  id: string
  group: Group
  title: string
  how: string
  /** `cues` prompts one thing after another, `hold` records one stretch, `dots` waits for a key at every dot. */
  kind: 'cues' | 'hold' | 'dots'
  label: string
  cues: Cue[]
  seconds: number
  needs: 'face' | 'hands' | null
  rates: { face: number; hands: number; phone: number }
  extra: '' | 'phone' | 'gesture'
  display?: { id: number; dip: Rect; scale: number; pxPerCm: number | null; primary: boolean }
  /** Dots as shares of the display. The first nine are for fitting, the rest only for checking. */
  dots: [number, number][]
}

export interface Mark { t: number; index: number; label: string }
export interface Recording {
  step: Step
  startedAt: number
  endedAt: number
  camera: string
  commands: { id: string; label: string }[]
  marks: Mark[]
  frames: (RecFrame & { idle: number })[]
}

export interface RecorderView {
  steps: { id: string; group: Group; title: string; done: boolean }[]
  index: number
  /** Null after the last step. */
  step: Pick<Step, 'id' | 'group' | 'title' | 'how' | 'kind'> | null
  phase: 'ready' | 'lead' | 'recording' | 'saved'
  progress: number
  /** Seconds until the recording starts. */
  lead: number
  cue: { text: string; index: number; total: number } | null
  dot: { display: number; x: number; y: number; recording: boolean } | null
  problem: string | null
  minutesLeft: number
}

/** What the live view shows besides the picture. */
/** The room from above in centimetres, x to the right of the user, z away from them. The camera is at 0, 0. */
export interface RoomMap {
  me: [x: number, z: number]; seen: boolean
  displays: [left: number, right: number][]
  places: { name: string; way: [x: number, z: number]; far: number | null; on: boolean }[]
  things: { name: string; at: [x: number, z: number] }[]
  sight: { way: [x: number, z: number]; /** Degrees. */ error: number } | null
}
export interface Watch {
  gesture: { name: string; score: number | null; checks: { text: string; ok: boolean }[] }
  look: string
  map: RoomMap | null
  body: string
  face: string
  phone: { seen: boolean | null; score: number }
  /** What else is in the picture, in words. */
  things: string[]
  /** Things Guard does not care about. */
  around: string[]
  guard: { text: string; evidence: { text: string; seconds: number; /** Null: it only counts together with others. */ limit: number | null }[] }
  history: { at: number; text: string }[]
}
