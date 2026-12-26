import { z } from 'zod'

export const SETTINGS_VERSION = 7

export const activityClass = z.enum(['work', 'neutral', 'distracting'])
export type ActivityClass = z.infer<typeof activityClass>

/**
 * `site` matches the name a page puts at the end of its title ("... - YouTube"),
 * so a lecture called "Netflix and probability" is not mistaken for Netflix.
 */
export const ruleSchema = z.object({
  id: z.string(),
  field: z.enum(['process', 'title', 'site', 'domain', 'path']),
  pattern: z.string().min(1).max(200),
  cls: activityClass,
  source: z.enum(['default', 'user', 'correction']),
  /** Corrections only apply to the subject they were made for. */
  subject: z.string().optional()
})
export type Rule = z.infer<typeof ruleSchema>

export const modeSchema = z.enum(['nudge', 'escalate', 'adaptive', 'hardcore', 'custom'])
export type GuardMode = z.infer<typeof modeSchema>
export const placeSchema = z.enum(['laptop', 'tablet', 'paper'])
export type Place = z.infer<typeof placeSchema>

export const presetSchema = z.object({
  goal: z.string().min(1).max(200),
  minutes: z.number().int().min(1).max(480),
  mode: modeSchema,
  places: z.array(placeSchema).min(1)
})
export type Preset = z.infer<typeof presetSchema>

export const IRIS_FUNCTIONS = ['startSession', 'takeBreak', 'pause', 'minimize', 'scrollDown', 'scrollUp', 'openControl'] as const
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hotkey'), keys: z.string().min(1).max(60) }),
  z.object({ type: z.literal('app'), target: z.string().min(1).max(400) }),
  z.object({ type: z.literal('url'), url: z.url({ protocol: /^https?$/ }) }),
  z.object({ type: z.literal('iris'), fn: z.enum(IRIS_FUNCTIONS) })
])
export type Action = z.infer<typeof actionSchema>

export const commandSchema = z.object({ id: z.string(), label: z.string().min(1).max(40), action: actionSchema })
export type LipCommand = z.infer<typeof commandSchema>

export const GESTURES = ['pinch', 'middlePinch', 'scroll', 'swipeLeft', 'swipeRight', 'swipeUp', 'swipeDown', 'fist', 'pinkyPinch', 'twoHandZoom'] as const
export type GestureId = (typeof GESTURES)[number]
export const GESTURE_ACTIONS = ['click', 'rightClick', 'middleClick', 'scroll', 'previousApp', 'nextApp', 'back', 'forward', 'pageUp', 'pageDown', 'taskView', 'showDesktop', 'freeze', 'wheel', 'zoom', 'none'] as const
export type GestureAction = (typeof GESTURE_ACTIONS)[number]

/** Continuous gestures can only drive continuous actions, and the other way round. */
export const ALLOWED_ACTIONS: Record<GestureId, readonly GestureAction[]> = {
  pinch: ['click', 'rightClick', 'middleClick', 'none'],
  middlePinch: ['click', 'rightClick', 'middleClick', 'back', 'forward', 'none'],
  scroll: ['scroll', 'none'],
  swipeLeft: ['previousApp', 'nextApp', 'back', 'forward', 'none'],
  swipeRight: ['previousApp', 'nextApp', 'back', 'forward', 'none'],
  swipeUp: ['pageDown', 'pageUp', 'taskView', 'showDesktop', 'none'],
  swipeDown: ['pageUp', 'pageDown', 'taskView', 'showDesktop', 'none'],
  fist: ['wheel', 'freeze', 'none'],
  pinkyPinch: ['wheel', 'click', 'rightClick', 'middleClick', 'none'],
  twoHandZoom: ['zoom', 'none']
}

/** Signs that are held for a moment. Each one does nothing until the user connects it to an action. */
export const HAND_SIGNS = ['thumbUp', 'thumbDown', 'victory'] as const
export type HandSign = (typeof HAND_SIGNS)[number]
const chosen = actionSchema.nullable().default(null)

/** Signs of the face. All of them do nothing until the user connects them to an action. */
export const FACE_SIGNS = ['browsUp', 'browsTwice', 'mouthOpen', 'longBlink'] as const
export type FaceSign = (typeof FACE_SIGNS)[number]

const secs = (d: number, max = 600) => z.number().min(0).max(max).default(d)

