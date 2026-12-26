import type { Rule } from '../../shared/settings'
import type { Activity, SessionRecord } from '../../shared/state'
import type { Core, JudgeSlot } from '../core'
import { Assessor, CheckTimer, CONFIRM_MS } from '../judge/assess'
import { mayCapture, SHOT_WIDTH } from '../judge/capture'
import { blackShare, hashDistance, SAME_SCREEN } from '../judge/image'
import type { Shot } from '../judge/judge'
import type { Happened } from '../journal'
import type { Store } from '../store'
import type { Tabs } from '../tabs/controller'
import { displayId } from '../gaze/controller'
import { displayAt } from '../win32/coords'
import { isProtected } from '../win32/windows'
import { GuardEngine, videoKey, type Facts, type SessionStart } from './engine'
import type { Habit } from '../../engine/habits'
import { Rhythm } from '../../engine/phone'
import { ANSWERS, checkSentence, COMPANION, companionPrompt, fixedSentence, isMoment, parseTitle, REPLIES, TITLE, titlePrompt } from './companion'
import { describe, type Hints } from './activity'
import { classify, correctionRule, isBlankTab, isExcluded, isFeed, isPrivateWindow, nameOf, type Classified, type TabInfo, type WindowInfo } from './rules'

export type Capture = (width: number) => Promise<{ shots: Shot[]; hash: Uint8Array }>

const STILL_EVERY = 10_000
/** A video has the title of the start page while it loads. */
const SETTLE_MS = 3000
/** Reading a post takes a while before the next notch of the wheel. */
const WHEEL_GAP_MS = 8000
/** Then the fixed sentence has to do. */
const WRITE_MS = 6000
const FRESH_MS = 60_000

/** Feeds the guard engine with facts and carries out what it decides. */
export class GuardController {
  readonly engine: GuardEngine
  private readonly timer = new CheckTimer()
  private readonly assessor = new Assessor()
  private lastHash: Uint8Array | null = null
  private lastPage = ''
  private lastWork: { hwnd: number; label: string } | null = null
  private busy = false
  private tab: (TabInfo & { at: number }) | null = null
  private cameraSeen = false
  private activity: Activity | undefined
  private page = { id: '', since: 0 }
  private checkIn = { last: 0, front: 0, switched: 0, writing: false, text: '', written: 0 }
  /** What the model says about the titles of videos. */
  private titles = new Map<string, 'yes' | 'no' | 'unsure' | 'asking'>()
  private still: { hash: Uint8Array; since: number; checked: number } | null = null
  /** Bumped when a session starts or ends, so late verdicts are dropped. */
  private epoch = 0
  report: SessionRecord | null = null

  /** Told when Iris asks about the phone, and what the answer was. Null means that nothing can be learned from it. */
  phoneAsked: { asked(): void; answered(h: Habit | null): void } = { asked: () => {}, answered: () => {} }
  private askedAt: string | null = null
  /** Told what happened, for the journal. */
  onHappened: (h: Happened) => void = () => {}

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
  /** One notch of the mouse wheel or a piece of a scroll on the touchpad. */
  onWheel(): void {
    const hwnd = this.core.front?.hwnd ?? null
    if (hwnd !== this.wheelOn) this.wheel.stop()
    this.wheelOn = hwnd
    this.wheel.move(this.core.now())
  }
  private readonly wheel = new Rhythm(WHEEL_GAP_MS)
  private wheelOn: number | null = null
  onTab(t: TabInfo | null): void {
    this.tab = t && { ...t, at: this.core.now() }
  }

  /** `extra` are rules of a study mode. They end with the session. */
  start(o: SessionStart, extra: Rule[] = []): void {
    const now = this.core.now()
    this.extra = extra
    this.engine.start(o, now)
    this.onHappened({ k: 'start', mode: o.mode, places: o.places })
    this.epoch++
    this.assessor.reset()
    this.timer.start(now, this.core.state.onBattery)
    this.lastHash = null
    this.still = null
    this.lastWork = null
    this.cameraSeen = false
    this.report = null
    this.activity = undefined
    this.checkIn = { last: now, front: 0, switched: now, writing: false, text: '', written: 0 }
    this.titles.clear()
    const g = this.core.settings.guard
    const preset = { goal: o.goal, minutes: o.minutes, mode: o.mode, places: o.places }
    g.presets = [preset, ...g.presets.filter((p) => p.goal !== o.goal)].slice(0, 4)
    this.saveSettings()
    this.publish()
  }

