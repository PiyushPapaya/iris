import { z } from 'zod'
import { ROOM_KINDS } from '../engine/room'
import { recCommand, recFrame } from './recording'
import { actionSchema, commandSchema, modeSchema, placeSchema, ruleSchema } from './settings'
import { cameraStatus, visionFrame } from './signals'

const none = z.undefined()
const id = z.string().max(300)

/** Every request a window may send to the main process. Anything else is rejected. */
export const calls = {
  'state.get': none,
  'settings.set': z.object({ path: z.string().regex(/^[a-zA-Z.]+$/).max(80), value: z.unknown() }),
  'pause.toggle': none,
  'app.quit': none,
  'app.openControl': z.object({ page: z.string().max(20).optional() }).optional(),
  'session.open': none,
  'pill.interactive': z.boolean(),
  'pill.focus': z.boolean(),
  'camera.release': z.boolean(),
  'session.start': z.object({ goal: z.string().trim().min(1).max(200), minutes: z.number().int().min(1).max(480), mode: modeSchema, places: z.array(placeSchema).min(1).max(3) }),
  'session.setMode': modeSchema,
  'session.break': none,
  'session.endBreak': none,
  'session.backToWork': none,
  'session.wrong': none,
  'session.answer': z.string().max(40),
  'session.holdExit': z.boolean(),
  'session.end': z.object({ phrase: z.string().max(100) }),
  'session.finish': z.enum(['yes', 'partly', 'no']),
  'session.closeReport': none,
  'study.answer': z.enum(['start', 'snooze', 'skip']),
  'study.mode': id,
  'study.next': z.string().trim().max(200),
  'apps.list': none,
  'thought.add': z.string().trim().min(1).max(500),
  'thought.remove': id,
  'rules.add': ruleSchema.pick({ field: true, pattern: true, cls: true }),
  'rules.remove': id,
  'stats.get': none,
  'models.download': id,
  'models.cancel': id,
  'models.remove': id,
  'gaze.calibrate': z.object({ kind: z.enum(['full', 'touchup']), surfaces: z.array(z.string().max(80)).max(20) }),
  'gaze.step': z.enum(['next', 'back', 'stop']),
  'gaze.cancel': none,
  'gaze.remove': id,
  'room.add': z.object({ kind: z.enum(ROOM_KINDS), name: z.string().trim().min(1).max(40) }),
  'room.again': id,
  'room.remove': id,
  'room.join': z.tuple([id, id]),
  'room.test': none,
  'room.step': z.enum(['go', 'stop']),
  'air.practice': z.boolean(),
  'air.teach': z.enum(['signs', 'motion', 'habits', 'face', 'forgetHabits', 'forgetFace', 'record', 'close', 'forget']),
  'air.own': commandSchema,
  'air.removeOwn': id,
  'lips.dictate': z.boolean(),
  'lips.listen': z.boolean(),
  'speech.test': z.enum(['quiet', 'noisy', 'record', 'stop', 'back', 'close']),
  'lips.train': id,
  'lips.trainAll': none,
  'lips.take': z.boolean(),
  'lips.stopTraining': none,
  'lips.clear': id,
  'lips.saveCommand': z.object({ id: z.string().min(1).max(60), label: z.string().trim().min(1).max(40), action: actionSchema }),
  'lips.removeCommand': id,
  'view.open': none,
  'view.camera': id,
  /** Starts the setup of the eyes from the live view. */
  'view.setup': none,
  'rec.run': recCommand,
  'rec.goTo': id,
  'data.export': none,
  'data.deleteAll': none,
  'bridge.newToken': none,
  'vision.frame': visionFrame,
  'vision.record': recFrame,
  'vision.status': z.object({ status: cameraStatus, detail: z.string().max(300) }),
  'audio.level': z.number().min(0).max(1),
  /** `id` is the recording it belongs to. */
  'audio.chunk': z.object({ id: z.number(), pcm: z.instanceof(Float32Array) }),
  'audio.end': z.object({ id: z.number(), error: z.string().max(200).nullable() }),
  'model.result': z.object({ id: z.number(), ok: z.boolean(), text: z.string().max(8000), ms: z.number() }),
  'model.status': z.object({ status: z.enum(['hello', 'ready', 'failed']), detail: z.string().max(500) }),
  'sim.set': z.object({ key: z.string().max(40), value: z.union([z.number(), z.boolean(), z.string().max(200), z.null()]) }),
  'sim.run': z.string().max(60)
} as const

export type CallName = keyof typeof calls
export type CallArg<K extends CallName> = z.infer<(typeof calls)[K]>

/** Which windows may use which part of the API. */
export const WINDOW_ROLES = ['pill', 'control', 'overlay', 'blocker', 'calibration', 'vision', 'model', 'dev'] as const
export type WindowRole = (typeof WINDOW_ROLES)[number]
const UI: WindowRole[] = ['pill', 'control', 'blocker', 'calibration', 'dev']
export function allowed(role: WindowRole, name: CallName): boolean {
  if (name === 'state.get') return true
  if (name.startsWith('rec.') || name === 'view.camera' || name === 'view.setup') return role === 'vision' || UI.includes(role)
  if (name.startsWith('vision.') || name.startsWith('audio.')) return role === 'vision'
  if (name.startsWith('model.')) return role === 'model'
  if (name.startsWith('sim.')) return role === 'dev'
  return UI.includes(role)
}
