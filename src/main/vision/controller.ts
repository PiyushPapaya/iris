import { webContents, type BrowserWindow } from 'electron'
import type { CameraStatus, VisionFrame, VisionRates } from '../../shared/signals'
import type { Core } from '../core'
import { BodySense } from '../../engine/body'
import { PhoneSense } from '../../engine/phone'

export interface Needs { face: number; hands: number; phone: number; body?: number; look?: number; record?: VisionRates['extra'] }
/** Setting up the larger networks stops the page for up to a few seconds. */
const SILENT_MS = 12_000
const START_MS = 15_000
const OFF_MS = 1500

/** Ends the window with its process. Otherwise the next window may get the old process while it is still shutting down. */
function end(win: BrowserWindow): void {
  if (win.isDestroyed()) return
  const pid = win.webContents.getOSProcessId()
  const shared = webContents.getAllWebContents().some((w) => w !== win.webContents && w.getOSProcessId() === pid)
  if (!shared && !win.webContents.isCrashed()) win.webContents.forcefullyCrashRenderer()
  win.destroy()
}

/** Owns the hidden camera window: decides which models run and how fast, and restarts it when it dies. */
export class VisionController {
  private win: BrowserWindow | null = null
  private sent = ''
  private lastFrame = 0
  private restartAt = 0
  private asleep = false
  private delay = 1500
  private silent = 0
  private usedCamera = false
  /** The live view is this same window, shown. So pictures never have to leave it. */
  viewing = false

  constructor(
    private readonly core: Core,
    private readonly create: () => BrowserWindow,
    private readonly needs: () => Needs,
    private readonly micWanted: () => boolean,
    private readonly onView: (open: boolean) => void
  ) {}

  setAsleep(on: boolean): void {
    this.asleep = on
    this.sync()
  }

  rates(): VisionRates {
    const { settings, state } = this.core
    const n = this.needs()
    const k = state.onBattery && n.record === undefined ? 0.6 : 1
    const camera = settings.devices.cameraAllowed && !state.cameraReleased && !this.asleep && n.face + n.hands + n.phone > 0
    return {
      camera, face: n.face * k,
      // A slow hand rate is what makes gestures fail, so the battery does not touch it.
      hands: n.hands, phone: n.phone * k, body: (n.body ?? 0) * k, look: (n.look ?? 0) * k, deviceId: settings.devices.cameraId, crisp: settings.devices.shortExposure, record: n.record !== undefined, extra: n.record ?? ''
    }
  }

  sync(): void {
    if (this.core.state.sim) {
      if ((this.viewing || this.micWanted()) && !this.win) this.open()
      return
    }
    const r = this.rates()
    if ((r.camera || this.micWanted() || this.viewing) && !this.win && this.core.now() >= this.restartAt) this.open()
    if (!r.camera && !this.win) return this.status('off')
    this.usedCamera ||= r.camera
    const s = JSON.stringify(r)
    if (s !== this.sent && this.win) {
      this.sent = s
      this.lastFrame = this.core.now()
      this.win.webContents.send('vision.rates', r)
    }
    if (r.camera && this.core.state.camera === 'off') this.status('starting')
  }

  /** The page has stopped the camera. The next use gets a fresh window, which also frees the models. */
  released(): void {
    if (this.rates().camera) return
    if (this.win && this.usedCamera && !this.micWanted() && !this.viewing) {
      const win = this.win
      this.win = null
      this.sent = ''
      win.destroy()
    }
    this.usedCamera = false
    this.status('off')
  }

  private open(): void {
    const win = this.create()
    this.win = win
    this.lastFrame = this.core.now()
    win.webContents.on('render-process-gone', () => this.lose(win))
    win.on('close', (e) => {
      // Closing the live view only hides the window, because it may still be needed for the camera.
      if (this.win !== win) return
      e.preventDefault()
      this.view(false)
    })
    if (this.viewing) this.show(win)
  }

