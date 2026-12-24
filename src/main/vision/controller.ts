import { app, type BrowserWindow } from 'electron'
import type { CameraStatus, VisionFrame, VisionRates } from '../../shared/signals'
import type { Core } from '../core'

export interface Needs { face: number; hands: number; phone: number }
const SILENT_MS = 6000
const START_MS = 10_000

/** Owns the hidden camera window: decides which models run and how fast, and restarts it when it dies. */
export class VisionController {
  private win: BrowserWindow | null = null
  private sent = ''
  private lastFrame = 0
  private restartAt = 0
  private asleep = false
  private delay = 1000
  private silent = 0

  constructor(
    private readonly core: Core,
    private readonly create: () => BrowserWindow,
    private readonly needs: () => Needs,
    private readonly micWanted: () => boolean
  ) {}

  setAsleep(on: boolean): void {
    this.asleep = on
    this.sync()
  }

  rates(): VisionRates {
    const { settings, state } = this.core
    const n = this.needs()
    const k = state.onBattery ? 0.6 : 1
    const camera = settings.devices.cameraAllowed && !state.cameraReleased && !this.asleep && n.face + n.hands + n.phone > 0
    return { camera, face: n.face * k, hands: n.hands * k, phone: n.phone * k, deviceId: settings.devices.cameraId }
  }

  sync(): void {
    if (this.core.state.sim) return
    const r = this.rates()
    if ((r.camera || this.micWanted()) && !this.win && this.core.now() >= this.restartAt) this.open()
    if (!r.camera && !this.win) return this.status('off')
    const s = JSON.stringify(r)
    if (s !== this.sent && this.win) {
      this.sent = s
      this.lastFrame = this.core.now()
      this.win.webContents.send('vision.rates', r)
    }
  }

  private open(): void {
    const win = this.create()
    this.win = win
    this.lastFrame = this.core.now()
    win.webContents.on('render-process-gone', () => this.lose(win))
  }

  /** The page says hello when it can receive messages. */
  hello(): void {
    this.sent = ''
    this.sync()
  }

  private lose(win: BrowserWindow): void {
    if (this.win !== win) return
    this.win = null
    this.sent = ''
    this.restartAt = this.core.now() + this.delay
    this.delay = Math.min(this.delay * 2, 30_000)
    if (!win.isDestroyed()) {
      // A hung page would otherwise hand its hung process on to the next window.
      if (!win.webContents.isCrashed()) win.webContents.forcefullyCrashRenderer()
      win.destroy()
    }
    this.status('starting')
    this.clearLive()
  }

  send(channel: 'audio.record', data: unknown): void {
    this.sync()
    this.win?.webContents.send(channel, data)
  }

  onFrame(): void {
    this.lastFrame = this.core.now()
    this.delay = 1000
    this.silent = 0
  }
  status(s: CameraStatus): void {
    if (this.core.state.camera === s) return
    this.core.state.camera = s
    if (s !== 'on') this.clearLive()
    this.core.changed()
  }
  private clearLive(): void {
    Object.assign(this.core.live, { gaze: null, look: null, zone: null, face: null, phone: null, pinch: 0, fps: 0, hand: { present: false, engageProgress: 0 } })
  }

  /** A camera that is on but silent means a stuck driver or a hung page. */
  tick(): void {
    this.sync()
    if (!this.win || !this.rates().camera) return
    const limit = { on: SILENT_MS, starting: START_MS }[this.core.state.camera as string]
    if (limit && this.core.now() - this.lastFrame > limit) {
      this.lose(this.win)
      // Still no frames after a fresh start: Chromium's own capture process hangs. It comes back with the next request.
      if (++this.silent < 2) return
      const capture = app.getAppMetrics().find((m) => m.name === 'Video Capture')
      if (capture) process.kill(capture.pid)
      this.restartAt = this.core.now() + 3000
    }
  }
  stop(): void {
    const w = this.win
    this.win = null
    if (w && !w.isDestroyed()) w.destroy()
  }
}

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
  if (f.phone !== undefined) {
    l.phone = f.phone.visible
    l.signalConfidence.phone = f.phone.confidence
  }
}