  publish(): void {
    const v = this.engine.view(this.core.now(), this.activity)
    const asked = v?.question?.kind === 'phone' ? v.question.text : null
    if (asked !== null && asked !== this.askedAt) this.phoneAsked.asked()
    this.askedAt = asked
    this.core.state.session = v && { ...v, back: this.lastWork?.label ?? null }
    this.core.state.report = this.report
    this.core.changed()
  }

  private extra: Rule[] = []
  private get rules(): Rule[] {
    return this.extra.length > 0 ? [...this.core.settings.guard.rules, ...this.extra] : this.core.settings.guard.rules
  }
  private classify(w: WindowInfo): Classified {
    const fresh = this.tab && w.hwnd === this.core.front?.hwnd && this.core.now() - this.tab.at < 5000 ? this.tab : null
    const c = classify(w, this.rules, this.engine.subject, fresh ?? this.tabs.find(w.title))
    const said = this.said(c)
    if (said === false) return { ...c, cls: 'distracting' }
    if (said === true && c.cls === 'distracting') return { ...c, cls: 'neutral' }
    return c
  }

  private said(c: Classified): boolean | undefined {
    return this.engine.answerFor(c.key) ?? this.engine.answerFor(`video:${c.title}`) ?? this.engine.answerFor(`goal:${c.title}`)
  }

