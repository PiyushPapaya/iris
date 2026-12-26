import { EXIT_PHRASE } from '../../shared/app'
import type { BodySigns } from '../../engine/body'
import { HABIT_PHONE, HABIT_WORK, MAYBE_PHONE, phoneScore, SCROLL_MS, SURE_PHONE, type PhoneSigns } from '../../engine/phone'
import type { GuardMode, Place, Settings } from '../../shared/settings'
import type { Watch } from '../../shared/recording'
import type { Zone } from '../../shared/signals'
import type { Activity, GuardState, GuardStep, MinuteDot, Question, SessionFacts, SessionRecord, SessionView, Strike } from '../../shared/state'
import { subjectOf, type Classified } from './rules'

export type GuardConfig = Pick<Settings['guard'], 'custom' | 'thresholds'>

/** `watched` says whether the eyes are on its display. Undefined: nobody knows. */
export type Beside = Classified & { watched?: boolean }

/** Everything the guard knows this second. `null` always means "cannot tell", and is never held against the user. */
/** `askVideo`: rules and model cannot tell whether the video in front is for studying. */
export interface Facts extends Pick<PhoneSigns, 'phone' | 'headDown'>, Partial<Omit<PhoneSigns, 'phone' | 'headDown'>> {
  body?: BodySigns
  front: Classified | null
  /** For how long the page in front, one that never ends, has been scrolled again and again. */
  feedMs?: number
  askVideo?: boolean
  /** Distracting windows visible next to the front window. */
  beside: Beside[]
  sensitive: 'private' | 'excluded' | null
  /** The screenshot check said no, twice. */
  offGoal: { target: Classified; reason: string } | null
  onGoal: boolean
  eyes: Zone | null
  face: boolean | null
  /** Distracting sites among the tabs used lately. */
  tabs: string[]
  camera: 'ok' | 'blocked' | 'unknown'
  idleMs: number
  screenStillMs: number | null
}

type Source = 'app' | 'screen' | 'private' | 'phone' | 'posture' | 'eyes' | 'idle'
export interface Evidence {
  source: Source
  key: string
  label: string
  text: string
  target: Classified | null
}
const isCamera = (s: Source) => s === 'phone' || s === 'posture' || s === 'eyes' || s === 'idle'

export interface SessionStart { goal: string; minutes: number; mode: GuardMode; places: Place[] }

/** Measures how long something has been true, forgiving short gaps from flickering detections. */
class Hold {
  since: number | null = null
  private seen = 0
  constructor(private readonly gap = 1500) {}
  update(on: boolean, now: number): number {
    if (on) {
      this.since ??= now
      this.seen = now
    } else if (this.since !== null && now - this.seen > this.gap) this.since = null
    return this.since === null ? 0 : now - this.since
  }
  /** From the first to the last time it was true, without the gap that is forgiven. */
  get lasted(): number {
    return this.since === null ? 0 : this.seen - this.since
  }
  reset(): void {
    this.since = null
  }
}

const RANK: Record<GuardMode, number> = { nudge: 0, custom: 1, escalate: 1, adaptive: 2, hardcore: 3 }
export const canSwitch = (from: GuardMode, to: GuardMode) => to !== 'custom' && RANK[to] > RANK[from]
const LAP = 'lap'
export const LOCKS = [10, 30, 60]
export const BREAK_MS = 5 * 60_000
export const MAX_ALLOWANCES = 3
export const EXIT_HOLD_MS = 10_000
const GLANCE_MS = 3000
/** Looking something up in a feed takes less. */
const FEED_MS = 30_000
const QUESTION_MS = 60_000
/** Unsure signs of a phone need this long before Iris asks, and a "no" keeps them quiet for a while. */
const MAYBE_MS = 8000
const NO_PHONE_MS = 15 * 60_000
/** Looking down at a tablet without touching the laptop. Nobody can see what is down there, so Iris asks, sooner when it is strict. */
const DOWN_MS = 60_000
const DOWN_STRICT_MS = 25_000
const SURE_TABLET_MS = 10 * 60_000

interface Running extends Omit<SessionStart, 'minutes'> {
  planned: number
  id: string
  startedAt: number
  remaining: number
  phase: 'running' | 'break' | 'asking'
  breakLeft: number
  breaksTaken: number
  focused: number; drift: number; away: number; unknown: number; onBreak: number
  streak: number; longest: number
  strikes: Strike[]
  distractions: Record<string, number>
  minutes: MinuteDot[]
  falseAlarms: number
  allowances: number
  detours: number; stuck: number
}

