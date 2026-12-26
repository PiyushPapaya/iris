import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, powerMonitor, screen, systemPreferences, Tray } from 'electron'
import { rm, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { FaceSigns, NO_FACE } from '../engine/face'
import { DARK, LossWatch } from '../engine/loss'
import { Observer } from '../engine/observe'
import { APP_ID, APP_NAME } from '../shared/app'
import { allowed, calls, type CallArg, type CallName, type WindowRole } from '../shared/ipc'
import { pillKind } from '../shared/pill'
import { FACE_SIGNS, migrateSettings, type Action, type Settings } from '../shared/settings'
import type { Watch } from '../shared/recording'
import type { Rect, VisionFrame } from '../shared/signals'
import type { Trained, BlockerView, CursorView, OverlayView, UiState } from '../shared/state'
import { runAction, type IrisFn } from './actions'
import { AirController } from './air/controller'
import { OWN_LIMIT, Teacher } from './air/teach'
import { Bridge, newToken } from './bridge'
import { emptyLive, type Core } from './core'
import { GazeController } from './gaze/controller'
import { RoomController } from './gaze/room'
import { focusedToday, GuardController } from './guard/controller'
import { modeRules, subjectOf } from './guard/rules'
import { Schedule } from './guard/schedule'
import { SoundPlan } from './guard/sounds'
import { captureScreens } from './judge/capture'
import { LocalJudge } from './judge/judge'
import { ModelHost } from './models/host'
import { installedApps, launchTarget, openWindow, type InstalledApp } from './speech/apps'
import { SpeechTest } from './speech/test'
import { ALSO, ANSWERS_SAID, type Target } from '../engine/commands'
import { download, FIXED_SPEECH_MODEL, isInstalled, MODELS, SPEECH_MODEL } from './models/store'
import { registerScheme, setupSession, type Roots } from './protocol'
import { Simulator } from './sim/sim'
import { FACE_NAMES, SEEN_NAMES, THING_NAMES } from '../shared/labels'
import { Recorder } from './recorder/controller'
import { RecordingFiles } from './recorder/files'
import { SpeechController } from './speech/controller'
import { SpeechHost } from './speech/host'
import { Journal } from './journal'
import { Store } from './store'
import { Tabs } from './tabs/controller'
import { Shield } from './ui/shield'
import { pillBounds, WindowFactory } from './ui/windows'
import { applyFrame, sense, VisionController } from './vision/controller'
import { realActuator, RecordingActuator, type Actuator } from './win32/actuator'
import { rectToDip, type DisplayMap } from './win32/coords'
import { watchPhysical } from './win32/physical'
import { exclusiveFullscreen, frameOf, idleMs, isProtected, keyDown, leftOut, listWindows, pixelsPerCm, redrawn } from './win32/windows'

const argv = process.argv
/** Newer results stand further back in the list. */
const lastOfEach = (all: Trained[]): Trained[] => [...new Map(all.map((t) => [t.kind, t])).values()]
/** As often as any camera gives pictures. */
const EVERY_PICTURE = 60
/** The frame stays so many pixels inside its display. */
const FRAME = 3
const LOSSES = { edge: 'at the edge of the picture', dark: 'too dark', fast: 'too fast', small: 'too far away', unclear: 'fingers covered', other: 'no clear reason' } as const
const SIM = argv.includes('--sim') || process.env['IRIS_SIM'] === '1'
/** Lets design reviews take screenshots of Iris. Never on by default. */
const CAPTURE_ALLOWED = argv.includes('--allow-capture') || process.env['IRIS_ALLOW_CAPTURE'] === '1'

app.setAppUserModelId(APP_ID)
app.setName(APP_NAME)
const dataDir = join(app.getPath('appData'), APP_NAME)
app.setPath('userData', process.env['IRIS_DATA'] ?? (SIM ? `${dataDir}-sim` : dataDir))
registerScheme()
// Without this Chromium stops painting covered transparent windows and slows the hidden camera window.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
// Lets the camera window use the neural processor, see renderer/vision/chip.ts. Only pages of Iris itself are ever loaded.
app.commandLine.appendSwitch('enable-features', 'WebMachineLearningNeuralNetwork')
app.on('window-all-closed', () => {})

if (!app.requestSingleInstanceLock()) app.exit(0)
else void app.whenReady().then(main)

function main(): void {
  const devUrl = process.env['ELECTRON_RENDERER_URL'] ?? null
  const res = app.isPackaged ? join(process.resourcesPath, 'res') : join(__dirname, '../../resources')
  const art = app.isPackaged ? join(process.resourcesPath, 'art') : join(__dirname, '../../build')
  const modelsDir = process.env['IRIS_MODELS'] ?? join(dataDir, 'models')
  const roots: Roots = { app: join(__dirname, '../renderer'), res, models: modelsDir }
  setupSession(roots, devUrl)

  const store = new Store(app.getPath('userData'))
  
  // Core --------------------------------------------------------------------

  const readDisplays = (): DisplayMap[] => {
    const primary = screen.getPrimaryDisplay().id
    const real = screen.getAllDisplays().sort((a, b) => Number(b.id === primary) - Number(a.id === primary)).map((d) => {
      const o = screen.dipToScreenPoint({ x: d.bounds.x, y: d.bounds.y })
      return { id: d.id, dip: d.bounds, scale: d.scaleFactor, physical: { x: o.x, y: o.y, width: Math.round(d.bounds.width * d.scaleFactor), height: Math.round(d.bounds.height * d.scaleFactor) } }
    })
    // A second display for checks on a machine that has only one.
    if (!SIM || !process.env['IRIS_SIM_DISPLAYS'] || real.length > 1) return real
    const a = real[0]!
    return [a, { ...a, id: -1, dip: { ...a.dip, x: a.dip.x + a.dip.width }, physical: { ...a.physical, x: a.physical.x + a.physical.width } }]
  }
  const settings = store.settings()
  const shield = new Shield<BrowserWindow>(CAPTURE_ALLOWED, () => settings.general.hideFromCapture, (w) => leftOut(Number(w.getNativeWindowHandle().readBigInt64LE(0))), redrawn)
  const windows = new WindowFactory(devUrl, join(art, 'icon.ico'), shield)
  if (SIM) {
    settings.general.setupDone = true
    settings.general.developer = true
    settings.devices.cameraAllowed = true
    settings.guard.screenChecks = true
    settings.features = { guard: true, air: true, gaze: true, lips: true }
  }
  let displays = readDisplays()
  const sim = SIM ? new Simulator(() => core.displays[0]!) : null
  const recorder = new RecordingActuator({ x: displays[0]!.physical.width / 2, y: displays[0]!.physical.height / 2 })
  const actuator: Actuator = sim
    ? Object.assign(recorder, { focus: (h: number) => (sim.focus(h), recorder.log.push(`focus ${h}`), true), minimize: (h: number) => (sim.minimize(h), recorder.log.push(`minimize ${h}`), true) })
    : realActuator

  let timeShift = 0
  let hintTimer: ReturnType<typeof setTimeout> | undefined
  const state: UiState = {
    settings, sim: SIM, paused: false, suspended: null, camera: 'off', cameraReleased: false, onBattery: powerMonitor.isOnBatteryPower(), reducedMotion: false,
    air: { engaged: false, frozen: false, practice: false, lastGesture: null }, teach: null, handTaught: false, habitsTaught: false, faceTaught: false, trained: lastOfEach(store.trainings()), speechTest: null, thoughts: store.thoughts(),
    gaze: { calibrated: false, errorCm: null, touchUp: false, outdated: false, surfaces: [] }, room: { places: [], close: [], test: null, run: null }, calibration: null,
    lips: { phase: 'idle', text: '' }, dictated: null, training: null, lipStats: { counts: {}, report: [], similar: [] },
    judge: { status: 'off', detail: '', checking: false, log: [] },
    models: MODELS.map((m) => ({ id: m.id, kind: m.kind, label: m.label, size: m.size, installed: false, progress: null, error: null })),
    session: null, report: null, reminder: null, today: { focused: focusedToday(store.sessions(), Date.now()) }, bridge: { connected: false }, recorder: null, hotkeyProblems: [], hint: null
  }
  const core: Core = {
    settings, state, live: emptyLive(), actuator, displays, windows: [], front: null, lastPhysical: 0, lastKey: 0,
    now: () => Date.now() + timeShift,
    idleMs: () => (sim ? (sim.input.idle ? 600_000 : 0) : idleMs()),
    changed: () => {
      dirty = true
    },
    hint: (text) => {
      state.hint = text
      clearTimeout(hintTimer)
      hintTimer = setTimeout(() => {
        state.hint = null
        dirty = true
      }, 3500)
      dirty = true
    }
  }
  let dirty = true
  /** DIP per centimetre. */
  const densityOf = (d: DisplayMap) => (sim ? 50 : pixelsPerCm({ x: d.physical.x + d.physical.width / 2, y: d.physical.y + d.physical.height / 2 }) / d.scale)

  // Windows -----------------------------------------------------------------

  const overlayJson = new Map<number, string>()
  const cursorJson = new Map<number, string>()

  let pill = windows.pill()
  let overlays = new Map<number, BrowserWindow>()
  let blockers: BrowserWindow[] = []
  const blockerAt = new WeakMap<BrowserWindow, string>()
  let control: BrowserWindow | null = null
  let calibration: BrowserWindow | null = null
  let calibrationAt: number | null = null
  let target: BrowserWindow | null = null
  const dev = SIM && !argv.includes('--no-dev') ? windows.dev() : null

  const journal = new Journal(join(app.getPath('userData'), 'journal'), () => settings.general.journal)
  const revive = (win: BrowserWindow, again: () => void) => win.webContents.on('render-process-gone', () => {
    if (!win.isDestroyed()) win.destroy()
    if (!quitting) setTimeout(again, 500)
  })
  const makePill = () => {
    pill = windows.pill()
    revive(pill, makePill)
    watchInput()
  }
  revive(pill, makePill)

  const layOut = () => {
    displays = core.displays = readDisplays()
    if (!pill.isDestroyed()) windows.place(pill, pillBounds())
    for (const o of overlays.values()) if (!o.isDestroyed()) o.destroy()
    for (const b of blockers) if (!b.isDestroyed()) b.destroy()
    blockers = []
    overlays = new Map(displays.map((d) => {
      const win = windows.overlay(d.dip)
      revive(win, layOut)
      // A fresh page has seen nothing yet.
      win.webContents.on('did-finish-load', () => {
        overlayJson.delete(d.id)
        cursorJson.delete(d.id)
      })
      return [d.id, win]
    }))
    dirty = true
  }
  layOut()
  const observer = new Observer()
  for (const e of ['display-added', 'display-removed', 'display-metrics-changed'] as const) screen.on(e as 'display-added', () => {
    layOut()
    takes.displaysChanged()
    gaze.arrange()
  })

  const openControl = (page?: string) => {
    if (!control || control.isDestroyed()) {
      control = windows.control()
      const win = control
      win.on('closed', () => {
        if (control === win) control = null
        state.air.practice = false
        teacher.close()
        if (speechTest.active) speechTest.close()
        room.close()
        air.sync()
        vision.sync()
      })
      if (page) win.webContents.once('did-finish-load', () => setTimeout(() => !win.isDestroyed() && win.webContents.send('nav', page), 200))
    } else {
      if (control.isMinimized()) control.restore()
      control.show()
      control.focus()
      if (page) control.webContents.send('nav', page)
    }
  }

  // Features ----------------------------------------------------------------

  const saveSettings = () => {
    if (!SIM) store.saveSettings(settings)
    dirty = true
  }
  const judgeHost = new ModelHost(() => windows.hidden('model'), () => {
    if (!sim) Object.assign(state.judge, { status: judgeHost.status, detail: judgeHost.detail })
    dirty = true
  }, 20_000)
  const speechModel = (id: string) => ({ dir: join(modelsDir, id), fixed: id === FIXED_SPEECH_MODEL })
  /** A fixed language needs the model that can be told. Without it, the other one is better than none. */
  const chosenSpeech = () => installed(FIXED_SPEECH_MODEL) && (settings.dictation.language !== 'auto' || !installed(SPEECH_MODEL)) ? FIXED_SPEECH_MODEL : SPEECH_MODEL
  const speechHost = new SpeechHost(() => speechModel(chosenSpeech()))
  const tabs = new Tabs(['zen/Profiles', 'Mozilla/Firefox/Profiles'].map((p) => join(app.getPath('appData'), p)))
  const guard = new GuardController(core, store, { judge: sim ?? new LocalJudge(judgeHost) }, sim ? sim.capture : (width) => shield.without(() => captureScreens(width)), saveSettings, () => readWindows(), tabs)
  const installed = (id: string) => state.models.some((m) => m.id === id && m.installed)

  const vision: VisionController = new VisionController(core, () => windows.hidden('vision'), () => {
    const step = takes.active ? takes.step : null
    if (step) return { ...step.rates, look: 5, body: 5, record: step.extra }
    const f = settings.features
    const session = guard.engine.checking && f.guard
    const airOn = !state.paused && !state.suspended && (f.air || state.air.practice)
    const gazeOn = f.gaze && !state.paused && !state.suspended
    // The hand and the phone get a closer look only when something hints at a phone, because both cost power.
    const maybePhone = session && core.idleMs() > 3000 && (core.live.phoneLike || core.live.headDown === true || core.live.zone === 'none' || core.live.zone === 'phone')
    const lipsOn = speech.listening || state.training !== null || speech.watching
    return {
      face: state.calibration || room.busy || lipsOn || state.teach?.lesson === 'face' || (FACE_SIGNS.some((id) => settings.face.signs[id] !== null) && !state.paused && !state.suspended) ? 30 : gazeOn && settings.gaze.tracker ? 30 : vision.viewing || (gazeOn && !gaze.byRay) ? 20 : gazeOn ? 10 : session || airOn ? 5 : 0,
      // While the eyes are set up the graphics chip belongs to them.
      hands: state.calibration || room.busy ? 0 : airOn || (state.teach && !state.paused && !state.suspended) || speech.needsHands || vision.viewing ? EVERY_PICTURE : maybePhone ? 10 : 0,
      body: vision.viewing ? 8 : session || airOn ? 5 : 0,
      // A phone has to be named within a second. While somebody types or uses the mouse it does not matter yet.
      phone: maybePhone ? 4 : vision.viewing || (session && core.idleMs() > 1000) ? 3 : session ? 1 : 0,
      // With the line of sight, pictures without it only tell about the lids. Reading the line of sight takes 45 ms of the graphics chip, so it runs only as often as somebody notices.
      look: state.calibration || room.busy ? 30 : !gazeOn && !vision.viewing ? 0 : settings.gaze.tracker || vision.viewing ? 10 : state.onBattery ? 3 : 5
    }
  }, () => micOn || (settings.features.lips && installed(chosenSpeech())), (on) => {
    if (!on) takes.close()
    dirty = true
    air.sync()
  })
  let micOn = false
  /** The recording that counts. What still arrives from an older one is dropped. */
  let micId = 0

  const runIris = (fn: IrisFn, target: number | null) => {
    const hwnd = target ?? core.front?.hwnd ?? null
    switch (fn) {
      case 'startSession': return void pill.webContents.send('nav', 'start')
      case 'takeBreak': return void (guard.engine.takeBreak() ? guard.publish() : core.hint('No break left right now'))
      case 'pause': return togglePause()
      case 'openControl': return openControl()
      case 'minimize': return void (hwnd !== null && actuator.minimize(hwnd))
      case 'scrollDown':
      case 'scrollUp': {
        if (target !== null && target !== core.front?.hwnd) actuator.focus(target)
        return actuator.wheel(fn === 'scrollDown' ? -480 : 480)
      }
    }
  }
  const run = (a: Action, target: number | null = null) => runAction(core, a, runIris, target)

  const air: AirController = new AirController(core, (a) => run(a), () => gaze.confirm(), () => vision.viewing, (e) => observer.events(e, Date.now()))
  const teacher = new Teacher(core, store, () => {
    saveSettings()
    air.sync()
  }, () => sendTo(control, 'cue', { name: 'cue' }))
  guard.phoneAsked = {
    asked: () => sense.habits.mark(),
    answered: (h) => {
      const poses = sense.habits.take()
      if (h) teacher.addHabits(h, poses)
    }
  }
  const gaze = new GazeController(core, store, () => air.held || (!sim && keyDown(1)), densityOf, (d) => {
    if (d && calibration && !calibration.isDestroyed() && calibrationAt === d.id) return
    calibration?.destroy()
    calibration = d ? windows.calibration(d.dip) : null
    calibrationAt = d?.id ?? null
  })
  const room = new RoomController(core, store, densityOf, () => gaze.lens, () => sendTo(control, 'cue', { name: 'cue' }))
  gaze.onLearn = (r) => journal.add(core.now(), { k: 'click', want: r.want, got: r.got, cm: r.errorCm, used: r.used, g: r.f, at: r.at })
  guard.onHappened = air.onHappened = (h) => journal.add(core.now(), h)
  let apps: InstalledApp[] = sim ? [{ name: 'Notepad', id: 'notepad' }, { name: 'Zen Browser', id: 'zen' }] : []
  /** The Start menu is read when it may be needed, and again when it is a day old. */
  let appsAt = 0
  const readApps = async () => {
    if (!sim && Date.now() - appsAt > 86_400_000) {
      appsAt = Date.now()
      const found = await installedApps()
      if (found.length > 0) apps = found
      else appsAt = 0
    }
    return apps
  }
  const openApp = (a: InstalledApp) => {
    const open = openWindow(core.windows, a)
    if (open) actuator.focus(open.hwnd)
    else if (!actuator.launch(launchTarget(a.id))) core.hint(`Could not open ${a.name}`)
  }
  const startMode = (id: string) => {
    const m = settings.company.modes.find((x) => x.id === id)
    if (!m || state.recorder || guard.engine.running) return core.hint(m ? 'End this session first' : 'This study mode is gone')
    if (!settings.features.guard) return core.hint('Turn on Guard first')
    // A stored id only counts if Windows still lists it.
    void readApps().then((all) => m.apps.forEach((a) => {
      const app = all.find((x) => x.id === a.id)
      if (app) openApp(app)
      else core.hint(`${a.name} is not installed any more`)
    }))
    guard.start({ goal: m.goal, minutes: m.minutes, mode: m.mode, places: m.places }, modeRules(m.work, subjectOf(m.goal)))
    syncAll()
  }
  const park = (text: string) => {
    state.thoughts = [{ id: `t${Date.now()}`, at: core.now(), goal: state.session?.goal ?? '', text }, ...state.thoughts].slice(0, 200)
    store.saveThoughts(state.thoughts)
    core.hint('Parked. It is stored on this laptop until you delete it')
  }
  const voiceTargets = (): Target[] => {
    const v = state.session
    return [
      ...(v?.question?.options ?? []).map((o): Target => ({ kind: 'answer', id: o, label: o, says: [o, ...(ANSWERS_SAID[o] ?? [])] })),
      ...(v?.reason && v.step !== 'none' ? [{ kind: 'guard', id: 'back', label: 'Back to work', says: ['back to work', 'zurück zur Arbeit', 'weiter lernen'] }, { kind: 'guard', id: 'wrong', label: 'That was wrong', says: ['that was wrong', 'das war falsch', 'das stimmt nicht'] }] satisfies Target[] : []),
      ...settings.lips.commands.map((c): Target => ({ kind: 'command', id: c.id, label: c.label, says: [c.label, ...(ALSO[c.id] ?? [])] })),
      ...settings.company.modes.map((m): Target => ({ kind: 'mode', id: m.id, label: m.name, says: [m.name, ...['Lernmodus', 'Modus', 'starte', 'start', 'study', 'lerne'].map((w) => `${w} ${m.name}`), `${m.name} lernen`, `${m.name} Modus`] })),
      ...apps.map((a): Target => ({ kind: 'app', id: a.id, label: a.name, says: [] }))
    ]
  }
  const mic = {
    start: () => {
      micOn = true
      vision.send('audio.record', { on: true, id: ++micId, deviceId: settings.devices.micId })
    },
    stop: () => {
      micOn = false
      vision.send('audio.record', { on: false, id: micId, deviceId: settings.devices.micId })
    }
  }
  /** The other model is only loaded while it is compared. */
  const speechTest = new SpeechTest(core, mic, () => MODELS.filter((m) => m.kind === 'speech' && installed(m.id)).map((m) => {
    const host = new SpeechHost(() => speechModel(m.id))
    const language = settings.dictation.language === 'en' ? 'en' : 'de'
    return { id: m.id, label: m.label, asr: host, languages: [language] }
  }), ({ room, results, wrong, loud }) => {
    // The sentences are Iris's own, so what was written instead may be kept. It shows which words go wrong.
    store.addSpeechTest({ at: Date.now(), room, loud, results, wrong })
    const share = results.map((r) => 1 - r.corrected / r.words)
    const r: Trained = { kind: 'speech', at: Date.now(), kept: true, score: Math.max(0, ...share), results: results.map((x, i) => ({ name: x.label, before: null, after: Math.max(0, share[i]!), wrong: 0 })) }
    store.addTraining(r)
    state.trained = [...state.trained.filter((x) => x.kind !== 'speech'), r]
  })
  const speech: SpeechController = new SpeechController(core, store, speechHost, mic, () => installed(chosenSpeech()), (a) => run(a, gaze.lookedAt), {
    targets: () => voiceTargets(),
    run: (u) => {
      if (u.kind === 'park') park(u.text)
      else if (u.kind === 'answer') guard.answer(u.id)
      else if (u.kind === 'guard') u.id === 'wrong' ? guard.wrong() : guard.backToWork()
      else if (u.kind === 'mode') startMode(u.id)
      else if (u.kind === 'app') openApp(apps.find((a) => a.id === u.id)!)
      else run(settings.lips.commands.find((c) => c.id === u.id)!.action, gaze.lookedAt)
    }
  })
  const bridge = new Bridge((t) => guard.onTab(t), (on) => {
    state.bridge.connected = on
    dirty = true
  })

  const takes: Recorder = new Recorder(core, new RecordingFiles(join(app.getPath('userData'), 'recordings')), {
    sound: (s) => vision.post('sound', s),
    target: (id) => {
      const had = target !== null
      target?.destroy()
      target = null
      const d = displays.find((x) => x.id === id)
      if (d) target = windows.calibration(d.dip)
      else if (had) vision.view(true)
    },
    changed: () => {
      air.sync()
      gaze.clear()
      vision.sync()
    },
    pxPerCm: densityOf
  })

  if (sim) {
    gaze.install(sim.profile(displays, core.now()))
    speech.install(sim.templates())
    state.camera = 'on'
    state.judge.status = 'ready'
  }

  const syncJudge = () => {
    if (sim) return
    const wanted = settings.guard.screenChecks && settings.features.guard && guard.engine.running
    if (!settings.guard.screenChecks) state.judge.status = 'off'
    else if (!installed(settings.guard.modelId)) state.judge.status = 'noModel'
    // The model only takes up memory while a session runs.
    if (wanted && installed(settings.guard.modelId)) {
      if (judgeHost.status === 'off') judgeHost.start(settings.guard.modelId)
    } else if (judgeHost.status !== 'off') judgeHost.stop()
  }
  let bridgeKey = ''
  const syncBridge = () => {
    const b = settings.bridge
    const key = `${b.enabled}|${b.port}|${b.token}`
    if (key === bridgeKey) return
    bridgeKey = key
    if (b.enabled && b.token) bridge.start(b.port, b.token)
    else bridge.stop()
  }
  const syncAll = () => {
    state.reducedMotion = settings.general.reducedMotion || systemPreferences.getAnimationSettings().prefersReducedMotion
    guard.sync()
    air.sync()
    syncJudge()
    syncBridge()
    vision.sync()
    if (!settings.features.lips) {
      speech.abort()
      // The microphone must never outlive the switch.
      if (speechTest.active) speechTest.close()
    }
    speech.sync()
    if (!settings.features.gaze) gaze.clear()
    gaze.publish()
    if (!SIM && app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.general.startWithWindows })
    dirty = true
  }

  const refreshModels = async () => {
    for (const m of MODELS) state.models.find((x) => x.id === m.id)!.installed = await isInstalled(modelsDir, m)
    syncJudge()
    speech.sync()
    dirty = true
  }

  // Emergency exits ---------------------------------------------------------

  let quitting = false
  const quit = () => {
    if (quitting) return
    quitting = true
    try {
      air.stop()
      speech.abort()
      speechHost.stop()
      journal.flush(core.now())
      // Everything visible goes first, so nothing stays on screen if the rest is slow.
      for (const w of BrowserWindow.getAllWindows()) w.destroy()
      bridge.stop()
    } finally {
      app.exit(0)
    }
  }
  const togglePause = () => {
    state.paused = !state.paused
    takes.run('stop')
    air.sync()
    gaze.clear()
    if (state.paused) {
      speech.abort()
      if (state.calibration) gaze.cancel()
      room.close()
      teacher.close()
      speechTest.close()
    }
    vision.sync()
    dirty = true
    flush()
  }

  const PAUSE = 'Ctrl+Alt+Space'
  const QUIT = 'Ctrl+Alt+Shift+Q'
  const held = { lips: false, dictate: false, command: false }
  const shortcutKeys = (a: string) => a.split('+').map((k) => ({ ctrl: 0x11, alt: 0x12, shift: 0x10, space: 0x20 })[k.toLowerCase()] ?? k.toUpperCase().charCodeAt(0))
  const register = () => {
    globalShortcut.unregisterAll()
    const bad: string[] = []
    const bind = (keys: string, fn: () => void) => {
      try {
        if (!globalShortcut.register(keys, fn)) bad.push(keys)
      } catch {
        bad.push(keys)
      }
    }
    bind(PAUSE, togglePause)
    bind(QUIT, quit)
    bind(settings.hotkeys.lips, () => {
      if (state.recorder) return
      held.lips = true
      speech.startListening(null)
    })
    bind(settings.hotkeys.dictate, () => {
      if (held.dictate || held.command || state.recorder || state.speechTest) return
      held.dictate = true
      speech.startDictation()
    })
    bind(settings.hotkeys.command, () => {
      if (held.command || held.dictate || state.recorder || state.speechTest) return
      held.command = true
      void readApps()
      speech.startCommand()
    })
    state.hotkeyProblems = bad
    dirty = true
  }
  register()
  // Another program may own a shortcut. The two emergency exits then still work by reading the keys directly.
  const down = { pause: false, quit: false }
  setInterval(() => {
    const on = (k: string) => shortcutKeys(k).every(keyDown)
    if (state.hotkeyProblems.includes(QUIT) && on(QUIT)) quit()
    if (state.hotkeyProblems.includes(PAUSE)) {
      const p = on(PAUSE) && !keyDown(0x10)
      if (p && !down.pause) togglePause()
      down.pause = p
    }
    // Shortcuts only report the press, so the release is read here.
    if (held.lips && !on(settings.hotkeys.lips)) {
      held.lips = false
      speech.stopListening()
    }
    if (held.command && !on(settings.hotkeys.command)) {
      held.command = false
      speech.stopDictation()
    }
    if (speech.cancelable && keyDown(0x1b)) speech.cancel()
    if (held.dictate && !on(settings.hotkeys.dictate)) {
      held.dictate = false
      speech.stopDictation()
    }
  }, 40)

  // Real input --------------------------------------------------------------

  const watchInput = () => {
    if (sim) return
    watchPhysical(pill, (e) => {
      core.lastPhysical = core.now()
      if (e.kind === 'mouse' && e.wheel) guard.onWheel()
      if (e.kind === 'key') core.lastKey = core.now()
      if (settings.features.air) air.onPhysical()
      if (e.kind === 'mouse' && e.down === 'left' && settings.features.gaze) gaze.onClick(actuator.cursor())
    })
  }
  watchInput()

  // Loops -------------------------------------------------------------------

  const ownPids = () => new Set([process.pid, ...app.getAppMetrics().map((m) => m.pid)])
  let ours = ownPids()
  function readWindows(): void {
    core.windows = sim ? sim.windows() : listWindows(displays.map((d) => d.physical), ours)
    core.front = core.windows.find((w) => w.state === 'front') ?? core.windows.find((w) => w.hwnd === core.front?.hwnd && w.state !== 'minimized') ?? core.windows.find((w) => w.state === 'visible') ?? null
  }

  const faces = new FaceSigns(store.face() ?? NO_FACE)
  teacher.onFace = (own) => (faces.own = own ?? NO_FACE)
  const mapped = () => new Set(FACE_SIGNS.filter((id) => settings.face.signs[id] !== null))
  /** Signs of the face only work next to a quiet mouth, and never while words are read from it. */
  const watchFace = (f: VisionFrame) => {
    if (f.face === undefined || (mapped().size === 0 && !vision.viewing)) return
    if (state.paused || state.suspended || state.teach || state.calibration || room.busy || state.training || state.lips.phase !== 'idle') return faces.reset()
    const id = faces.frame(f.face, f.t, vision.viewing && mapped().size === 0 ? new Set(FACE_SIGNS) : mapped())
    if (!id) return
    const action = settings.face.signs[id]
    observer.log(Date.now(), `${FACE_NAMES[id][0]}${action ? '' : ', nothing chosen for it'}`)
    if (!action) return
    journal.add(core.now(), { k: 'face', id })
    run(action)
  }
  const losses = new LossWatch()
  /** Since when it has been too dark for the hand, and when that was said last. */
  let dim = { since: 0, said: -1e9 }
  const watchHand = (f: VisionFrame) => {
    const loss = losses.frame(f, f.t)
    if (loss) {
      journal.add(core.now(), { k: 'lost', ...loss })
      observer.log(Date.now(), `Hand lost for ${Math.round(loss.ms)} ms: ${LOSSES[loss.why]}`)
    }
    if (!f.hands?.length || state.paused || !(settings.features.air || state.air.practice)) return
    if (f.light >= DARK) dim.since = 0
    else {
      dim.since ||= core.now()
      if (core.now() - dim.since < 3000 || core.now() - dim.said < 600_000) return
      dim = { since: 0, said: core.now() }
      core.hint('Too dark to see your fingers exactly. Turn on a light')
    }
  }

  const onFrame = (f: VisionFrame) => {
    applyFrame(core, f)
    if (!state.recorder) watchHand(f)
    vision.onFrame()
    if (sim && vision.viewing) vision.post('view.frame', f)
    // Nothing reacts to the hands, eyes or lips that are being recorded.
    if (state.recorder) return
    teacher.onFrame(f)
    watchFace(f)
    gaze.onFrame(f)
    room.onFrame(f)
    if (settings.features.air || state.air.practice || vision.viewing) air.onFrame(f)
    speech.onFrame(f)
    if (vision.viewing) observer.frame(f, Date.now(), air.view)
  }

  const sounds = new SoundPlan()
  const schedule = new Schedule()
  let moments = 0
  /** Every second of a session, and now and then outside of one. */
  const writeDown = () => {
    if (state.paused || state.recorder || state.calibration || state.camera !== 'on' || (!guard.engine.checking && ++moments % 5 !== 0)) return
    const l = core.live
    journal.add(core.now(), {
      k: 's', ...gaze.moment, zone: l.zone, ...guard.apps(), state: guard.engine.checking ? guard.engine.state : null, why: guard.engine.why?.source ?? null,
      idle: Math.round(core.idleMs() / 1000), face: l.face, phone: l.signalConfidence.phone, down: l.headDown, habit: l.habit, held: l.held, light: l.light
    })
  }
  const tickSecond = () => {
    if (!sim) tabs.tick(settings.guard.readTabs && guard.engine.checking, Date.now())
    guard.tick()
    writeDown()
    const sound = sounds.next(state.session, core.now())
    if (sound && settings.company.sounds && !state.paused) sendTo(pill, 'cue', { name: sound, volume: settings.company.volume })
    const due = schedule.tick(settings.company.times, core.now(), state.session !== null || !settings.features.guard)
    if (due?.id !== state.reminder?.id) {
      state.reminder = due
      dirty = true
    }
    if (state.session?.phase === 'asking') syncJudge()
  }
  const sits = ({ slouch, lean, reach }: typeof core.live.body): string => {
    const said = [slouch && 'slouching', lean && 'leaning to one side', reach && 'an arm reaches down'].filter((x) => typeof x === 'string').join(', ')
    if (said) return said[0]!.toUpperCase() + said.slice(1)
    return slouch === null && lean === null && reach === null ? 'Shoulders not in the picture' : slouch === null ? 'Not known yet. Iris learns it while you type' : 'Sitting as usual'
  }
  const looks = (): string => {
    const v = faces.view
    if (!core.live.face) return 'Not in the picture'
    if (v.busy) return { talking: 'Talking, so no sign counts', laughing: 'Laughing, so no sign counts', moving: 'Looking around, so no sign counts' }[v.busy]
    const far = ([['Brows', v.brows], ['Mouth', v.jaw], ['Eyes closed', v.lids]] as const).filter(([, x]) => x > 0.25).map(([n, x]) => `${n} ${Math.min(100, Math.round(x * 100))} %`)
    return far.length > 0 ? far.join(', ') : 'Resting'
  }
  const watch = (): Watch => {
    const v = state.session
    const said = !v ? 'No session is running, so Guard does nothing.' : `${{ FOCUSED: 'Focused', DRIFTING: 'Drifting', SLACKING: 'Off goal', AWAY: 'Away', BREAK: 'On a break', UNKNOWN: 'Not clear, so nothing happens' }[v.state]}${v.reason ? `: ${v.reason.text}` : ''}`
    observer.state('guard', Date.now(), `Guard: ${said}`)
    return {
      gesture: state.paused ? { name: 'Control is paused', score: null, checks: [] } : observer.gesture,
      map: room.map(),
      look: core.live.room.thing ? `${core.live.room.thing} in your hand` : core.live.room.place ? (state.room.places.find((p) => p.id === core.live.room.place)?.name ?? '') : !state.gaze.calibrated ? `Unknown. Your displays are not set up${state.room.places.length > 0 ? '' : ', and no place in the room is'}.` : core.live.spot ? (state.gaze.surfaces.find((s) => s.id === core.live.spot!.id)?.name ?? '') : core.live.zone ? 'Somewhere else' : core.live.look ? 'Not clear: a display or device is not calibrated' : 'Eyes not visible',
      body: sits(core.live.body), face: looks(),
      phone: { seen: core.live.phone, score: core.live.signalConfidence.phone }, things: core.live.things.map((x) => `${THING_NAMES[x.kind]}, ${Math.round(x.score * 100)} %${x.held ? ', in your hand' : ''}`), around: [...new Set(core.live.around)].map((x) => SEEN_NAMES[x]), guard: { text: said, evidence: v ? guard.engine.evidence() : [] }, history: observer.history
    }
  }
  let n = 0
  setInterval(() => {
    n++
    const eager = settings.features.gaze && !state.paused
    if (n % (eager ? 5 : 20) === 0) readWindows()
    if (n % 20 === 0) {
      if (n % 200 === 0) ours = ownPids()
      const s = sim ? null : exclusiveFullscreen() ? ('fullscreen' as const) : null
      if (s !== state.suspended) {
        state.suspended = s
        if (s) room.close()
        air.sync()
        vision.sync()
        dirty = true
      }
      vision.tick()
      tickSecond()
    }
    gaze.tick()
    room.tick()
    takes.tick()
    speech.tick()
    if (vision.viewing && n % 2 === 0) vision.post('watch', watch())
    draw()
  }, 50)
  if (sim) setInterval(() => {
    // During a calibration the simulated eyes follow the dot, as real ones would.
    const step = state.calibration?.step
    if (step?.type === 'dot') Object.assign(sim.input, sim.look(core.displays.find((d) => d.id === calibrationAt)!.dip, state.calibration!.surface, step.at))
    const f = sim.frame(core.now())
    if (sim.input.camera !== state.camera) vision.status(sim.input.camera)
    if (sim.input.camera === 'on') {
      onFrame(f)
      if (takes.active) takes.onFrame({ ...f, at: f.t, ms: {} })
    }
  }, 33)

  // Drawing -----------------------------------------------------------------

  const sendTo = (w: BrowserWindow | null, channel: string, data: unknown) => {
    if (w && !w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send(channel, data)
  }
  const flush = () => {
    if (!dirty) return
    dirty = false
    for (const w of [pill, control, calibration, target, dev, ...overlays.values(), ...blockers]) sendTo(w, 'state', state)
    if (vision.viewing) vision.post('state', state)
  }
  setInterval(() => {
    flush()
    for (const w of [pill, control, dev]) sendTo(w, 'live', core.live)
    if (sim) sendTo(dev, 'dev.log', { log: recorder.log, input: sim.input, pill: pillKind(state), pos: recorder.pos })
  }, 33)

  const markerJson = new Map<number, string>()
  setInterval(() => {
    const m = state.suspended === 'fullscreen' ? null : gaze.marker()
    for (const d of displays) {
      const view = m && inside(d, m) ? { x: Math.round(m.x - d.dip.x), y: Math.round(m.y - d.dip.y), r: Math.round(m.r) } : null
      const json = JSON.stringify(view)
      if (markerJson.get(d.id) === json) continue
      markerJson.set(d.id, json)
      sendTo(overlays.get(d.id) ?? null, 'marker', view)
      if (calibrationAt === d.id) sendTo(calibration, 'marker', view)
    }
  }, 33)

  setInterval(() => {
    const at = state.suspended ? null : air.cursor
    const cursor = at ? rectToDip(displays, { ...at, width: 0, height: 0 }) : null
    for (const d of displays) {
      const view: CursorView | null = cursor && inside(d, cursor) ? { x: cursor.x - d.dip.x, y: cursor.y - d.dip.y, pinch: Math.round(core.live.pinch * 50) / 50, frozen: state.air.frozen, clicks: air.clicks } : null
      const json = JSON.stringify(view)
      if (cursorJson.get(d.id) === json) continue
      cursorJson.set(d.id, json)
      sendTo(overlays.get(d.id) ?? null, 'cursor', view)
    }
  }, 8)

  const inside = (d: DisplayMap, r: { x: number; y: number }) => r.x >= d.dip.x && r.y >= d.dip.y && r.x < d.dip.x + d.dip.width && r.y < d.dip.y + d.dip.height

  function draw(): void {
    const v = state.session
    const hide = state.suspended === 'fullscreen'
    const guardDim = v?.step === 'dim'
    const gazeDim = gaze.active && core.front && !isProtected(core.front.process) && !core.front.maximized ? settings.gaze.dim : 0
    const frontRect = core.front ? rectToDip(displays, sim ? core.front.rect : (frameOf(core.front.hwnd) ?? core.front.rect)) : null
    const framed = gaze.active ? gaze.framed : null
    const target = framed && rectToDip(displays, sim ? framed.rect : (frameOf(framed.hwnd) ?? framed.rect))
    // A maximized window reaches over the edges of its display, where nobody would see the frame.
    const within = (r: Rect, d: DisplayMap): Rect | null => {
      const [x, y] = [Math.max(r.x, d.dip.x + FRAME), Math.max(r.y, d.dip.y + FRAME)]
      const [width, height] = [Math.min(r.x + r.width, d.dip.x + d.dip.width - FRAME) - x, Math.min(r.y + r.height, d.dip.y + d.dip.height - FRAME) - y]
      return width > 40 && height > 40 ? { x, y, width, height } : null
    }
    const wheelAt = air.wheel ? rectToDip(displays, { ...air.wheel.at, width: 0, height: 0 }) : null
    for (const d of displays) {
      const win = overlays.get(d.id)
      if (!win || win.isDestroyed()) continue
      const local = <T extends { x: number; y: number }>(r: T): T => ({ ...r, x: r.x - d.dip.x, y: r.y - d.dip.y })
      const edge = !hide && target ? within(target, d) : null
      const view: OverlayView = {
        dim: hide || v?.step === 'block' ? 0 : guardDim ? 0.62 : gazeDim,
        hole: !guardDim && gazeDim > 0 && frontRect ? local(frontRect) : null,
        frame: edge && local(edge),
        wheel: !hide && air.wheel && wheelAt && inside(d, wheelAt) ? { ...local({ x: wheelAt.x, y: wheelAt.y }), items: settings.air.wheel, index: air.wheel.index } : null
      }
      const json = JSON.stringify(view)
      if (overlayJson.get(d.id) === json) continue
      overlayJson.set(d.id, json)
      sendTo(win, 'overlay', view)
    }
    drawBlockers(hide)
  }

  function drawBlockers(hide: boolean): void {
    const v = state.session
    const why = guard.engine.blocked
    let areas: Electron.Rectangle[] = []
    // Task Manager and accessibility tools stay reachable, whatever is being covered.
    const system = core.front && isProtected(core.front.process) && core.front.process !== 'explorer.exe'
    if (v?.block && why && !hide && !system) {
      if (why.target) areas = guard.blockedWindows().map((w) => {
        const r = rectToDip(displays, sim ? w.rect : (frameOf(w.hwnd) ?? w.rect))
        return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
      })
      else areas = displays.map((d) => d.dip)
    }
    while (blockers.length < areas.length) {
      const win = windows.blocker(areas[blockers.length]!)
      win.webContents.once('did-finish-load', () => (dirty = true))
      blockers.push(win)
    }
    blockers.forEach((win, i) => {
      if (win.isDestroyed()) return
      const a = areas[i]
      if (!a) {
        if (win.isVisible()) win.hide()
        return
      }
      const at = `${a.x},${a.y},${a.width},${a.height}`
      if (blockerAt.get(win) !== at) {
        blockerAt.set(win, at)
        windows.place(win, a)
      }
      const data: BlockerView = { goal: v!.goal, remaining: v!.remaining, reason: v!.reason?.text ?? '', since: v!.reason?.since ?? 0, unlockAt: v!.block!.unlockAt - timeShift, allowancesLeft: v!.allowancesLeft }
      sendTo(win, 'blocker', data)
      if (!win.isVisible()) {
        win.showInactive()
        win.setAlwaysOnTop(true, 'screen-saver')
        // The pill stays in reach above every cover.
        pill.moveTop()
      }
    })
    blockers = blockers.filter((w) => !w.isDestroyed())
  }

  // Requests from windows ---------------------------------------------------

  const downloads = new Map<string, AbortController>()
  type Handlers = { [K in CallName]: (arg: CallArg<K>, sender: Electron.WebContents) => unknown }
  const roomDo = (start: () => void) => {
    if (state.recorder) return core.hint('Close the recorder first')
    if (state.camera !== 'on') return core.hint('The camera is off')
    start()
    vision.sync()
  }
  const handlers: Handlers = {
    'state.get': () => state,
    'settings.set': ({ path, value }) => setSetting(path, value),
    'pause.toggle': togglePause,
    'app.quit': () => (guard.engine.running && guard.engine.effectiveMode() === 'hardcore' ? core.hint('Hardcore session. Press Ctrl+Alt+Shift+Q to quit') : quit()),
    'app.openControl': (a) => openControl(a?.page),
    'session.open': () => pill.webContents.send('nav', 'start'),
    'pill.interactive': (on) => pill.setIgnoreMouseEvents(!on, { forward: true }),
    'pill.focus': (on) => {
      pill.setFocusable(on)
      if (on) pill.focus()
      else pill.blur()
      // Changing focusability on Windows resets both of these.
      pill.setSkipTaskbar(true)
      pill.setAlwaysOnTop(true, 'screen-saver')
    },
    'camera.release': (on) => {
      state.cameraReleased = on
      vision.sync()
      dirty = true
    },
    'session.start': (a) => {
      if (state.recorder) return core.hint('Close the recorder first')
      if (!settings.features.guard) return core.hint('Turn on Guard first')
      if (guard.engine.running) return
      guard.start(a)
      syncAll()
    },
    'session.setMode': (m) => {
      guard.engine.setMode(m)
      guard.publish()
    },
    'session.break': () => {
      guard.engine.takeBreak()
      guard.publish()
      vision.sync()
    },
    'session.endBreak': () => {
      guard.engine.endBreak()
      guard.publish()
    },
    'session.backToWork': () => guard.backToWork(),
    'session.wrong': () => guard.wrong(),
    'session.answer': (a) => guard.answer(a),
    'session.holdExit': (on) => guard.engine.holdExit(on, core.now()),
    'session.end': ({ phrase }) => {
      const ok = guard.engine.endEarly(phrase)
      guard.publish()
      syncAll()
      return ok
    },
    'session.finish': (a) => {
      guard.finish(a)
      syncAll()
    },
    'session.closeReport': () => guard.closeReport(),
    'study.answer': (a) => {
      const t = schedule.answer(a, core.now())
      state.reminder = null
      dirty = true
      if (a === 'start' && t) handlers['session.start']({ goal: t.goal, minutes: t.minutes, mode: settings.guard.mode, places: settings.guard.presets[0]?.places ?? ['laptop'] }, pill.webContents)
    },
    'study.mode': (id) => startMode(id),
    'apps.list': () => readApps(),
    'study.next': (text) => {
      settings.company.next = text && state.session ? { goal: state.session.goal, text } : null
      saveSettings()
      dirty = true
    },
    'thought.add': (t) => park(t),
    'thought.remove': (id) => {
      state.thoughts = id === 'all' ? [] : state.thoughts.filter((t) => t.id !== id)
      store.saveThoughts(state.thoughts)
      dirty = true
    },
    'rules.add': (r) => {
      const id = `u:${r.field}:${r.pattern.toLowerCase()}`
      settings.guard.rules = [...settings.guard.rules.filter((x) => x.id !== id), { ...r, pattern: r.pattern.toLowerCase(), id, source: 'user' }]
      saveSettings()
    },
    'rules.remove': (id) => {
      settings.guard.rules = settings.guard.rules.filter((r) => r.id !== id)
      saveSettings()
    },
    'stats.get': () => store.sessions(),
    'models.download': (id) => void startDownload(id),
    'models.cancel': (id) => downloads.get(id)?.abort(),
    'models.remove': async (id) => {
      if (!MODELS.some((m) => m.id === id) || downloads.has(id)) return
      judgeHost.stop()
      speechHost.stop()
      const dir = join(modelsDir, id)
      if (dir.startsWith(modelsDir + sep)) await rm(dir, { recursive: true, force: true })
      await refreshModels()
    },
    'gaze.calibrate': ({ kind, surfaces }) => {
      if (state.camera !== 'on') return core.hint('The camera is off')
      gaze.start(kind, surfaces)
      vision.sync()
    },
    'gaze.step': (c) => {
      gaze.step(c)
      vision.sync()
    },
    'gaze.cancel': () => {
      gaze.cancel()
      vision.sync()
    },
    'gaze.remove': (id) => gaze.remove(id),
    'room.add': ({ kind, name }) => roomDo(() => room.add(kind, name)),
    'room.again': (id) => roomDo(() => room.again(id)),
    'room.test': () => roomDo(() => room.test()),
    'room.remove': (id) => room.remove(id),
    'room.join': ([a, b]) => room.join(a, b),
    'room.step': (c) => {
      if (c === 'stop') room.close()
      else room.step()
      vision.sync()
    },
    'air.practice': (on) => {
      state.air.practice = on
      state.air.lastGesture = null
      syncAll()
    },
    'air.teach': (c) => {
      const opens = c === 'signs' || c === 'motion' || c === 'habits' || c === 'face'
      if (opens && state.recorder) return core.hint('Close the recorder first')
      if (state.paused && (opens || c === 'record')) return core.hint('Iris is paused')
      if (opens) teacher.open(c)
      else teacher[c]()
      air.sync()
      vision.sync()
    },
    'air.own': (o) => {
      if (state.recorder) return core.hint('Close the recorder first')
      if (state.paused) return core.hint('Iris is paused')
      if (settings.air.own.length >= OWN_LIMIT && !settings.air.own.some((x) => x.id === o.id)) return core.hint(`Six gestures of your own are the most`)
      // Its id must not look like a gesture that exists.
      teacher.open('own', { ...o, id: o.id.startsWith('own-') ? o.id : `own-${o.id}` })
      air.sync()
      vision.sync()
    },
    'air.removeOwn': (id) => teacher.removeOwn(id),
    'lips.listen': (on) => (on ? speech.startListening('mouth') : speech.stopListening()),
    'lips.dictate': (on) => (on ? speech.startDictation() : speech.stopDictation()),
    'speech.test': (c) => {
      // Stopping and closing always work.
      if (c !== 'stop' && c !== 'close' && (state.paused || !settings.features.lips)) return core.hint(state.paused ? 'Iris is paused' : 'Turn on Silent Speech first')
      if (c === 'quiet' || c === 'noisy') {
        speech.abort()
        // Two models at once would fight for memory and spoil the time.
        speechHost.stop()
        speechTest.open(c)
      } else if (c === 'record' || c === 'stop') speechTest.record(c === 'record')
      else if (c === 'back') speechTest.back()
      else {
        speechTest.close()
        speech.sync()
      }
    },
    'lips.train': (id) => {
      speech.train(id)
      vision.sync()
    },
    'lips.trainAll': () => {
      speech.trainAll()
      vision.sync()
    },
    'lips.take': (on) => speech.take(on),
    'lips.stopTraining': () => {
      speech.stopTraining()
      vision.sync()
    },
    'lips.clear': (id) => speech.clear(id),
    'lips.saveCommand': (c) => {
      const list = settings.lips.commands
      settings.lips.commands = list.some((x) => x.id === c.id) ? list.map((x) => (x.id === c.id ? c : x)) : [...list, c]
      saveSettings()
    },
    'lips.removeCommand': (id) => {
      settings.lips.commands = settings.lips.commands.filter((c) => c.id !== id)
      speech.clear(id)
      saveSettings()
    },
    'view.open': () => vision.view(true),
    'view.setup': () => {
      if (state.camera !== 'on') return core.hint('The camera is off')
      if (guard.engine.running) return core.hint('End the session first')
      if (!settings.features.gaze) setSetting('features.gaze', true)
      const open = state.gaze.surfaces.filter((s) => s.kind === 'display' && (s.errorCm === null || state.gaze.outdated))
      gaze.start('full', open.map((s) => s.id))
      vision.sync()
    },
    'view.camera': (id) => setSetting('devices.cameraId', id),
    'rec.run': (c) => {
      if (c === 'open' && guard.engine.running) return core.hint('End the session first')
      if (c === 'open') speech.abort()
      takes.run(c)
    },
    'rec.goTo': (id) => takes.goTo(id),
    'data.export': async () => {
      const r = await dialog.showSaveDialog({ defaultPath: `${APP_NAME.toLowerCase()}-data.json`, filters: [{ name: 'JSON', extensions: ['json'] }] })
      if (r.canceled || !r.filePath) return false
      await writeFile(r.filePath, store.exportAll(), 'utf8')
      return true
    },
    'data.deleteAll': () => {
      if (guard.engine.running) return core.hint('End the session first')
      journal.clear()
      settings.general.journal = false
      store.deleteAll()
      if (!SIM && app.isPackaged) app.setLoginItemSettings({ openAtLogin: false })
      app.relaunch()
      quit()
    },
    'bridge.newToken': () => {
      settings.bridge.token = newToken()
      settings.bridge.enabled = true
      saveSettings()
      syncBridge()
    },
    'vision.frame': (f) => onFrame(f),
    'vision.record': (f) => takes.onFrame(f),
    'vision.status': ({ status, detail }) => (detail && (takes.camera = detail), status === 'starting' ? vision.hello() : status === 'off' ? vision.released() : vision.status(status)),
    'audio.level': (l) => {
      core.live.level = l
    },
    'audio.chunk': ({ id, pcm }) => {
      if (id === micId) (speechTest.active ? speechTest : speech).onChunk(pcm)
    },
    'audio.end': ({ id, error }) => {
      if (id === micId) void (speechTest.active ? speechTest : speech).onAudioEnd(error)
    },
    'model.result': (r, from) => judgeHost.owns(from.id) && judgeHost.onResult(r.id, r),
    'model.status': (r, from) => judgeHost.owns(from.id) && judgeHost.onStatus(r.status, r.detail),
    'sim.set': ({ key, value }) => sim?.set(key, value),
    'sim.run': (name) => {
      if (!sim) return
      if (name.startsWith('skip:')) {
        // Fast forward: the same ticks, only quicker.
        for (let i = 0; i < Math.min(3600, Number(name.slice(5)) || 0); i++) {
          timeShift += 1000
          readWindows()
          tickSecond()
        }
      } else if (name.startsWith('lips:')) {
        speech.startListening(1800)
        sim.set('mouth', name.slice(5))
      } else if (name.startsWith('voice:')) speech.understood([name.slice(6)])
      else sim.run(name, core.now())
    }
  }

  function setSetting(path: string, value: unknown): void {
    const keys = path.split('.')
    if (['version', 'bridge.token'].includes(path) || keys.some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype')) return
    // During a session the guard can only get stricter, so its rules cannot be loosened on the side.
    if (guard.engine.running && (path.startsWith('guard.') || path === 'features.guard')) return core.hint('Guard settings are locked during a session')
    const draft = structuredClone(settings) as Settings
    let node = draft as unknown as Record<string, unknown>
    for (const k of keys.slice(0, -1)) {
      const next = Object.hasOwn(node, k) ? node[k] : undefined
      if (typeof next !== 'object' || next === null) return
      node = next as Record<string, unknown>
    }
    const last = keys.at(-1)!
    if (!Object.hasOwn(node, last)) return
    node[last] = value
    const clean = migrateSettings(draft)
    // Migration replaces broken values by defaults. A rejected value must not reset the old one.
    let got: unknown = clean
    for (const k of keys) got = (got as Record<string, unknown>)[k]
    if (JSON.stringify(got) !== JSON.stringify(value)) return
    // The modules hold references to these objects, so they are updated in place.
    for (const k of Object.keys(clean) as (keyof Settings)[]) Object.assign(settings, { [k]: clean[k] })
    saveSettings()
    if (keys[0] === 'hotkeys') register()
    shield.sync()
    if (path === 'guard.modelId') judgeHost.stop()
    syncAll()
  }

  async function startDownload(id: string): Promise<void> {
    const m = MODELS.find((x) => x.id === id)
    const view = state.models.find((x) => x.id === id)
    if (!m || !view || downloads.has(id)) return
    const ctrl = new AbortController()
    downloads.set(id, ctrl)
    Object.assign(view, { progress: 0, error: null })
    dirty = true
    try {
      await download(modelsDir, m, (done, total) => {
        view.progress = done / total
        dirty = true
      }, ctrl.signal)
    } catch (e) {
      if (!ctrl.signal.aborted) view.error = `Download failed. ${e instanceof Error ? e.message : ''}`.trim()
    }
    view.progress = null
    downloads.delete(id)
    await refreshModels()
    speech.sync()
  }

  ipcMain.handle('call', (e, name: CallName, arg: unknown) => {
    const role: WindowRole | undefined = windows.roles.get(e.sender.id)
    if (!role || !Object.hasOwn(calls, name) || !allowed(role, name)) throw new Error('not allowed')
    const parsed = calls[name].safeParse(arg)
    if (!parsed.success) throw new Error(`bad request: ${name}`)
    return (handlers[name] as (a: unknown, s: Electron.WebContents) => unknown)(parsed.data, e.sender)
  })

  // System ------------------------------------------------------------------

  for (const [event, on] of [['suspend', true], ['lock-screen', true], ['resume', false], ['unlock-screen', false]] as const)
    powerMonitor.on(event as 'suspend', () => vision.setAsleep(on))
  for (const [event, on] of [['on-battery', true], ['on-ac', false]] as const)
    powerMonitor.on(event as 'on-ac', () => {
      state.onBattery = on
      vision.sync()
      dirty = true
    })

  const tray = new Tray(nativeImage.createFromPath(join(art, 'tray.png')))
  const trayMenu = () => tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Open ${APP_NAME}`, click: () => openControl() },
    { label: state.paused ? 'Resume control' : 'Pause control', accelerator: PAUSE, registerAccelerator: false, click: () => { togglePause(); trayMenu() } },
    { type: 'separator' },
    { label: 'Quit', accelerator: QUIT, registerAccelerator: false, click: quit }
  ]))
  tray.setToolTip(APP_NAME)
  tray.on('click', () => openControl())
  tray.on('right-click', trayMenu)
  trayMenu()

  app.on('second-instance', () => openControl())
  app.on('before-quit', (e) => {
    if (quitting) return
    e.preventDefault()
    quit()
  })
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, quit)
  process.on('uncaughtException', (e) => {
    // A held mouse button is worse than a lost feature.
    console.error(e)
    air.stop()
  })

  syncAll()
  void refreshModels()
  if (!settings.general.setupDone || argv.includes('--open')) openControl()
}
