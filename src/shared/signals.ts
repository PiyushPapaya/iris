import { z } from 'zod'

const num = z.number().finite()
/** Left and right shoulder, elbow, wrist, hip of the user, mirrored like the hands, each with how surely it is visible. */
const body = z.array(z.tuple([num, num, num])).length(8)
export type Body = z.infer<typeof body>
export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; width: number; height: number }

export const cameraStatus = z.enum(['off', 'starting', 'on', 'covered', 'busy', 'missing', 'denied'])
export type CameraStatus = z.infer<typeof cameraStatus>

/** Things the detector knows that say what somebody is doing. The names are the ones of the COCO pictures. */
export const THINGS = {
  // Only the larger network knows these three. A calculator is here because it looks like a phone and is none.
  tablet: [],
  paper: [],
  calculator: [],
  drink: ['bottle', 'cup', 'wine glass'],
  food: ['banana', 'apple', 'sandwich', 'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'fork', 'spoon', 'bowl'],
  book: ['book'],
  remote: ['remote'],
  laptop: ['laptop', 'keyboard', 'mouse']
} as const satisfies Record<string, readonly string[]>
export type ThingKind = keyof typeof THINGS
/** Things that are only shown. Guard never hears of them, so a sofa in the picture changes nothing. The first ones do not move. */
export const STILL = ['couch', 'tv', 'chair', 'bed', 'desk', 'lamp', 'plant', 'cabinet', 'clock', 'whiteboard', 'picture', 'speaker'] as const
export const SEEN_THINGS = [...STILL, 'headphones', 'glasses', 'watch', 'pen', 'backpack', 'camera'] as const
export type SeenThing = (typeof SEEN_THINGS)[number]

const seenFace = z.object({
  confidence: num,
  /** Image position of the face centre and its width, 0 to 1. */
  x: num, y: num, size: num,
  /** Raw gaze features, see engine/gaze.ts. */
  gaze: z.array(num).length(28),
  /** Where the line of sight goes, see renderer/vision/features.ts. Only on pictures that the slower network looked at. */
  ray: z.array(num).length(6).optional(),
  /** Lip features, see engine/lips.ts. */
  lips: z.array(num).length(30),
  blink: num, browRaise: num, jawOpen: num,
  /** What the signs of the face need: inner and both outer brows, both lids, smile and looking up. Missing in old recordings. */
  signs: z.object({ brows: z.tuple([num, num, num]), lids: z.tuple([num, num]), smile: num, up: num }).optional()
})

/**
 * What the vision window sends. Numbers only: no pixels ever leave that window. Every network answers when it is done, so
 * one of these holds what one network saw in one picture.
 */
export const visionFrame = z.object({
  /** When the picture arrived from the camera. */
  t: num,
  /** Milliseconds from camera frame to finished landmarks. */
  latency: num,
  fps: num,
  /** Mean image brightness, 0 to 1. */
  light: num,
  face: seenFace.nullable().optional(),
  /** The line of sight comes later than everything else, with the face of the picture it belongs to and the time of that picture. */
  sight: z.object({ at: num, face: seenFace }).optional(),
  /** Comes with the hands: where the face of the user was last, so the hands of other people can be left out. */
  user: z.object({ x: num, y: num, size: num }).optional(),
  /** `sure` is how clearly the joints were seen. It is missing when only MediaPipe looked at this hand. `guessed` hands were not
   * seen in this picture at all: they go on for a moment where they were heading, and nothing may click with them.
   * `side` and `own` come from the body: which arm the hand belongs to, and whether it is one of the user's at all. */
  hands: z.array(z.object({ score: num, right: z.boolean(), sure: num.optional(), guessed: z.boolean().optional(), side: z.enum(['left', 'right']).optional(), own: z.boolean().optional(), points: z.array(z.tuple([num, num, num])).length(21) })).max(4).optional(),
  body: body.nullable().optional(),
  /** `inHand` is missing when no hand was looked for. */
  phone: z.object({ visible: z.boolean(), confidence: num, inHand: z.boolean().optional(), /** Like the boxes of the things. */ box: z.tuple([num, num, num, num]).optional() }).optional(),
  /** Everything else that was recognized with the phone. `box` is x, y, width, height in units of the image height. */
  things: z.array(z.object({ kind: z.enum(Object.keys(THINGS) as [ThingKind, ...ThingKind[]]), score: num, held: z.boolean(), box: z.tuple([num, num, num, num]) })).max(12).optional(),
  /** Only for the live view, see `SEEN_THINGS`. */
  around: z.array(z.object({ name: z.enum(SEEN_THINGS), score: num, box: z.tuple([num, num, num, num]) })).max(20).optional()
})
/** `undefined` means "model did not run on this frame"; `null` or [] means "ran and found nothing". */
export type VisionFrame = z.infer<typeof visionFrame>
export type Thing = NonNullable<VisionFrame['things']>[number]
export type HandPoints = [number, number, number][]

export type Zone = 'laptop' | 'tablet' | 'paper' | 'phone' | 'none'

export interface VisionRates {
  camera: boolean
  face: number
  hands: number
  phone: number
  body: number
  /** How often the slower network reads the line of sight. */
  look: number
  deviceId: string
  /** Asks the camera for a short exposure, if it can. */
  crisp: boolean
  /** Sends the full numbers for a recording, and runs the comparison models named in `extra`. */
  record: boolean
  extra: '' | 'phone' | 'gesture'
}

export const verdictSchema = z.object({
  activity: z.string().max(80),
  onGoal: z.enum(['yes', 'no', 'unsure']),
  confidence: z.number().min(0).max(1),
  reason: z.string().max(120)
})
export type Verdict = z.infer<typeof verdictSchema>