  view(on: boolean): void {
    if (on === this.viewing) return void (on && this.win?.focus())
    this.viewing = on
    if (on && this.win) this.show(this.win)
    if (!on && this.win) {
      this.win.setFullScreen(false)
      this.win.hide()
      this.win.setSkipTaskbar(true)
      this.win.webContents.send('view', false)
    }
    this.onView(on)
    this.sync()
  }
  private show(win: BrowserWindow): void {
    if (process.env['IRIS_ASIDE']) win.setBounds({ x: 20_000, y: 0, width: 1536, height: 960 })
    else win.setFullScreen(true)
    win.setSkipTaskbar(false)
    if (process.env['IRIS_ASIDE']) win.showInactive()
    else win.show()
    win.webContents.send('view', true)
  }

  /** The page says hello when it can receive messages. */
  hello(): void {
    if (this.viewing) this.post('view', true)
    this.sent = ''
    this.sync()
  }

  private lose(win: BrowserWindow): void {
    if (this.win !== win) return
    this.win = null
    this.usedCamera = false
    this.sent = ''
    this.restartAt = this.core.now() + this.delay
    this.delay = Math.min(this.delay * 2, 30_000)
    end(win)
    this.status('starting')
    this.clearLive()
  }

  send(channel: 'audio.record', data: unknown): void {
    this.sync()
    this.win?.webContents.send(channel, data)
  }

  post(channel: 'view' | 'state' | 'live' | 'watch' | 'sound' | 'view.frame', data: unknown): void {
    if (this.win && !this.win.isDestroyed() && !this.win.webContents.isDestroyed()) this.win.webContents.send(channel, data)
  }

  onFrame(): void {
    this.lastFrame = this.core.now()
    this.delay = 1500
    this.silent = 0
  }
  status(s: CameraStatus): void {
    if (this.core.state.camera === s) return
    this.core.state.camera = s
    if (s !== 'on') this.clearLive()
    this.core.changed()
  }
  private clearLive(): void {
    Object.assign(this.core.live, { gaze: null, look: null, zone: null, spot: null, face: null, phone: null, phoneLike: false, inHand: null, headDown: null, thumb: false, scroll: 0, habit: null, things: [], around: [], held: null, body: { slouch: null, lean: null, reach: null }, pinch: 0, fps: 0, hand: { present: false, engageProgress: 0 } })
  }

  /** A camera that is on but silent means a stuck driver or a hung page. */
  tick(): void {
    this.sync()
    if (!this.win) return
    if (!this.rates().camera) {
      // A page that does not let go of the camera is ended, so "off" is always true.
      if (this.usedCamera && this.core.now() - this.lastFrame > OFF_MS) {
        this.lose(this.win)
        this.status('off')
      }
      return
    }
    const limit = { on: SILENT_MS, starting: START_MS }[this.core.state.camera as string]
    if (limit && this.core.now() - this.lastFrame > limit) {
      this.lose(this.win)
      if (++this.silent === 2) this.core.hint('The camera does not answer. Restart Iris if this stays')
    }
  }
  stop(): void {
    const w = this.win
    this.win = null
    if (w && !w.isDestroyed()) w.destroy()
  }
}

export const sense = new PhoneSense()
export const sitting = new BodySense()

/** The last face, because the body comes with a picture of its own. */
let seat: { x: number; y: number; size: number } | null = null

/** Copies the plain facts of a frame into the live values. Fields a frame lacks keep their last value. */
export function applyFrame(core: Core, f: VisionFrame): void {
  const l = core.live
  l.fps = f.fps
  l.latency = f.latency
  l.light = f.light
  if (f.face !== undefined) {
    l.face = f.face !== null
    l.signalConfidence.face = f.face?.confidence ?? 0
  }
  if (f.hands !== undefined) l.signalConfidence.hands = Math.max(0, ...f.hands.map((h) => h.score))
  if (f.phone !== undefined) l.signalConfidence.phone = f.phone.confidence
  if (f.things !== undefined) l.things = f.things
  if (f.around !== undefined) l.around = f.around.map((x) => x.name)
  sense.frame(f, core.now(), core.now() - core.lastPhysical < 500)
  if (f.body !== undefined) sitting.add(f.body, f.face ?? seat, core.now(), core.now() - core.lastPhysical < 500)
  if (f.face !== undefined) seat = f.face && f.face.confidence > 0.5 ? { x: f.face.x, y: f.face.y, size: f.face.size } : null
  Object.assign(l, sense.signs(core.now()), { body: sitting.signs(core.now()) })
}