export class GuardEngine {
  private s: Running | null = null
  state: GuardState = 'FOCUSED'
  why: Evidence | null = null
  private awayText = ''
  private last = 0
  private cfg: GuardConfig
  /** How long each camera signal has been true, for the live view. */
  private ran: Record<'phone' | 'posture' | 'eyes' | 'face' | 'idle' | 'camera', number> = { phone: 0, posture: 0, eyes: 0, face: 0, idle: 0, camera: 0 }
  /** The single signs of a phone, only for the live view. */
  private signs = { hand: 0, sight: 0, quiet: 0, scroll: 0, feed: 0 }
  private holds = { hand: new Hold(), sight: new Hold(),  phone: new Hold(), posture: new Hold(), eyes: new Hold(), face: new Hold(3000), camera: new Hold(3000), sensitive: new Hold(1000), idle: new Hold(1000), glance: new Hold(), maybe: new Hold(), lap: new Hold(4000), up: new Hold() }
  private episode: { key: string; since: number; struck: string | null } | null = null
  private block: { why: Evidence; since: number; unlockAt: number; goneSince: number | null } | null = null
  private repeats = new Map<string, { at: number; count: number }>()
  private peeks: { t: number; ms: number }[] = []
  private hops: number[] = []
  private frontHwnd: number | null = null
  private notice: { text: string; until: number } | null = null
  private question: (Question & { until: number }) | null = null
  private asked = new Set<string>()
  private toldTabs = new Set<string>()
  /** Answers that last for the session: page or app key to "part of the goal or not". */
  private answers = new Map<string, boolean>()
  private muted = new Map<string, number>()
  /** The user said it is the phone. True until the signs are gone. */
  private admitted = false
  /** Iris asked what is down there and got no answer. */
  private silent = false
  private awaySince: number | null = null
  private minute: { start: number; sums: Record<MinuteDot['s'], number>; reason: string } | null = null
  private exitHeldAt: number | null = null
  private exitHeld = false

  constructor(cfg: GuardConfig) {
    this.cfg = cfg
  }

  configure(cfg: GuardConfig): void {
    this.cfg = cfg
  }

  get running(): boolean {
    return this.s !== null && this.s.phase !== 'asking'
  }
  get checking(): boolean {
    return this.s?.phase === 'running'
  }
  get goal(): string {
    return this.s?.goal ?? ''
  }
  get subject(): string {
    return subjectOf(this.goal)
  }
  get places(): Place[] {
    return this.s?.places ?? []
  }
  answerFor(key: string): boolean | undefined {
    return this.answers.get(key)
  }

  /** The page is part of the goal for this session. */
  allow(key: string): void {
    this.answers.set(key, true)
  }

  start(o: SessionStart, now: number): void {
    const keep = this.cfg
    Object.assign(this, new GuardEngine(keep))
    this.last = now
    this.s = {
      goal: o.goal, mode: o.mode, places: o.places, planned: o.minutes, id: `s${now}`, startedAt: now, remaining: o.minutes * 60_000, phase: 'running', breakLeft: 0, breaksTaken: 0,
      focused: 0, drift: 0, away: 0, unknown: 0, onBreak: 0, streak: 0, longest: 0, strikes: [], distractions: {}, minutes: [], falseAlarms: 0, allowances: 0, detours: 0, stuck: 0
    }
    this.minute = { start: now, sums: { f: 0, d: 0, a: 0, u: 0 }, reason: '' }
  }

  /** The mode in force right now. Adaptive and custom sessions turn hardcore at their strike limit. */
  effectiveMode(): GuardMode {
    const s = this.s
    if (!s) return 'adaptive'
    const strikes = s.strikes.filter((x) => !x.wrong).length
    if (s.mode === 'adaptive') return strikes >= 2 ? 'hardcore' : 'escalate'
    if (s.mode === 'custom') return this.cfg.custom.strikeLimit > 0 && strikes >= this.cfg.custom.strikeLimit ? 'hardcore' : 'custom'
    return s.mode
  }

  get blocked(): Evidence | null {
    return this.block?.why ?? null
  }

  setMode(mode: GuardMode): boolean {
    if (!this.s || !canSwitch(this.s.mode, mode)) return false
    this.s.mode = mode
    return true
  }