const rule = (field: Rule['field'], pattern: string, cls: ActivityClass): Rule => ({ id: `${field}:${pattern}`, field, pattern, cls, source: 'default' })
/** What YouTube offers without being asked. A video can be work, these pages cannot. */
const YOUTUBE_START: Rule[] = [rule('title', '=youtube', 'distracting'), rule('domain', 'youtube.com/$', 'distracting'), rule('domain', 'youtube.com/feed', 'distracting')]
export const DEFAULT_RULES: Rule[] = [
  ...['acrord32.exe', 'acrobat.exe', 'sumatrapdf.exe', 'foxitpdfreader.exe', 'onenote.exe', 'onenoteim.exe', 'okular.exe', 'xournalpp.exe'].map((p) => rule('process', p, 'work')),
  ...['moodle', 'tumonline', 'onenote'].map((p) => rule('site', p, 'work')),
  ...['moodle.tum.de', 'campus.tum.de'].map((p) => rule('domain', p, 'work')),
  ...['zen.exe', 'brave.exe', 'firefox.exe', 'chrome.exe', 'msedge.exe', 'notion.exe', 'claude.exe', 'code.exe', 'cursor.exe', 'windowsterminal.exe', 'powershell.exe', 'cmd.exe'].map((p) => rule('process', p, 'neutral')),
  ...['instagram', 'tiktok', 'x', 'twitter', 'reddit', 'netflix', 'twitch', 'facebook', 'prime video', 'disney+'].map((p) => rule('site', p, 'distracting')),
  ...['youtube.com/shorts', 'instagram.com', 'tiktok.com', 'x.com', 'twitter.com', 'reddit.com', 'netflix.com', 'twitch.tv', 'store.steampowered.com'].map((p) => rule('domain', p, 'distracting')),
  rule('title', '#shorts', 'distracting'),
  ...YOUTUBE_START,
  ...['steam.exe', 'steamwebhelper.exe', 'epicgameslauncher.exe', 'riotclientservices.exe', 'battle.net.exe', 'robloxplayerbeta.exe', 'minecraft.windows.exe'].map((p) => rule('process', p, 'distracting')),
  ...['\\steamapps\\common\\', '\\epic games\\', '\\riot games\\', '\\xboxgames\\'].map((p) => rule('path', p, 'distracting'))
]

const command = (id: string, label: string, action: Action): LipCommand => ({ id, label, action })
export const DEFAULT_COMMANDS: LipCommand[] = [
  command('next-tab', 'Next tab', { type: 'hotkey', keys: 'ctrl+tab' }),
  command('previous-tab', 'Previous tab', { type: 'hotkey', keys: 'ctrl+shift+tab' }),
  command('open-browser', 'Open browser', { type: 'app', target: 'zen' }),
  command('open-notion', 'Open Notion', { type: 'app', target: 'notion://' }),
  command('open-onenote', 'Open OneNote', { type: 'app', target: 'onenote:' }),
  command('play-pause', 'Play or pause', { type: 'hotkey', keys: 'mediaplaypause' }),
  command('volume-up', 'Volume up', { type: 'hotkey', keys: 'volumeup' }),
  command('volume-down', 'Volume down', { type: 'hotkey', keys: 'volumedown' }),
  command('scroll-down', 'Scroll down', { type: 'iris', fn: 'scrollDown' }),
  command('go-back', 'Go back', { type: 'hotkey', keys: 'alt+left' }),
  command('minimize', 'Minimize', { type: 'iris', fn: 'minimize' }),
  command('start-session', 'Start session', { type: 'iris', fn: 'startSession' }),
  command('take-break', 'Take a break', { type: 'iris', fn: 'takeBreak' }),
  command('pause-iris', 'Pause Iris', { type: 'iris', fn: 'pause' })
]

export const DEFAULT_WHEEL: LipCommand[] = [
  command('w1', 'Next tab', { type: 'hotkey', keys: 'ctrl+tab' }),
  command('w2', 'Play or pause', { type: 'hotkey', keys: 'mediaplaypause' }),
  command('w3', 'Close menu', { type: 'hotkey', keys: 'escape' }),
  command('w4', 'Task view', { type: 'hotkey', keys: 'win+tab' }),
  command('w5', 'Go back', { type: 'hotkey', keys: 'alt+left' }),
  command('w6', 'Show desktop', { type: 'hotkey', keys: 'win+d' })
]

