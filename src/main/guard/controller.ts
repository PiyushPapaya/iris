import type { Rule } from '../../shared/settings'
import type { SessionRecord } from '../../shared/state'
import type { Core, JudgeSlot } from '../core'
import { Assessor, CheckTimer, CONFIRM_MS } from '../judge/assess'
import { mayCapture, SHOT_WIDTH } from '../judge/capture'
import { blackShare, hashDistance, SAME_SCREEN } from '../judge/image'
import type { Shot } from '../judge/judge'
import type { Store } from '../store'
import type { Tabs } from '../tabs/controller'
import { isProtected } from '../win32/windows'
import { GuardEngine, type Facts, type SessionStart } from './engine'
import { classify, correctionRule, isBlankTab, isExcluded, isPrivateWindow, type Classified, type TabInfo, type WindowInfo } from './rules'

export type Capture = (width: number) => Promise<{ shots: Shot[]; hash: Uint8Array }>

const STILL_EVERY = 10_000

/** Feeds the guard engine with facts and carries out what it decides. */
export class GuardController {
  readonly engine: GuardEngine
  private readonly timer = new CheckTimer()
  private readonly assessor = new Assessor()
  private lastHash: Uint8Array | null = null
  private lastPage = ''
  private lastWork: number | null = null
  private busy = false
  private tab: (TabInfo & { at: number }) | null = null
  private cameraSeen = false
  private still: { hash: Uint8Array; since: number; checked: number } | null = null
  /** Bumped when a session starts or ends, so late verdicts are dropped. */
  private epoch = 0
  report: SessionRecord | null = null

  constructor(
    private readonly core: Core,
    private readonly store: Store,
    private readonly slot: JudgeSlot,
    private readonly capture: Capture,
    private readonly saveSettings: () => void,
    /** Reads the window list afresh; the privacy gate never decides on an old one. */
    private readonly refresh: () => void,
    private readonly tabs: Tabs
  ) {
    this.engine = new GuardEngine(core.settings.guard)
  }

  sync(): void {
    this.engine.configure(this.core.settings.guard)
  }
  onTab(t: TabInfo | null): void {
    this.tab = t && { ...t, at: this.core.now() }
  }

  start(o: SessionStart): void {
    const now = this.core.now()
    this.engine.start(o, now)
    this.epoch++
    this.assessor.reset()
    this.timer.start(now, this.core.state.onBattery)
    this.lastHash = null
    this.still = null
    this.lastWork = null
    this.cameraSeen = false
    this.report = null
    const g = this.core.settings.guard
    const preset = { goal: o.goal, minutes: o.minutes, mode: o.mode, places: o.places }
    g.presets = [preset, ...g.presets.filter((p) => p.goal !== o.goal)].slice(0, 4)
    this.saveSettings()
    this.publish()
  }

  publish(): void {
    this.core.state.session = this.engine.view(this.core.now())
    this.core.state.report = this.report
    this.core.changed()
  }

  private classify(w: WindowInfo): Classified {
    const fresh = this.tab && w.hwnd === this.core.front?.hwnd && this.core.now() - this.tab.at < 5000 ? this.tab : null
    const c = classify(w, this.core.settings.guard.rules, this.engine.subject, fresh ?? this.tabs.find(w.title))
    const said = this.engine.answerFor(c.key) ?? this.engine.answerFor(`video:${c.title}`) ?? this.engine.answerFor(`goal:${c.title}`)
    if (said === false) return { ...c, cls: 'distracting' }
    if (said === true && c.cls === 'distracting') return { ...c, cls: 'neutral' }
    return c
  }