  tick(now: number, facts: Facts): void {
    const s = this.s
    if (!s || s.phase === 'asking') return
    const gap = now - this.last
    this.last = now
    if (gap <= 0) return
    if (gap > 10_000) {
      // The laptop slept. That time is neither focus nor slacking.
      this.count('a', gap, 'Laptop asleep', now)
      s.away += gap
      this.resetHolds()
      return
    }
    if (this.notice && now >= this.notice.until) this.notice = null
    if (this.question && now >= this.question.until) {
      // Who does not hear it is busy with something else. A pen would have been put down for it.
      if (this.question.key === LAP) {
        this.silent = !this.why
        this.asked.delete(`phone${LAP}`)
      }
      this.question = null
    }

    if (s.phase === 'break') {
      this.state = 'BREAK'
      this.why = null
      s.breakLeft -= gap
      s.onBreak += gap
      this.count('a', gap, 'Break', now)
      if (s.breakLeft <= 0) this.endBreak()
      return
    }

    this.trackHops(now, facts)
    this.noteTabs([...facts.tabs, ...facts.beside.filter((b) => b.watched === false).map((b) => b.label)])
    this.askAboutVideo(facts)
    const found = this.judge(now, facts)
    this.state = found.state
    this.why = found.why
    if (found.state === 'AWAY') this.goAway(now, gap, found.text ?? 'Away')
    else {
      this.comeBack(now)
      if (found.why) this.drift(now, gap, found.why)
      else {
        this.episode = null
        if (found.state === 'FOCUSED') {
          s.focused += gap
          s.streak += gap
          s.longest = Math.max(s.longest, s.streak)
          this.count('f', gap, '', now)
        } else {
          s.unknown += gap
          this.count('u', gap, 'Not sure', now)
        }
      }
      s.remaining -= gap
    }
    if (this.block) this.watchBlock(now, facts)
    if (s.remaining <= 0) this.finish()
  }