export const deviceKind = z.enum(['tablet', 'paper', 'phone'])
export type DeviceKind = z.infer<typeof deviceKind>
/** Something beside the displays that can be looked at. The place is only for the picture of the desk. */
export const deviceSchema = z.object({ id: z.string().min(1).max(40), kind: deviceKind, name: z.string().trim().min(1).max(40), x: z.number().min(-20_000).max(20_000), y: z.number().min(-20_000).max(20_000) })
export type Device = z.infer<typeof deviceSchema>

/** Days as in Date.getDay: 0 is Sunday. */
export const studyTime = z.object({ id: z.string().min(1).max(40), days: z.array(z.number().int().min(0).max(6)).min(1).max(7), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), goal: z.string().trim().min(1).max(200), minutes: z.number().int().min(1).max(480) })
export type StudyTime = z.infer<typeof studyTime>
export const studyMode = z.object({
  id: z.string().min(1).max(40), name: z.string().trim().min(1).max(40), goal: z.string().trim().min(1).max(200), minutes: z.number().int().min(1).max(480), mode: modeSchema, places: z.array(placeSchema).min(1).max(3),
  /** Apps from the Start menu that open with it. */
  apps: z.array(z.object({ name: z.string().max(200), id: z.string().min(1).max(400) })).max(8),
  /** Pages, apps or words in a title that count as work while it runs. */
  work: z.array(z.string().trim().min(2).max(100)).max(20)
})
export type StudyMode = z.infer<typeof studyMode>
export const ROOMS = ['off', 'library', 'cafe', 'rain'] as const
export type Room = (typeof ROOMS)[number]