  private facts(): { facts: Facts; front: Classified | null } {
    const { core } = this
    const live = core.live
    const now = core.now()
    const w = core.front && !isProtected(core.front.process) ? core.front : null
    const front = w ? this.classify(w) : null
    const excl = core.settings.guard.exclusions
    const beside = core.windows.filter((x) => x.state === 'visible' && x.visible >= 0.25 && x.hwnd !== w?.hwnd && !isProtected(x.process)).map((x) => this.classify(x)).filter((c) => c.cls === 'distracting')
    if (front && (front.cls === 'work' || this.assessor.onGoal(front))) this.lastWork = front.hwnd

    if (core.state.camera === 'on') this.cameraSeen = true
    const blocked = core.state.camera === 'covered' || (this.cameraSeen && (core.state.cameraReleased || core.state.camera === 'off'))
    // Too dark to trust the camera: everything it says becomes "cannot tell".
    const trust = core.state.camera === 'on' && live.light > 0.08
    // Without screen checks nobody can say what a neutral page is about, so it gets the benefit of the doubt.
    const unjudged = front?.cls === 'neutral' && !(core.settings.guard.screenChecks && this.slot.judge.ready())
    const corrected = front?.rule?.source === 'correction' && front.cls !== 'distracting'
    return {
      front,
      facts: {
        front, beside,
        sensitive: w ? (isPrivateWindow(w) ? 'private' : isExcluded(w, excl) ? 'excluded' : null) : null,
        offGoal: corrected ? null : this.assessor.offGoal(front),
        onGoal: corrected || unjudged || this.assessor.onGoal(front),
        eyes: trust && live.face !== null && core.state.gaze.calibrated ? live.zone : null,
        face: trust ? live.face : null,
        phone: trust ? live.phone : null,
        headDown: trust && live.face ? live.headDown : null,
        tabs: core.settings.guard.readTabs ? this.tabs.distracting(core.settings.guard.rules, this.engine.subject, now) : [],
        camera: blocked ? 'blocked' : trust ? 'ok' : 'unknown',
        idleMs: core.idleMs(),
        screenStillMs: this.still ? now - this.still.since : null
      }
    }
  }

  /** Runs once per second. */
  tick(): void {
    if (!this.engine.running) return
    const now = this.core.now()
    const { facts, front } = this.facts()
    const before = this.engine.view(now)!.phase
    this.engine.tick(now, facts)
    if (this.engine.checking) {
      this.assessor.onFront(front)
      this.timer.onFront(front, now)
      if (this.canCheck(front) && this.timer.take(now, this.core.state.onBattery)) void this.check(front!)
      else if (facts.idleMs > 15_000 && this.mayLook() && now - (this.still?.checked ?? 0) >= STILL_EVERY) void this.watchStill()
      else if (facts.idleMs < 1000) this.still = null
    }
    const after = this.engine.view(now)!.phase
    if (before !== 'asking' && after === 'asking') this.epoch++
    this.publish()
  }

  /** Every capture goes through here: consent, session running, nothing private on screen. */
  private mayLook(): boolean {
    if (!this.engine.checking || !this.core.settings.guard.screenChecks || this.busy) return false
    this.refresh()
    return mayCapture(this.core.windows, this.core.settings.guard.exclusions)
  }
  private canCheck(front: Classified | null): boolean {
    return front !== null && front.cls !== 'distracting' && !isBlankTab(front) && !this.engine.blocked && this.slot.judge.ready() && !this.core.state.air.engaged && this.mayLook()
  }

  private async watchStill(): Promise<void> {
    this.busy = true
    const epoch = this.epoch
    try {
      const { hash } = await this.capture(320)
      const now = this.core.now()
      this.refresh()
      if (epoch !== this.epoch || !mayCapture(this.core.windows, this.core.settings.guard.exclusions)) return
      const same = this.still !== null && this.still.hash.length === hash.length && hashDistance(this.still.hash, hash) <= SAME_SCREEN
      this.still = { hash, since: same ? this.still!.since : now, checked: now }
    } catch {
      this.still = null
    } finally {
      this.busy = false
    }
  }