  private judge(now: number, f: Facts): { state: GuardState; why: Evidence | null; text?: string } {
    const t = this.cfg.thresholds
    const h = this.holds
    const paper = this.s!.places.includes('paper')
    const tablet = this.s!.places.includes('tablet')
    const habit = f.habit ?? null
    // Eating, drinking and reading a book bend the head as well.
    // A tablet that is not part of this session is no work.
    const held = f.held === 'tablet' && !tablet ? null : (f.held ?? null)
    const lap = habit !== null && habit >= HABIT_PHONE
    const busy = held !== null && !lap
    if (f.eyes === 'tablet' && !tablet) f = { ...f, eyes: 'none' }
    const score = f.camera !== 'ok' ? 0 : phoneScore({ phone: f.phone, phoneLike: f.phoneLike ?? false, inHand: f.inHand ?? null, headDown: f.headDown, thumb: f.thumb ?? false, scroll: f.scroll ?? 0, sight: f.sight ?? false, habit, held, ...(f.body ? { body: f.body } : {}) }, { eyes: f.eyes, idleMs: f.idleMs, screenStillMs: f.screenStillMs, paper })
    if (score < MAYBE_PHONE && f.eyes !== 'tablet' && f.headDown !== true) this.admitted = false
    const ms = {
      camera: h.camera.update(f.camera === 'blocked', now),
      face: h.face.update(f.camera === 'ok' && f.face === false && f.headDown !== true && f.eyes !== 'tablet' && f.eyes !== 'paper', now),
      // Typing while the camera claims otherwise is a conflict, and conflicts count as "cannot tell".
      phone: (h.phone.update(score >= SURE_PHONE || this.admitted, now), h.phone.lasted),
      // Writing on paper bends the head as well. A tablet of this session is known by its calibration.
      posture: h.posture.update(f.camera === 'ok' && f.headDown === true && f.idleMs > 3000 && !paper && !busy && !(habit !== null && habit <= HABIT_WORK) && (f.eyes !== 'tablet' || lap), now),
      eyes: h.eyes.update(f.camera === 'ok' && f.eyes === 'none' && f.idleMs > 5000, now),
      idle: h.idle.update(f.camera === 'ok' && (f.eyes === 'none' || f.eyes === 'phone') && f.idleMs > 1000 && (f.screenStillMs ?? 0) > 1000, now),
      sensitive: h.sensitive.update(f.sensitive !== null, now)
    }

    this.ran = ms
    this.signs = { hand: h.hand.update(f.camera === 'ok' && f.phone === true && f.inHand === true, now), sight: h.sight.update(f.camera === 'ok' && (f.sight === true || f.eyes === 'phone'), now), quiet: f.idleMs, scroll: f.scroll ?? 0, feed: f.feedMs ?? 0 }
    const strict = this.effectiveMode() === 'hardcore' || this.s!.mode === 'adaptive'
    const below = tablet && !paper && !busy && f.camera === 'ok' && f.idleMs > 3000 && (f.eyes === 'tablet' || f.headDown === true) && !(habit !== null && habit <= HABIT_WORK)
    if (h.up.update(!below, now) >= 2000 || f.idleMs < 1000) this.silent = false
    if (h.lap.update(below, now) >= (strict ? DOWN_STRICT_MS : DOWN_MS) && below && !this.silent && !this.why && (this.muted.get(LAP) ?? 0) <= now) this.ask({ kind: 'phone', key: LAP, text: 'Tablet or phone?', options: ['Tablet', 'Phone'], lasts: 15_000 })
    if (h.maybe.update(score >= MAYBE_PHONE && score < SURE_PHONE, now) >= MAYBE_MS && (this.muted.get('phone') ?? 0) <= now) this.ask({ kind: 'phone', key: 'phone', text: 'Are you on your phone?', options: ['Yes', 'No'], lasts: 20_000 })

    if (ms.camera >= t.cameraRestore * 1000) return { state: 'AWAY', why: null, text: 'Camera covered' }
    if (ms.face >= t.away * 1000 && f.idleMs > 5000) return { state: 'AWAY', why: null, text: 'Away' }

    // A glance at the other display is no drifting. Something that plays there unwatched is only mentioned.
    const watched = f.beside.find((b) => b.watched)
    const looked = h.glance.update(watched !== undefined, now) >= GLANCE_MS
    const app = f.front?.cls === 'distracting' ? f.front : (f.beside.find((b) => b.watched === undefined) ?? (looked ? watched : undefined))
    const candidates: (Evidence | null)[] = [
      app ? { source: 'app', key: app.key, label: app.label, text: app.label, target: app } : null,
      f.front && (f.feedMs ?? 0) >= FEED_MS ? { source: 'app', key: f.front.key, label: f.front.label, text: `Scrolling ${f.front.label}`, target: f.front } : null,
      f.offGoal ? { source: 'screen', key: f.offGoal.target.key, label: f.offGoal.target.label, text: `Off goal: ${f.offGoal.target.label}`, target: f.offGoal.target } : null,
      f.sensitive === 'private' && ms.sensitive >= t.privateWindow * 1000 ? { source: 'private', key: 'private', label: 'Private window', text: 'Private window', target: f.front } : null,
      f.sensitive === 'excluded' && ms.sensitive >= t.excludedApp * 1000 ? { source: 'private', key: 'excluded', label: f.front?.label ?? 'Private app', text: `${f.front?.label ?? 'Private app'} open`, target: f.front } : null,
      ms.phone >= t.phone * 1000 ? { source: 'phone', key: 'phone', label: 'Phone', text: (f.scroll ?? 0) >= SCROLL_MS ? 'Scrolling on your phone' : f.phone ? 'Phone in hand' : f.eyes === 'phone' ? 'Eyes on your phone' : 'On your phone', target: null } : null,
      this.silent ? { source: 'phone', key: 'phone', label: 'Phone', text: 'Looking down, no answer', target: null } : null,
      ms.posture >= t.headDown * 1000 ? { source: 'posture', key: 'posture', label: 'Head down', text: `Head down for ${Math.round(ms.posture / 1000)} s, phone?`, target: null } : null,
      ms.idle >= t.fakeStudy * 1000 ? { source: 'idle', key: 'idle', label: 'No activity', text: 'Nothing has moved for a while', target: null } : null,
      ms.eyes >= t.offZone * 1000 ? { source: 'eyes', key: 'eyes', label: 'Looking away', text: 'Eyes off your work', target: null } : null
    ]
    const why = candidates.find((c) => c && (this.muted.get(c.key) ?? 0) <= now) ?? null
    if (why) return { state: this.block ? 'SLACKING' : 'DRIFTING', why }
    if (this.block) return { state: 'SLACKING', why: this.block.why }

    const place = f.eyes === 'tablet' || f.eyes === 'paper' ? f.eyes : null
    if (place && this.s!.places.includes(place)) return { state: 'FOCUSED', why: null }
    const work = f.front?.cls === 'work' || f.onGoal
    // Without a gaze calibration the screen alone has to do.
    if (work && f.sensitive === null && (f.eyes === 'laptop' || f.eyes === null) && f.face !== false) return { state: 'FOCUSED', why: null }
    return { state: 'UNKNOWN', why: null }
  }