export const settingsSchema = z.object({
  version: z.literal(SETTINGS_VERSION).default(SETTINGS_VERSION),
  features: z.object({ guard: z.boolean().default(true), air: z.boolean().default(false), gaze: z.boolean().default(false), lips: z.boolean().default(false) }).prefault({}),
  general: z.object({
    setupDone: z.boolean().default(false),
    startWithWindows: z.boolean().default(false),
    reducedMotion: z.boolean().default(false),
    developer: z.boolean().default(false),
    /** Whether screenshots, recordings and shared screens leave Iris out, see main/ui/shield.ts. */
    hideFromCapture: z.boolean().default(true),
    /** Writes numbers about every session into the journal, see main/journal.ts. */
    journal: z.boolean().default(true)
  }).prefault({}),
  devices: z.object({
    cameraAllowed: z.boolean().default(false),
    cameraId: z.string().default(''),
    micId: z.string().default(''),
    /** Less blur, but a darker picture. Only for cameras that let a program set it. */
    shortExposure: z.boolean().default(false)
  }).prefault({}),
  hotkeys: z.object({
    lips: z.string().min(3).default('Ctrl+Alt+L'),
    dictate: z.string().min(3).default('Ctrl+Alt+D'),
    command: z.string().min(3).default('Ctrl+Alt+S')
  }).prefault({}),
  guard: z.object({
    mode: modeSchema.default('escalate'),
    custom: z.object({
      nudge: z.boolean().default(true),
      dimAfter: secs(10).nullable(),
      blockAfter: secs(20).nullable(),
      strikeLimit: z.number().int().min(0).max(20).default(2)
    }).prefault({}),
    thresholds: z.object({
      phone: secs(5),
      headDown: secs(20),
      offZone: secs(15),
      away: secs(30),
      awayQuestion: secs(300, 3600),
      fakeStudy: secs(60),
      hops: z.number().int().min(2).max(60).default(8),
      peekTotal: secs(30),
      peekWindow: secs(600, 3600),
      cameraRestore: secs(20),
      privateWindow: secs(30),
      excludedApp: secs(180),
      repeatWindow: secs(300, 3600),
      dimAfter: secs(10),
      blockAfter: secs(20),
      cameraNudge: secs(5)
    }).prefault({}),
    screenChecks: z.boolean().default(false),
    /** Reads the open tabs of Zen and Firefox from their own session file. */
    readTabs: z.boolean().default(true),
    modelId: z.string().default('qwen3.5-2b'),
    exclusions: z.array(z.string().min(1).max(120)).default(['1password.exe', 'bitwarden.exe', 'keepass.exe', 'keepassxc.exe', 'signal.exe']),
    rules: z.array(ruleSchema).default(DEFAULT_RULES),
    presets: z.array(presetSchema).max(6).default([])
  }).prefault({}),
  /** Kept apart from Guard, because sounds and company may change in the middle of a session. */
  company: z.object({
    checkIns: z.boolean().default(true),
    sounds: z.boolean().default(true),
    volume: z.number().min(0).max(1).default(0.5),
    room: z.enum(ROOMS).default('off'),
    roomVolume: z.number().min(0).max(1).default(0.3),
    times: z.array(studyTime).max(20).default([]),
    modes: z.array(studyMode).max(8).default([]),
    /** Asks after a session where to go on, and says so before the next one. */
    askNext: z.boolean().default(true),
    next: z.object({ goal: z.string().max(200), text: z.string().max(200) }).nullable().default(null)
  }).prefault({}),
  air: z.object({
    sensitivity: z.number().min(0.2).max(3).default(1),
    scrollSpeed: z.number().min(0.2).max(3).default(1),
    engageMs: z.number().min(200).max(1500).default(400),
    palmFirst: z.boolean().default(false),
    mapping: z.object({
      pinch: z.enum(GESTURE_ACTIONS).default('click'),
      middlePinch: z.enum(GESTURE_ACTIONS).default('rightClick'),
      scroll: z.enum(GESTURE_ACTIONS).default('scroll'),
      swipeLeft: z.enum(GESTURE_ACTIONS).default('previousApp'),
      swipeRight: z.enum(GESTURE_ACTIONS).default('nextApp'),
      swipeUp: z.enum(GESTURE_ACTIONS).default('pageDown'),
      swipeDown: z.enum(GESTURE_ACTIONS).default('pageUp'),
      fist: z.enum(GESTURE_ACTIONS).default('wheel'),
      pinkyPinch: z.enum(GESTURE_ACTIONS).default('wheel'),
      twoHandZoom: z.enum(GESTURE_ACTIONS).default('zoom')
    }).prefault({}),
    wheel: z.array(commandSchema).length(6).default(DEFAULT_WHEEL),
    /** Gestures that missed their target when they were measured. They do nothing until they pass or the user wants them anyway. */
    unsure: z.array(z.enum(GESTURES)).max(GESTURES.length).default([]),
    /** Gestures the user recorded, and what they do. */
    own: z.array(commandSchema).max(6).default([]),
    signs: z.object({ thumbUp: chosen, thumbDown: chosen, victory: chosen }).prefault({})
  }).prefault({}),
  face: z.object({ signs: z.object({ browsUp: chosen, browsTwice: chosen, mouthOpen: chosen, longBlink: chosen }).prefault({}) }).prefault({}),
  gaze: z.object({
    autoFocus: z.boolean().default(false),
    dwellMs: z.number().min(150).max(2000).default(350),
    dim: z.number().min(0).max(0.7).default(0.3),
    learnFromClicks: z.boolean().default(true),
    readingScroll: z.boolean().default(false),
    /** Shows live on every display where the eyes are. */
    tracker: z.boolean().default(false),
    devices: z.array(deviceSchema).max(8).default([]),
    /** Displays and devices that are no work, by id. */
    distractions: z.array(z.string().max(80)).max(20).default([])
  }).prefault({}),
  lips: z.object({
    commands: z.array(commandSchema).default(DEFAULT_COMMANDS),
    trigger: z.enum(['none', 'openMouth', 'browRaise']).default('none')
  }).prefault({}),
  dictation: z.object({
    cleanUp: z.boolean().default(true),
    language: z.enum(['auto', 'de', 'en']).default('de'),
    /** The user's own words and names, and what the model writes instead. */
    words: z.array(z.object({ word: z.string().trim().min(1).max(60), heard: z.string().max(200) })).max(200).default([])
  }).prefault({}),
  bridge: z.object({ enabled: z.boolean().default(false), token: z.string().default(''), port: z.number().int().min(1024).max(65535).default(47811) }).prefault({})
})
export type Settings = z.infer<typeof settingsSchema>
export type FeatureId = keyof Settings['features']

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Steps that turn version n into n + 1. Add one whenever SETTINGS_VERSION grows. */
const steps: Record<number, (s: Json) => Json> = {
  // 0: files written before the version field existed kept the dim strength under `general`.
  0: (s) => {
    const general = isObject(s['general']) ? s['general'] : {}
    const gaze = isObject(s['gaze']) ? s['gaze'] : {}
    return 'dim' in general && !('dim' in gaze) ? { ...s, gaze: { ...gaze, dim: general['dim'] } } : s
  },
  // 1: a fist could only freeze the cursor. Now it opens the quick wheel.
  1: (s) => {
    const air = isObject(s['air']) ? s['air'] : {}
    const mapping = isObject(air['mapping']) ? air['mapping'] : {}
    return mapping['fist'] === 'freeze' ? { ...s, air: { ...air, mapping: { ...mapping, fist: 'wheel' } } } : s
  },
  // 2: the start page of YouTube became a distraction.
  2: (s) => {
    const guard = isObject(s['guard']) ? s['guard'] : {}
    const rules = guard['rules']
    return Array.isArray(rules) ? { ...s, guard: { ...guard, rules: [...(rules as unknown[]), ...YOUTUBE_START] } } : s
  },
  // 3: several signs together made the phone surer, so it takes less time.
  3: (s) => {
    const guard = isObject(s['guard']) ? s['guard'] : {}
    const t = isObject(guard['thresholds']) ? guard['thresholds'] : {}
    return t['phone'] === 4 ? { ...s, guard: { ...guard, thresholds: { ...t, phone: 2 } } } : s
  },
  // 4: the camera cannot see the ring finger well enough. The little finger took its place.
  4: (s) => {
    const air = isObject(s['air']) ? s['air'] : {}
    const mapping = isObject(air['mapping']) ? air['mapping'] : {}
    const { ringPinch, ...rest } = mapping
    const unsure = Array.isArray(air['unsure']) ? { unsure: air['unsure'].map((x) => (x === 'ringPinch' ? 'pinkyPinch' : (x as unknown))) } : {}
    return { ...s, air: { ...air, ...unsure, mapping: ringPinch === undefined ? rest : { ...rest, pinkyPinch: ringPinch } } }
  },
  // 5: a look at the phone for three seconds is no scrolling.
  5: (s) => {
    const guard = isObject(s['guard']) ? s['guard'] : {}
    const t = isObject(guard['thresholds']) ? guard['thresholds'] : {}
    return t['phone'] === 2 ? { ...s, guard: { ...guard, thresholds: { ...t, phone: 5 } } } : s
  },
  // 6: swipes were off until they were taught, and nobody taught them. All four together are that default, not a measurement.
  6: (s) => {
    const air = isObject(s['air']) ? s['air'] : {}
    const unsure = air['unsure']
    const swipes = ['swipeLeft', 'swipeRight', 'swipeUp', 'swipeDown']
    return Array.isArray(unsure) && swipes.every((x) => unsure.includes(x)) ? { ...s, air: { ...air, unsure: unsure.filter((x) => !swipes.includes(x as string)) as unknown[] } } : s
  }
}