  private async check(front: Classified): Promise<void> {
    const { core } = this
    this.busy = true
    const epoch = this.epoch
    core.state.judge.checking = true
    core.changed()
    try {
      const windows = [...core.windows]
      const { shots, hash } = await this.capture(SHOT_WIDTH)
      this.refresh()
      // The capture takes a moment. If something private appeared meanwhile, the picture is dropped unseen.
      if (epoch !== this.epoch || shots.length === 0 || !mayCapture(core.windows, core.settings.guard.exclusions)) return
      const page = Assessor.id(front)
      const confirm = this.assessor.confirming
      const same = this.lastHash?.length === hash.length && hashDistance(this.lastHash, hash) <= SAME_SCREEN && page === this.lastPage
      const last = core.state.judge.log[0]
      if (same && !confirm && last && last.verdict.onGoal !== 'unsure') {
        core.state.judge.log = [{ ...last, at: core.now(), reused: true }, ...core.state.judge.log].slice(0, 30)
        return
      }
      if (shots.every((s) => blackShare(s.data) > 0.97)) return
      const r = await this.slot.judge.judge({ goal: this.engine.goal, windows, shots, confirm })
      if (!r || epoch !== this.epoch) return
      this.lastHash = hash
      this.lastPage = page
      core.state.judge.log = [{ at: core.now(), app: front.label, verdict: r.verdict, reused: false, ms: Math.round(r.ms) }, ...core.state.judge.log].slice(0, 30)
      const now = this.core.front
      if (!now || Assessor.id({ ...front, hwnd: now.hwnd, title: now.title }) !== page) return
      const outcome = this.assessor.add(r.verdict, front)
      if (outcome === 'confirm') this.timer.confirmAt(core.now() + CONFIRM_MS)
      if (outcome === 'ask') this.engine.ask({ kind: 'goal', key: `goal:${front.title}`, text: 'Is this part of your goal?', options: ['Yes', 'No'] })
    } catch (e) {
      console.error('screen check failed', e instanceof Error ? e.message : e)
    } finally {
      this.busy = false
      core.state.judge.checking = false
      core.changed()
    }
  }

  // What the user does ------------------------------------------------------

  backToWork(): void {
    const why = this.engine.backToWork(this.core.now())
    if (!why) return
    if (why.target) this.core.actuator.minimize(why.target.hwnd)
    if (this.lastWork !== null && this.lastWork !== why.target?.hwnd) this.core.actuator.focus(this.lastWork)
    this.publish()
  }

  wrong(): void {
    const r = this.engine.wrong(this.core.now())
    if (r?.allowed && r.why.target) {
      this.learn(correctionRule(r.why.target, this.engine.subject, 'work'))
      this.assessor.decide(true, r.why.target)
    }
    this.publish()
  }

  answer(choice: string): void {
    const r = this.engine.answer(choice, this.core.now())
    const w = this.core.front
    if (r?.question.kind === 'goal' && r.onGoal !== null && w && r.question.key === `goal:${w.title}`) {
      const c = this.classify(w)
      this.assessor.decide(r.onGoal, c)
      if (r.onGoal) this.learn(correctionRule(c, this.engine.subject, 'work'))
    }
    this.publish()
  }

  private learn(rule: Rule): void {
    const g = this.core.settings.guard
    g.rules = [...g.rules.filter((r) => r.id !== rule.id), rule]
    this.saveSettings()
  }

  finish(answer: SessionRecord['finished']): void {
    const r = this.engine.close(answer, this.core.now())
    this.epoch++
    if (r) {
      this.store.addSession(r)
      this.report = r
      this.core.state.today.focused = focusedToday(this.store.sessions(), this.core.now())
    }
    this.publish()
  }
  closeReport(): void {
    this.report = null
    this.publish()
  }
}

export function focusedToday(all: SessionRecord[], now: number): number {
  const day = new Date(now).toDateString()
  return all.filter((s) => new Date(s.startedAt).toDateString() === day).reduce((n, s) => n + s.focused, 0)
}