  private steps(why: Evidence): { nudge: boolean; dimAt: number | null; blockAt: number | null; strikeAt: number } {
    const t = this.cfg.thresholds
    switch (this.effectiveMode()) {
      case 'nudge': return { nudge: true, dimAt: null, blockAt: null, strikeAt: t.blockAfter }
      case 'hardcore': {
        const at = isCamera(why.source) ? t.cameraNudge : 0
        return { nudge: true, dimAt: null, blockAt: at, strikeAt: at }
      }
      case 'custom': {
        const c = this.cfg.custom
        return { nudge: c.nudge, dimAt: c.dimAfter, blockAt: c.blockAfter, strikeAt: c.blockAfter ?? t.blockAfter }
      }
      default: return { nudge: true, dimAt: t.dimAfter, blockAt: t.blockAfter, strikeAt: t.blockAfter }
    }
  }

  private drift(now: number, gap: number, why: Evidence): void {
    const s = this.s!
    s.drift += gap
    s.streak = 0
    s.distractions[why.label] = (s.distractions[why.label] ?? 0) + gap
    this.count('d', gap, why.text, now)
    if (this.block) return
    if (this.episode?.key !== why.key) {
      this.episode = { key: why.key, since: now, struck: null }
      s.detours++
    }
    const ep = this.episode
    const steps = this.steps(why)
    const ran = now - ep.since

    const seen = this.repeats.get(why.key)
    if (steps.blockAt !== null && seen && now - seen.at < this.cfg.thresholds.repeatWindow * 1000) {
      this.strike(now, why)
      this.cover(now, why, LOCKS[Math.min(seen.count, LOCKS.length) - 1]!)
      return
    }
    if (!isCamera(why.source)) {
      const win = this.cfg.thresholds.peekWindow * 1000
      this.peeks = [...this.peeks.filter((p) => now - p.t < win), { t: now, ms: gap }]
      const total = this.peeks.reduce((n, p) => n + p.ms, 0)
      if (!ep.struck && total >= this.cfg.thresholds.peekTotal * 1000) {
        this.strike(now, { ...why, text: `${why.label}, ${Math.round(total / 1000)} s in short visits` })
        if (steps.blockAt !== null) this.cover(now, why, 0)
        return
      }
    }
    if (!ep.struck && ran >= steps.strikeAt * 1000) this.strike(now, why)
    if (steps.blockAt !== null && ran >= steps.blockAt * 1000) this.cover(now, why, 0)
  }

  private strike(now: number, why: Evidence): void {
    const id = `k${now}`
    this.s!.strikes.push({ id, at: now, label: why.label, reason: why.text, wrong: false })
    this.episode ??= { key: why.key, since: now, struck: null }
    this.episode.struck = id
    this.peeks = []
  }

  private cover(now: number, why: Evidence, lockSec: number): void {
    this.block = { why, since: now, unlockAt: now + lockSec * 1000, goneSince: null }
    this.state = 'SLACKING'
  }

  /** A covered window that is gone needs no cover. Camera reasons stay until the button is pressed. */
  private watchBlock(now: number, f: Facts): void {
    const b = this.block!
    if (isCamera(b.why.source)) return
    const still = b.why.source === 'private' ? f.sensitive === b.why.key : f.front?.key === b.why.key || f.beside.some((x) => x.key === b.why.key)
    if (still) b.goneSince = null
    else {
      b.goneSince ??= now
      if (now - b.goneSince >= 1000) this.release(now)
    }
  }

  private release(now: number): void {
    const key = this.block!.why.key
    const seen = this.repeats.get(key)
    const fresh = seen && now - seen.at < this.cfg.thresholds.repeatWindow * 1000
    this.repeats.set(key, { at: now, count: fresh ? seen.count + 1 : 1 })
    this.block = null
    this.episode = null
    this.why = null
    this.state = 'UNKNOWN'
    this.resetHolds()
    // Minimizing a window takes a moment to show up in the window list.
    this.muted.set(key, Math.max(this.muted.get(key) ?? 0, now + 1500))
  }