  private facts(): { facts: Facts; front: Classified | null } {
    const { core } = this
    const live = core.live
    const now = core.now()
    const w = core.front && !isProtected(core.front.process) ? core.front : null
    let front = w ? this.classify(w) : null
    const page = front ? Assessor.id(front) : ''
    if (page !== this.page.id) this.page = { id: page, since: now }
    if (front?.rule?.pattern.startsWith('=') && now - this.page.since < SETTLE_MS) front = { ...front, cls: 'neutral' }
    const excl = core.settings.guard.exclusions
    const beside = core.windows.filter((x) => x.state === 'visible' && x.visible >= 0.25 && x.hwnd !== w?.hwnd && !isProtected(x.process)).map((x) => { const c = this.classify(x); return { ...c, ...this.watched(x) } }).filter((c) => c.cls === 'distracting')
    if (front && (front.cls === 'work' || this.assessor.onGoal(front))) this.lastWork = { hwnd: front.hwnd, label: front.label }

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
        front, feedMs: front && !corrected && this.said(front) !== true && isFeed(front) && this.wheelOn === front.hwnd ? this.wheel.length(now) : 0,
        beside, askVideo: front ? this.askVideo(front) : false,
        sensitive: w ? (isPrivateWindow(w) ? 'private' : isExcluded(w, excl) ? 'excluded' : null) : null,
        offGoal: corrected ? null : this.assessor.offGoal(front),
        // Reading in a study app counts, also while another window has the keyboard.
        onGoal: corrected || unjudged || this.assessor.onGoal(front) || (front?.cls !== 'distracting' && this.lookedAt()?.cls === 'work'),
        eyes: trust && live.face !== null && core.state.gaze.calibrated ? live.zone : null,
        face: trust ? live.face : null,
        phone: trust ? live.phone : null, phoneLike: trust && live.phoneLike, inHand: live.inHand, thumb: trust && live.thumb, scroll: trust ? (live.scroll ?? 0) : 0, sight: trust && live.room.phone, habit: trust ? live.habit : null, held: trust ? live.held : null,
        headDown: trust ? live.headDown : null, ...(trust ? { body: live.body } : {}),
        tabs: core.settings.guard.readTabs ? this.tabs.distracting(this.rules, this.engine.subject, now) : [],
        camera: blocked ? 'blocked' : trust ? 'ok' : 'unknown',
        idleMs: core.idleMs(),
        screenStillMs: this.still ? now - this.still.since : null
      }
    }
  }

  /** The model reads the title first. Only when it does not say yes, the user is asked. */
  private askVideo(c: Classified): boolean {
    if (c.site !== 'youtube' || c.cls !== 'neutral') return false
    const { judge } = this.slot
    const seen = this.titles.get(c.title)
    if (seen === undefined && this.core.settings.guard.screenChecks && judge.ready()) {
      const epoch = this.epoch
      this.titles.set(c.title, 'asking')
      void judge.say(TITLE, titlePrompt(this.engine.goal, c.title)).catch(() => null).then((r) => {
        if (epoch !== this.epoch) return
        const v = r === null ? 'unsure' : parseTitle(r)
        this.titles.set(c.title, v)
        if (v === 'yes') this.engine.allow(videoKey(c.title))
      })
      return false
    }
    return seen !== 'asking' && seen !== 'yes'
  }

  /** Whether the eyes are on the display of a window. Empty when nobody can say. */
  private watched(w: WindowInfo): { watched?: boolean } {
    const s = this.core.live.spot
    if (!s || !this.core.state.gaze.surfaces.every((x) => x.errorCm !== null)) return {}
    return { watched: displayId(displayAt(this.core.displays, { x: w.rect.x + w.rect.width / 2, y: w.rect.y + w.rect.height / 2 }, 'physical')) === s.id }
  }

  /** The window the eyes rest on, if it is another one than the window in front. */
  private lookedAt(): Classified | null {
    const w = this.core.looked
    if (!w || w.hwnd === this.core.front?.hwnd || isProtected(w.process)) return null
    return isPrivateWindow(w) || isExcluded(w, this.core.settings.guard.exclusions) ? null : this.classify(w)
  }

  /** Names of the window in front and of the one looked at. A private window has none. */
  apps(): { app: string | null; look: string | null } {
    const w = this.core.front
    const open = w && !isProtected(w.process) && !isPrivateWindow(w) && !isExcluded(w, this.core.settings.guard.exclusions)
    // The name of a site is taken from the title of a page, so only known sites are named.
    const name = (c: Classified | null) => c && (c.browser && (!c.rule || c.rule.field === 'process') ? nameOf(c.process) : c.rule?.source === 'correction' ? nameOf(c.process) : c.label)
    return { app: open ? name(this.classify(w)) : null, look: name(this.lookedAt()) }
  }

  private hints(front: Classified | null): Hints {
    const spot = this.core.live.spot
    const place = spot ? (this.core.state.gaze.surfaces.find((x) => x.id === spot.id)?.name.toLowerCase() ?? null) : null
    if (!front) return { place, because: null }
    const said = this.said(front)
    const because = front.rule?.source === 'correction' || said ? 'you said it belongs to your goal' : this.assessor.onGoal(front) ? 'the screen check says it fits' : front.cls === 'work' ? `${front.label} counts as work` : !this.slot.judge.ready() ? 'nothing speaks against it' : null
    return { place, because, looking: this.lookedAt()?.label ?? null }
  }

  /** Every window that has to go: the reason itself, and whatever else distracts next to it. */
  blockedWindows(): WindowInfo[] {
    const why = this.engine.blocked
    if (!why?.target) return []
    const open = this.core.windows.filter((w) => w.state !== 'minimized' && (w.state === 'front' || w.visible > 0.2) && !isProtected(w.process))
    if (why.source === 'app') return open.filter((w) => w.hwnd === why.target!.hwnd || this.classify(w).cls === 'distracting')
    const same = open.filter((w) => w.hwnd === why.target!.hwnd)
    return same.length > 0 ? same : open.filter((w) => this.classify(w).key === why.key).slice(0, 1)
  }

  /** Runs once per second. */
  tick(): void {
    if (!this.engine.running) return
    const now = this.core.now()
    const { facts, front } = this.facts()
    const before = this.engine.view(now)!.phase
    this.engine.tick(now, facts)
    this.activity = describe(this.engine.state, this.engine.why, facts, this.hints(front))
    // Nothing can lie above a game in exclusive full screen, so it is put away instead.
    if (this.core.state.suspended === 'fullscreen' && this.engine.blocked?.target) for (const x of this.blockedWindows()) this.core.actuator.minimize(x.hwnd)
    if (this.engine.checking) {
      this.company(now, front)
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

  /** Asks now and then how it is going, at a moment that does not disturb. */
  private company(now: number, front: Classified | null): void {
    const c = this.checkIn
    if (front && front.hwnd !== c.front) Object.assign(c, { front: front.hwnd, switched: now })
    if (!this.core.settings.company.checkIns || c.writing) return
    const v = this.engine.view(now)!
    const calm = (v.state === 'FOCUSED' || v.state === 'UNKNOWN') && v.step === 'none' && !v.question && !v.notice && !this.core.state.air.engaged && this.core.state.lips.phase === 'idle'
    if (!isMoment({ sinceMs: now - c.last, remainingMs: v.remaining, calm, sinceKeyMs: now - this.core.lastKey, sinceSwitchMs: now - c.switched })) return
    // A sentence that had to wait for a pause may be out of date.
    if (c.text && now - c.written < FRESH_MS) {
      this.engine.ask({ kind: 'checkin', key: String(now), text: c.text, options: ANSWERS, lasts: 30_000 })
      Object.assign(c, { last: now, text: '' })
      return
    }
    c.writing = true
    const epoch = this.epoch
    void this.sentence().then((text) => {
      if (epoch === this.epoch) Object.assign(c, { writing: false, text, written: this.core.now() })
    })
  }
  private async sentence(): Promise<string> {
    const facts = this.engine.sessionFacts(this.core.now())
    const { judge } = this.slot
    if (!judge.ready() || this.busy) return fixedSentence(facts)
    const late = new Promise<null>((r) => setTimeout(() => r(null), WRITE_MS))
    const text = await Promise.race([judge.say(COMPANION, companionPrompt(facts)).catch(() => null), late])
    return (text && checkSentence(text, facts)) || fixedSentence(facts)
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
    const covered = this.blockedWindows()
    const why = this.engine.backToWork(this.core.now(), covered.map((w) => this.classify(w).key))
    if (!why) return
    for (const h of new Set([...(why.target ? [why.target.hwnd] : []), ...covered.map((w) => w.hwnd)])) this.core.actuator.minimize(h)
    if (this.lastWork !== null && this.lastWork.hwnd !== why.target?.hwnd) this.core.actuator.focus(this.lastWork.hwnd)
    this.publish()
  }

  wrong(): void {
    const r = this.engine.wrong(this.core.now())
    if (r) this.onHappened({ k: 'wrong', why: r.why.source })
    if (r?.allowed && r.why.target) {
      this.learn(correctionRule(r.why.target, this.engine.subject, 'work'))
      this.assessor.decide(true, r.why.target)
    }
    this.publish()
  }

  answer(choice: string): void {
    const r = this.engine.answer(choice, this.core.now())
    if (r) this.onHappened({ k: 'asked', about: r.question.kind, answer: choice })
    // An answer about the phone is an example of how the head was held when Iris asked.
    if (r?.question.kind === 'phone') this.phoneAsked.answered(choice === 'Yes' || choice === 'Phone' ? 'lap' : choice === 'Tablet' ? 'tablet' : null)
    const w = this.core.front
    if (r?.question.kind === 'checkin' && !(choice === 'Need a break' && this.engine.takeBreak())) this.core.hint(REPLIES[choice]!)
    if (r?.question.kind === 'tabs' && choice === 'Put it away') this.putAway()
    if (r?.question.kind === 'goal' && r.onGoal !== null && w && r.question.key === `goal:${w.title}`) {
      const c = this.classify(w)
      this.assessor.decide(r.onGoal, c)
      if (r.onGoal) this.learn(correctionRule(c, this.engine.subject, 'work'))
    }
    this.publish()
  }

  /** Minimizes what distracts, or the browser that holds the tab. A tab is never closed. */
  private putAway(): void {
    const open = this.core.windows.filter((w) => w.state !== 'minimized' && !isProtected(w.process))
    const bad = open.filter((w) => this.classify(w).cls === 'distracting')
    const browser = open.find((w) => /^(zen|firefox)\.exe$/.test(w.process) && this.classify(w).cls !== 'work')
    for (const w of bad.length > 0 ? bad : browser ? [browser] : []) this.core.actuator.minimize(w.hwnd)
  }

  private learn(rule: Rule): void {
    const g = this.core.settings.guard
    g.rules = [...g.rules.filter((r) => r.id !== rule.id), rule]
    this.saveSettings()
  }

  finish(answer: SessionRecord['finished']): void {
    const r = this.engine.close(answer, this.core.now())
    this.onHappened({ k: 'end' })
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
