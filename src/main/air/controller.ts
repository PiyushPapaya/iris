import { fork, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { AirEngine, handShape, handSize, ownHands, type AirEvent, type Button } from '../../engine/hand'
import { shapeOf } from '../../engine/personal'
import type { AirView } from '../../engine/observe'
import { ALLOWED_ACTIONS, GESTURES, type Action, type GestureAction, type GestureId, type HandSign } from '../../shared/settings'
import type { Point, VisionFrame } from '../../shared/signals'
import { warnIfAdmin } from '../actions'
import type { Core } from '../core'
import type { Happened } from '../journal'
import { clampToDisplays } from '../win32/coords'

const STEP_MS = 8
/** Whoever reaches for the mouse or the keyboard this soon did not mean the gesture. */
const UNDONE_MS = 1500

/** Turns hand events into mouse and keyboard input. */
export class AirController {
  private engine: AirEngine
  private target: Point | null = null
  private pausedUntil = 0
  private swallow = false
  private wheelRest = 0
  private timer: ReturnType<typeof setInterval> | null = null
  private dog: ChildProcess | null = null
  clicks = 0
  /** The button this controller really pressed. */
  private pressed: Button | null = null
  wheel: { at: Point; index: number | null } | null = null
  /** Told about every gesture once it is known whether it was undone, for the journal. */
  onHappened: (h: Happened) => void = () => {}
  private done: (Extract<Happened, { k: 'air' }> & { at: number }) | null = null
  private seen: VisionFrame | null = null
  private toldOff = false

  constructor(
    private readonly core: Core,
    private readonly run: (a: Action) => void,
    /** Lets a pinch focus the window the eyes rest on. Returns the point to move to. */
    private readonly gazePinch: () => Point | null,
    /** The live view wants to know what the engine makes of the hand, also while the feature is off. */
    private readonly watched: () => boolean = () => false,
    private readonly onEvents: (e: AirEvent[]) => void = () => {}
  ) {
    this.engine = new AirEngine(core.settings.air)
  }

  /** On when the feature is on, or while the practice screen is open. */
  private get active(): boolean {
    const s = this.core.state
    return !s.paused && !s.suspended && !s.recorder && !s.teach && (this.core.settings.features.air || s.air.practice || this.watched())
  }
  /** Only looking: no mouse, no keys, no change in the pill. */
  private get observing(): boolean {
    return !this.core.settings.features.air && !this.core.state.air.practice
  }
  get view(): AirView {
    return { engaged: this.engine.state.engaged, frozen: this.engine.state.frozen, scrollOff: this.engine.suppressScroll, swipe: this.engine.swipes.best }
  }

  sync(): void {
    const { mapping, unsure, own: _, ...rest } = this.core.settings.air
    const off = (g: GestureId) => unsure.includes(g) && !this.core.state.air.practice
    // A mapping that makes no sense for its gesture does nothing instead of something odd.
    const safe = Object.fromEntries(GESTURES.map((g) => [g, !off(g) && ALLOWED_ACTIONS[g].includes(mapping[g]) ? mapping[g] : 'none'])) as Record<GestureId, GestureAction>
    this.engine.configure({ ...rest, mapping: safe })
    if (this.observing && this.pressed) this.up(this.pressed)
    if (this.active && !this.timer) {
      this.timer = setInterval(() => this.step(), STEP_MS)
      if (!this.core.state.sim) this.startWatchdog()
    } else if (!this.active && this.timer) {
      this.stop()
    }
  }

  stop(): void {
    this.handle(this.engine.reset())
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.target = null
    this.publish()
    this.dog?.disconnect()
    this.dog = null
  }

  private startWatchdog(): void {
    const dog = fork(join(__dirname, 'watchdog.js'), { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore' })
    dog.on('error', () => (this.dog = null))
    dog.on('exit', () => {
      if (this.dog === dog) this.dog = null
    })
    this.dog = dog
  }

  onPhysical(): void {
    this.settle(true)
    this.pausedUntil = this.core.now() + 1000
    this.target = null
    if (this.engine.state.engaged) this.handle(this.engine.suspend())
  }

  onFrame(f: VisionFrame): void {
    if (!this.active || this.core.now() < this.pausedUntil) return
    const s = this.core.state.session
    const zone = this.core.live.zone
    const paper = s?.phase === 'running' && (s.places.includes('paper') || s.places.includes('tablet'))
    this.engine.suppressScroll = paper === true && (zone === 'paper' || zone === 'tablet' || (zone === null && !this.core.state.gaze.calibrated))
    this.seen = f
    this.handle(this.engine.frame(f, this.core.now()))
    this.publish()
  }

  private settle(undone: boolean): void {
    const d = this.done
    if (!d) return
    this.done = null
    const { at, ...h } = d
    this.onHappened({ ...h, undone: undone && this.core.now() - at < UNDONE_MS })
  }
  private note(id: GestureId): void {
    this.settle(false)
    const hand = this.seen && ownHands(this.seen)[0]
    this.done = { k: 'air', id, undone: false, at: this.core.now(), x: hand ? shapeOf(hand, handSize(hand)) : null, pose: hand ? handShape(hand).pose : null }
    // A gesture that is switched off looks like one that was not seen.
    if (this.core.settings.air.unsure.includes(id) && !this.toldOff) {
      this.toldOff = true
      this.core.hint('Seen, but this gesture is off until you teach it: Training, Movements')
    }
  }

  private publish(): void {
    const e = this.engine.state
    const a = this.core.state.air
    this.core.live.pinch = e.pinch
    this.core.live.hand = { present: e.present, engageProgress: e.engageProgress }
    const engaged = e.engaged && !this.observing
    const frozen = e.frozen && !this.observing
    if (a.engaged !== engaged || a.frozen !== frozen) {
      a.engaged = engaged
      a.frozen = frozen
      this.core.changed()
    }
  }

  /** Runs faster than the camera, so the cursor glides between two hand positions. */
  private step(): void {
    const now = this.core.now()
    if (this.done && now - this.done.at >= UNDONE_MS) this.settle(false)
    if (now >= this.pausedUntil) this.handle(this.engine.tick(now))
    this.publish()
    if (!this.target) return
    const c = this.core.actuator.cursor()
    const dx = this.target.x - c.x
    const dy = this.target.y - c.y
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
    this.core.actuator.moveTo({ x: c.x + stepOf(dx), y: c.y + stepOf(dy) })
  }

  private handle(events: AirEvent[]): void {
    if (events.length > 0) this.onEvents(events)
    if (this.observing) {
      // Switched off in the middle of something: let go, start nothing.
      this.wheel = null
      this.target = null
      this.swallow = false
      for (const e of events) if (e.type === 'up' && this.pressed === e.button) this.up(e.button)
      return
    }
    const { actuator } = this.core
    // The practice screen shows gestures without touching the desktop.
    const practice = this.core.state.air.practice
    for (const e of events) {
      if (e.type === 'gesture') {
        this.core.state.air.lastGesture = { id: e.id, at: this.core.now() }
        if (!practice) this.note(e.id)
        this.core.changed()
      }
      if (practice && e.type !== 'move') continue
      switch (e.type) {
        case 'move': {
          const from = this.target ?? actuator.cursor()
          const scale = this.core.displays.find((d) => from.x >= d.physical.x && from.y >= d.physical.y && from.x < d.physical.x + d.physical.width && from.y < d.physical.y + d.physical.height)?.scale ?? 1
          this.target = clampToDisplays(this.core.displays, { x: from.x + e.dx * scale, y: from.y + e.dy * scale })
          break
        }
        case 'down': this.down(e.button); break
        case 'up': this.up(e.button); break
        case 'scroll': {
          this.wheelRest -= e.dy * 1.2
          const whole = Math.trunc(this.wheelRest / 8) * 8
          if (whole !== 0) actuator.wheel(whole)
          this.wheelRest -= whole
          break
        }
        case 'zoom': actuator.zoom(e.steps); break
        case 'swipe':
          if (e.action === 'pageUp' || e.action === 'pageDown') actuator.wheel(e.action === 'pageUp' ? 720 : -720)
          else actuator.keys({ previousApp: 'alt+shift+escape', nextApp: 'alt+escape', back: 'alt+left', forward: 'alt+right', taskView: 'win+tab', showDesktop: 'win+d' }[e.action as string] ?? 'alt+escape')
          break
        case 'wheelOpen': this.wheel = { at: actuator.cursor(), index: null }; break
        case 'wheelMove': if (this.wheel) this.wheel.index = e.index; break
        case 'wheelRun': {
          this.wheel = null
          const item = e.index === null ? undefined : this.core.settings.air.wheel[e.index]
          if (item) this.run(item.action)
          break
        }
        case 'own': {
          const { own, signs } = this.core.settings.air
          const action = own.find((o) => o.id === e.id)?.action ?? signs[e.id as HandSign]
          if (action) this.run(action)
          break
        }
        case 'engage':
        case 'disengage': this.target = null
      }
    }
  }

  private down(b: Button): void {
    const jump = b === 'left' ? this.gazePinch() : null
    if (jump) {
      this.swallow = true
      this.target = jump
      this.core.actuator.moveTo(jump)
      return
    }
    // The click lands where the ring is, not where the glide has got to.
    if (this.target) this.core.actuator.moveTo(this.target)
    warnIfAdmin(this.core, this.core.front?.hwnd ?? null)
    this.dog?.send([b])
    this.core.actuator.button(b, true)
    this.pressed = b
    this.clicks++
  }

  private up(b: Button): void {
    if (this.swallow) {
      this.swallow = false
      return
    }
    this.core.actuator.button(b, false)
    this.pressed = null
    this.dog?.send([])
  }

  get cursor(): Point | null {
    return this.engine.state.engaged && !this.observing && !this.core.state.air.practice ? this.core.actuator.cursor() : null
  }
  get held(): boolean {
    return this.engine.buttonHeld !== null
  }
}

const stepOf = (d: number) => (Math.abs(d) <= 2 ? d : d * 0.42)