  /** "Back to work". Returns the window to minimize, or false while the button is still locked. */
  backToWork(now: number, gone: string[] = []): Evidence | false {
    const why = this.block?.why ?? this.why
    if (!why) return false
    if (this.block) {
      if (now < this.block.unlockAt) return false
      this.release(now)
    } else this.muted.set(why.key, now + 1500)
    for (const k of gone) this.muted.set(k, Math.max(this.muted.get(k) ?? 0, now + 1500))
    return why
  }

  /** "That was wrong". Removes the strike; app reasons also use one of three corrections to allow the app. */
  wrong(now: number): { why: Evidence; allowed: boolean } | null {
    const s = this.s
    const why = this.block?.why ?? this.why
    if (!s || !why) return null
    s.falseAlarms++
    s.detours = Math.max(0, s.detours - 1)
    const strike = s.strikes.find((x) => x.id === this.episode?.struck)
    if (strike) strike.wrong = true
    if (!isCamera(why.source) && s.allowances >= MAX_ALLOWANCES) {
      this.notice = { text: 'Strike removed. No corrections left', until: now + 5000 }
      return { why, allowed: false }
    }
    if (this.block) {
      this.block = null
      this.repeats.delete(why.key)
    }
    if (isCamera(why.source)) this.muted.set(why.key, now + 120_000)
    else {
      s.allowances++
      this.muted.set(why.key, Infinity)
      this.answers.set(why.key, true)
    }
    this.episode = null
    this.why = null
    this.state = 'UNKNOWN'
    this.resetHolds()
    return { why, allowed: true }
  }

  private trackHops(now: number, f: Facts): void {
    const hwnd = f.front?.hwnd ?? null
    if (hwnd === null || hwnd === this.frontHwnd) return
    this.frontHwnd = hwnd
    this.hops = [...this.hops.filter((t) => now - t < 60_000), now]
    if (this.hops.length > this.cfg.thresholds.hops) {
      this.notice = { text: `${this.hops.length} window switches in a minute`, until: now + 6000 }
      this.hops = []
    }
  }

  /** Says once per site that it is still open. An open tab alone is never held against the user. */
  private noteTabs(sites: string[]): void {
    if (this.question) return
    const fresh = [...new Set(sites)].filter((x) => !this.toldTabs.has(x))
    if (fresh.length === 0) return
    for (const x of fresh) this.toldTabs.add(x)
    this.ask({ kind: 'tabs', key: fresh.join(), text: `Still open: ${fresh.slice(0, 3).join(', ')}`, options: ['Put it away', 'Leave it'], lasts: 15_000 })
  }

  private askAboutVideo(f: Facts): void {
    const w = f.front
    if (!w || !f.askVideo) return
    this.ask({ kind: 'video', key: videoKey(w.title), text: 'Is this video for studying?', options: ['Yes', 'No'] })
  }

  /** Asks once per key and session. */
  ask(q: Question): void {
    if (this.question || this.asked.has(q.kind + q.key)) return
    this.asked.add(q.kind + q.key)
    this.question = { ...q, until: this.last + (q.lasts ?? QUESTION_MS) }
  }

  /** Returns what the answer means for the page or app it was about. */
  answer(choice: string, now: number): { question: Question; onGoal: boolean | null } | null {
    const q = this.question
    if (!q || !q.options.includes(choice)) return null
    this.question = null
    if (q.kind === 'away') {
      const m = this.s?.minutes.filter((d) => d.s === 'a').at(-1)
      if (m) m.reason = choice
      return { question: q, onGoal: null }
    }
    if (q.kind === 'phone') {
      this.asked.delete('phonephone')
      this.asked.delete(`phone${LAP}`)
      this.silent = false
      this.admitted = choice === 'Yes' || choice === 'Phone'
      this.muted.set(LAP, now + SURE_TABLET_MS)
      // "Tablet" says what lies there, not that no phone will follow. A phone that is seen still counts.
      if (choice === 'Tablet') this.muted.set('posture', now + SURE_TABLET_MS)
      else if (!this.admitted) for (const k of ['phone', 'posture']) this.muted.set(k, now + NO_PHONE_MS)
      return { question: q, onGoal: null }
    }
    if (q.kind === 'checkin' && choice === 'Stuck') this.s!.stuck++
    if (q.kind === 'tabs' || q.kind === 'checkin') return { question: q, onGoal: null }
    const yes = choice === 'Yes'
    if (q.kind === 'goal' && yes) {
      if (this.s!.allowances >= MAX_ALLOWANCES) {
        this.notice = { text: 'No corrections left this session', until: now + 5000 }
        return { question: q, onGoal: null }
      }
      this.s!.allowances++
    }
    this.answers.set(q.key, yes)
    return { question: q, onGoal: yes }
  }