export function defaultSettings(): Settings {
  return settingsSchema.parse({})
}

/** Upgrades and repairs stored settings. A broken field falls back to its default; the rest is kept. */
export function migrateSettings(raw: unknown): Settings {
  let s: Json = isObject(raw) ? structuredClone(raw) : {}
  const from = typeof s['version'] === 'number' ? s['version'] : 0
  for (let v = from; v < SETTINGS_VERSION; v++) s = steps[v]?.(s) ?? s
  s['version'] = SETTINGS_VERSION
  for (let i = 0; i < 1000; i++) {
    const r = settingsSchema.safeParse(s)
    if (r.success) return r.data
    // One at a time: removing a list entry moves the ones behind it.
    drop(s, r.error.issues[0]!.path)
  }
  return defaultSettings()
}

function drop(root: Json, path: PropertyKey[]): void {
  let node: unknown = root
  for (let i = 0; i < path.length - 1; i++) {
    const next: unknown = (node as Record<PropertyKey, unknown>)[path[i]!]
    // One bad list entry costs that entry, not the list.
    if (Array.isArray(next) && typeof path[i + 1] === 'number') {
      next.splice(path[i + 1] as number, 1)
      return
    }
    if (typeof next !== 'object' || next === null) break
    node = next
  }
  if (typeof node === 'object' && node !== null) delete (node as Record<PropertyKey, unknown>)[path[path.length - 1]!]
}