  private goAway(now: number, gap: number, text: string): void {
    const s = this.s!
    this.awaySince ??= now
    this.awayText = text
    this.episode = null
    s.away += gap
    s.streak = 0
    this.count('a', gap, text, now)
  }

  private comeBack(now: number): void {
    if (this.awaySince === null) return
    if (now - this.awaySince >= this.cfg.thresholds.awayQuestion * 1000 && this.awayText === 'Away') {
      this.asked.delete('awayaway')
      this.ask({ kind: 'away', key: 'away', text: 'Welcome back. What happened?', options: ['Break', 'Interrupted', 'Drifted off'] })
    }
    this.awaySince = null
  }

  private resetHolds(): void {
    for (const h of Object.values(this.holds)) h.reset()
  }

  get breaksLeft(): number {
    return this.s ? Math.floor(this.s.planned / 50) - this.s.breaksTaken : 0
  }

  takeBreak(): boolean {
    const s = this.s
    if (!s || s.phase !== 'running' || this.breaksLeft < 1 || this.block) return false
    s.phase = 'break'
    s.breakLeft = BREAK_MS
    s.breaksTaken++
    s.streak = 0
    this.state = 'BREAK'
    this.why = null
    this.episode = null
    return true
  }

  endBreak(): void {
    if (this.s?.phase !== 'break') return
    this.s.phase = 'running'
    this.state = 'UNKNOWN'
    this.resetHolds()
  }

  holdExit(down: boolean, now: number): void {
    if (down) this.exitHeldAt ??= now
    else {
      this.exitHeld ||= this.exitHeldAt !== null && now - this.exitHeldAt >= EXIT_HOLD_MS
      this.exitHeldAt = null
    }
  }

  /** Ending early. In hardcore it takes a ten second hold and the phrase. */
  endEarly(phrase: string): boolean {
    if (!this.s) return false
    if (this.effectiveMode() === 'hardcore' && !(this.exitHeld && phrase.trim() === EXIT_PHRASE)) return false
    this.finish()
    return true
  }

  private finish(): void {
    const s = this.s!
    this.flushMinute()
    s.phase = 'asking'
    this.block = null
    this.why = null
    this.episode = null
    this.question = null
    this.notice = null
    this.state = 'UNKNOWN'
  }

  /** Closes the session and returns what gets stored: numbers, app names and the goal, never titles. */
  close(finished: SessionRecord['finished'], now: number): SessionRecord | null {
    const s = this.s
    if (!s) return null
    if (s.phase !== 'asking') this.finish()
    const sec = (ms: number) => Math.round(ms / 1000)
    this.s = null
    return {
      id: s.id, goal: s.goal, startedAt: s.startedAt, endedAt: now, plannedMin: s.planned, mode: s.mode, places: s.places,
      focused: sec(s.focused), drift: sec(s.drift), away: sec(s.away), unknown: sec(s.unknown), onBreak: sec(s.onBreak), longest: sec(s.longest),
      strikes: s.strikes, distractions: Object.fromEntries(Object.entries(s.distractions).map(([k, v]) => [k, sec(v)])),
      minutes: s.minutes, falseAlarms: s.falseAlarms, detours: s.detours, stuck: s.stuck, finished, early: s.remaining > 0
    }
  }

  private count(kind: MinuteDot['s'], ms: number, reason: string, now: number): void {
    const m = this.minute!
    m.sums[kind] += ms
    if (kind === 'd' || (kind === 'a' && !m.reason)) m.reason = reason
    if (now - m.start >= 60_000) {
      this.flushMinute()
      this.minute = { start: now, sums: { f: 0, d: 0, a: 0, u: 0 }, reason: '' }
    }
  }

  private flushMinute(): void {
    const m = this.minute
    if (!m) return
    const { f, d, a, u } = m.sums
    if (f + d + a + u < 1000) return
    // A quarter of a minute off task colours the dot; otherwise the largest share wins.
    const s: MinuteDot['s'] = d >= 15_000 ? 'd' : a >= f && a >= u ? 'a' : f >= u ? 'f' : 'u'
    const reason = s === 'd' || s === 'a' ? m.reason : s === 'u' ? 'Not sure' : 'Focused'
    // A sleep or a long gap stands for more than one minute.
    const n = Math.max(1, Math.min(480, Math.round((f + d + a + u) / 60_000)))
    for (let i = 0; i < n; i++) this.s!.minutes.push({ s, reason })
    this.minute = null
  }

  /** The only things a check-in may talk about. */
  sessionFacts(now: number): SessionFacts {
    const s = this.s!
    const min = (ms: number) => Math.floor(ms / 60_000)
    const top = Object.entries(s.distractions).sort((a, b) => b[1] - a[1])[0]
    return { goal: s.goal, minutes: min(now - s.startedAt), focused: min(s.focused), longest: min(s.longest), detours: s.detours, pulled: top && top[1] >= 30_000 ? top[0] : null }
  }

  /** Seconds each signal has lasted, and when it starts to count. */
  evidence(): Watch['guard']['evidence'] {
    const t = this.cfg.thresholds
    const e = (text: string, ms: number, limit: number) => ({ text, seconds: Math.round(ms / 1000), limit })
    const sign = (text: string, ms: number) => ({ text, seconds: Math.round(ms / 1000), limit: null })
    return [sign('Phone in your hand', this.signs.hand), sign('Eyes on the phone', this.signs.sight), e('Thumb scrolls', this.signs.scroll, SCROLL_MS / 1000), sign('Keyboard and mouse untouched', this.signs.quiet), e('All together: on your phone', this.ran.phone, t.phone), e('Scrolling a feed here', this.signs.feed, FEED_MS / 1000), e('Head down', this.ran.posture, t.headDown), e('Eyes off your work', this.ran.eyes, t.offZone), e('Nobody in view', this.ran.face, t.away), e('Nothing has moved', this.ran.idle, t.fakeStudy), e('Camera covered', this.ran.camera, t.cameraRestore)]
  }

  view(now: number, activity: Activity = NO_ACTIVITY): SessionView | null {
    const s = this.s
    if (!s) return null
    const why = this.block?.why ?? this.why
    let step: GuardStep = 'none'
    if (this.block) step = 'block'
    else if (why && this.episode) {
      const st = this.steps(why)
      const ran = now - this.episode.since
      step = st.dimAt !== null && ran >= st.dimAt * 1000 ? 'dim' : st.nudge ? 'nudge' : 'none'
    }
    const cam = this.holds.camera.since
    const restore = this.cfg.thresholds.cameraRestore * 1000
    const camText = cam !== null && now - cam < restore ? `Camera covered. Uncover it in ${Math.ceil((restore - (now - cam)) / 1000)} s` : null
    return {
      goal: s.goal, mode: s.mode, effectiveMode: this.effectiveMode(), places: s.places, phase: s.phase,
      state: this.state, step,
      reason: why ? { text: why.text, since: this.block?.since ?? this.episode?.since ?? now, camera: isCamera(why.source), phone: why.source === 'phone' } : null, back: null,
      block: this.block ? { hwnd: this.block.why.target?.hwnd ?? null, unlockAt: this.block.unlockAt } : null,
      notice: this.notice?.text ?? camText ?? (this.state === 'AWAY' ? `${this.awayText}. Timer paused` : null),
      // While something drifts, the reason and the way back come first.
      question: step === 'none' ? this.question : null,
      remaining: Math.max(0, s.remaining), total: s.planned * 60_000, breakLeft: s.phase === 'break' ? s.breakLeft : 0,
      breaksLeft: this.breaksLeft, strikes: s.strikes.filter((x) => !x.wrong).length, allowancesLeft: MAX_ALLOWANCES - s.allowances,
      focused: s.focused, minutes: s.minutes, activity
    }
  }
}

const NO_ACTIVITY: Activity = { text: 'Getting an idea', fits: 'unknown', sure: 0, reason: '' }
export const videoKey = (title: string) => `video:${title}`
