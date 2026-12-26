import { faceRow, FaceSigns, ownFace, peak, type FaceRow, type OwnFace } from '../../engine/face'
import { handSize, ownHands } from '../../engine/hand'
import { HabitBook, HABITS, HabitSense, isPhone, setHabits, type Habit, type HabitSample } from '../../engine/habits'
import { FACE_STEPS, HABIT_STEPS, lesson, signName, type LessonId, type Take } from '../../engine/lesson'
import { cut, MotionBook, motionBook, seen, setMotions, type Motion } from '../../engine/motion'
import { HABIT_PHONE } from '../../engine/phone'
import { limits, netPose, ownHand, setOwnHand, type Pose } from '../../engine/nets'
import { OwnHand, shapeOf, TAUGHT, type HandSample, type Taught } from '../../engine/personal'
import { runAir } from '../../replay/air'
import { GESTURE_NAMES } from '../../shared/labels'
import { defaultSettings, FACE_SIGNS, type FaceSign, type GestureId, type LipCommand } from '../../shared/settings'
import type { VisionFrame } from '../../shared/signals'
import type { TeachResult, Trained } from '../../shared/state'
import type { Core } from '../core'
import type { Store } from '../store'

const WAIT_MS = 1200
/** The phone has to get into the lap first. */
const SETTLE_MS = 3000
const PER_TAKE = 60
const ENOUGH = 25
/** `PROMPT-v4.md` asks for 95 % on tries kept aside. */
const TARGET = 0.95
export const OWN_LIMIT = 6
/** The same limits the hand engine acts on. */
/**
 * A relaxed hand in front of the camera is often an open hand. Such an example would take the open hand away, and did:
 * with it, the user's open hand was read right in 12 % of the pictures, without it in 92 %.
 */
const clear = (all: HandSample[]): HandSample[] => all.filter((s) => s.sign !== 'other' || netPose(Array.from({ length: 21 }, (_, i) => [s.x[i * 3]!, s.x[i * 3 + 1]!, 0]), 1).palm < 0.5)
const LIMIT = (s: keyof Pose, taught: boolean) => (s === 'index' || s === 'middle' || s === 'pinky' ? limits(taught).pinch : limits(taught).sign)

export const said = (p: Pose, taught = false): Taught => {
  const top = (Object.keys(p) as (keyof Pose)[]).reduce((a, b) => (p[b] > p[a] ? b : a))
  return p[top] > LIMIT(top, taught) ? top : 'other'
}
/** One pose every third of a second, as Guard sees them. */
const poses = (d: Taken): HabitSample[] => {
  const s = new HabitSense()
  let next = 0
  return d.frames.flatMap((f) => {
    s.add(f.face && f.face.confidence > 0.5 ? f.face.gaze : null, f.t, null)
    const x = f.t >= next ? s.pose(f.t) : null
    if (!x) return []
    next = f.t + 330
    return [{ habit: d.take.id as Habit, x: rounded(x) }]
  })
}
/** The most examples that are kept. Newer ones, also from answers, push out older ones of the same kind. */
const KEEP_POSES = 90

interface Shown { sign: Taught; x: number[]; net: Pose }
interface Taken { take: Take; frames: VisionFrame[]; cues: number[] }

/** How often each sign is read right in the second round, before and after learning from the first. */
export function compare(first: Shown[], second: Shown[]): TeachResult[] {
  const own = new OwnHand(clear(first))
  return TAUGHT.map((sign) => {
    const all = second.filter((s) => s.sign === sign)
    const share = (taught: boolean, read: (s: Shown) => Pose) => (all.length ? all.filter((s) => said(read(s), taught) === sign).length / all.length : 0)
    return { id: sign, name: signName(sign), before: share(false, (s) => s.net), after: share(true, (s) => own.correct(s.net, s.x)?.pose ?? s.net), wrong: 0 }
  })
}

/** Below this the joints are mostly guessed. One hand in a hundred of the test pictures is. */
const SEEN = 0.2
/** The raised hand counts, not the one that presses the key, and only while it is seen well: a guess is a bad example. */
const raised = (f: VisionFrame) => ownHands({ ...f, hands: f.hands?.filter((h) => (h.sure ?? 1) >= SEEN) }).sort((a, b) => a[9]![1] - b[9]![1])[0]
const shown = (t: Taken): Shown[] => t.frames.flatMap((f) => {
  const hand = raised(f)
  if (!hand) return []
  const size = handSize(hand)
  return [{ sign: t.take.id as Taught, x: shapeOf(hand, size), net: netPose(hand, size) }]
})
const thin = <T>(all: T[]): T[] => {
  const every = Math.max(1, all.length / PER_TAKE)
  return all.filter((_, i) => Math.floor(i / every) !== Math.floor((i - 1) / every))
}
const track = (frames: VisionFrame[]) => frames.flatMap((f) => {
  const hand = raised(f)
  return hand ? [seen(hand, handSize(hand), f.t)] : []
})
const between = (t: Taken, i: number) => ({ from: t.cues[i]!, to: t.cues[i + 1] ?? t.frames.at(-1)!.t + 1 })
const motions = (t: Taken): Motion[] => t.cues.flatMap((_, i) => {
  const { from, to } = between(t, i)
  return cut(t.take.id, track(t.frames.filter((f) => f.t >= from && f.t < to))) ?? []
})
/** Every half second of something that means nothing. */
const pieces = (frames: VisionFrame[]): Motion[] => {
  const all = track(frames)
  const out: Motion[] = []
  for (let t = (all[0]?.t ?? 0) + 1200; t <= (all.at(-1)?.t ?? 0); t += 500) {
    const m = cut('others', all.filter((s) => s.t > t - 1200 && s.t <= t))
    if (m) out.push(m)
  }
  return out
}
const rows = (frames: VisionFrame[]): FaceRow[] => frames.flatMap((f) => { const r = f.face ? faceRow(f.face) : null; return r ? [r] : [] })
const rounded = (v: number[]) => v.map((x) => Math.round(x * 1e4) / 1e4)
const slim = (m: Motion): Motion => ({ ...m, rows: m.rows.map(rounded) })

/**
 * Lets the user show Iris the own hand: signs, movements, and gestures that Iris does not know.
 * One part teaches, the other one only measures. Pictures never get here, only points.
 */
export class Teacher {
  private takes: Take[] = []
  private done: Taken[] = []
  private take: Taken | null = null
  private from = 0
  private own: LipCommand | null = null
  /** Measuring takes seconds, so it runs in pieces. Resolves when the result stands. */
  working: Promise<void> = Promise.resolve()
  private round = 0

  constructor(private readonly core: Core, private readonly store: Store, private readonly save: () => void = () => {}, private readonly cue: () => void = () => {}) {
    this.useHands(store.hands())
    this.useMotions(store.motions())
    this.useHabits(store.habits())
    this.core.state.faceTaught = store.face() !== null
  }
  private useHabits(all: HabitSample[]): void {
    setHabits(all.length ? new HabitBook(all) : null)
    this.core.state.habitsTaught = all.length > 0
  }
  private keepHabits(all: HabitSample[]): void {
    const kept = HABITS.flatMap((h) => all.filter((s) => s.habit === h).slice(-KEEP_POSES))
    this.store.saveHabits(kept)
    this.useHabits(kept)
  }
  /** Learns from an answer: this is how the head was held. */
  addHabits(habit: Habit, all: number[][]): void {
    // While the face is gone its last pose repeats. The same pose twenty times is one example, and would push out the others.
    const seen = new Set<string>()
    const fresh = [...this.store.habits(), ...all.map((x) => ({ habit, x: rounded(x) }))].filter((s) => !seen.has(JSON.stringify(s)) && seen.add(JSON.stringify(s)))
    if (all.length > 0) this.keepHabits(fresh)
  }
  forgetHabits(): void {
    this.keepHabits([])
    this.core.changed()
  }
  forgetFace(): void {
    this.store.saveFace(null)
    this.onFace(null)
    this.core.state.faceTaught = false
    this.core.changed()
  }
  /** Told when the signs of the face are measured anew. */
  onFace: (own: OwnFace | null) => void = () => {}
  /** Kept whatever comes out, so the next step can start from real numbers. */
  private log(t: NonNullable<Core['state']['teach']>): void {
    if (!t.result?.length) return
    const r: Trained = { kind: t.lesson, at: this.core.now(), kept: t.kept, score: t.result.reduce((n, x) => n + x.after, 0) / t.result.length, results: t.result.map(({ name, before, after, wrong }) => ({ name, before, after, wrong })) }
    this.store.addTraining(r)
    this.core.state.trained = [...this.core.state.trained.filter((x) => x.kind !== r.kind), r]
  }
  private useHands(samples: HandSample[]): void {
    setOwnHand(samples.length ? new OwnHand(clear(samples)) : null)
    this.core.state.handTaught = samples.length > 0
  }
  private useMotions(all: Motion[]): void {
    setMotions(all.length ? new MotionBook(all.filter((m) => m.id !== 'others'), all.filter((m) => m.id === 'others')) : null)
  }

  open(id: LessonId = 'signs', own: LipCommand | null = null): void {
    this.own = own
    this.takes = lesson(id, own?.label)
    this.done = []
    this.core.state.teach = { lesson: id, step: 0, total: this.takes.length, title: '', how: '', cues: 0, cue: 0, phase: 'ready', progress: 0, problem: null, result: null, kept: false }
    this.show()
  }
  private show(): void {
    const t = this.core.state.teach!
    const { title, how, cues } = this.takes[t.step]!
    Object.assign(t, { title, how, cues, cue: 0, phase: 'ready', progress: 0 })
    this.core.changed()
  }
  close(): void {
    this.round++
    this.core.state.teach = null
    this.take = null
    this.done = []
    this.core.changed()
  }
  record(): void {
    const t = this.core.state.teach
    if (!t || t.phase !== 'ready') return
    this.take = { take: this.takes[t.step]!, frames: [], cues: [] }
    this.from = this.core.now()
    Object.assign(t, { phase: 'recording', progress: 0, cue: 0, problem: null })
    this.core.changed()
  }
  /** Forgets what was taught about the built-in signs and movements. Own gestures stay. */
  forget(): void {
    this.store.saveHands([])
    this.useHands([])
    const own = new Set(this.core.settings.air.own.map((o) => o.id))
    this.keepMotions(this.store.motions().filter((m) => own.has(m.id)))
    this.core.settings.air.unsure = defaultSettings().air.unsure
    this.save()
    this.core.changed()
  }
  removeOwn(id: string): void {
    this.core.settings.air.own = this.core.settings.air.own.filter((o) => o.id !== id)
    this.keepMotions(this.store.motions().filter((m) => m.id !== id))
    this.save()
    this.core.changed()
  }
  private keepMotions(all: Motion[]): void {
    this.store.saveMotions(all)
    this.useMotions(all)
  }

  onFrame(f: VisionFrame): void {
    const t = this.core.state.teach
    if (!t || t.phase !== 'recording' || !this.take) return
    const { take, frames, cues } = this.take
    const ran = this.core.now() - this.from - (t.lesson === 'habits' ? SETTLE_MS : WAIT_MS)
    if (ran < 0) return
    t.progress = Math.min(1, ran / take.ms)
    if (t.lesson === 'habits') {
      // Who looks into the lap sees no bar. A sound says when it starts and when it is over.
      if (frames.length === 0 && t.cue === 0) {
        t.cue = 1
        this.cue()
      }
      if (f.face !== undefined) frames.push(f)
      if (ran >= take.ms) this.cue()
    } else if (t.lesson === 'face' ? f.face !== undefined : f.hands !== undefined) {
      if (cues.length < take.cues && ran >= (take.ms / take.cues) * cues.length) {
        cues.push(f.t)
        t.cue = cues.length
        this.cue()
      }
      frames.push(f)
    }
    this.core.changed()
    if (ran >= take.ms) this.next(t, this.take)
  }

  private next(t: NonNullable<Core['state']['teach']>, taken: Taken): void {
    this.take = null
    t.phase = 'ready'
    t.progress = 0
    const { take, cues } = taken
    if (t.lesson === 'habits') {
      if (poses(taken).length < 10) {
        t.problem = 'Your face was hardly visible. Look at the display first, press Space, then do it'
        return
      }
      this.done.push(taken)
      t.step++
      if (t.step < t.total) return this.show()
      this.habits(t)
      this.log(t)
      t.phase = 'done'
      this.done = []
      return
    }
    if (t.lesson === 'face') {
      if (rows(taken.frames).length < taken.frames.length * 0.7 || taken.frames.length < ENOUGH) {
        t.problem = 'Your face was hardly visible. Try this one again'
        return
      }
      this.done.push(taken)
      t.step++
      if (t.step < t.total) return this.show()
      this.face(t)
      this.log(t)
      t.phase = 'done'
      this.done = []
      return
    }
    const hands = taken.frames.filter((f) => raised(f)).length
    // A movement that could not be found is not an example. A test must stay as it was, good or bad.
    if (take.use !== 'others' && (hands < ENOUGH || (take.use === 'teach' && cues.length > 0 && motions(taken).length < cues.length - 1))) {
      t.problem = hands < ENOUGH ? 'Your hand was hardly visible. Try this one again' : 'Some of the movements were not clear. Try this one again, once per sound'
      return
    }
    this.done.push(taken)
    t.step++
    if (t.step < t.total) return this.show()
    if (t.lesson === 'signs') {
      this.signs(t)
      this.log(t)
      t.phase = 'done'
      this.done = []
      return
    }
    t.phase = 'working'
    const [hand, book, round] = [ownHand(), motionBook(), ++this.round]
    this.working = (t.lesson === 'motion' ? this.motion(t) : this.gesture(t)).catch(() => false).then((kept) => {
      // Closed in the middle, or not good enough: everything stays as it was.
      if (!kept) {
        setOwnHand(hand)
        setMotions(book)
      }
      if (round !== this.round) return
      t.kept = kept
      this.log(t)
      t.phase = 'done'
      this.done = []
      this.core.changed()
    })
  }
  private of = (use: Take['use']) => this.done.filter((d) => d.take.use === use)

  /** Only one question counts: phone or no phone. The second round answers it for the first. */
  private habits(t: NonNullable<Core['state']['teach']>): void {
    const first = this.of('teach').flatMap(poses)
    const second = this.of('test').flatMap(poses)
    const book = new HabitBook(first)
    this.store.saveHabitRounds([first, second])
    t.result = HABITS.map((h) => {
      const all = second.filter((s) => s.habit === h)
      const right = all.filter((s) => { const p = book.phone(s.x); return isPhone(h) ? p !== null && p >= HABIT_PHONE : p === null || p < HABIT_PHONE }).length
      return { id: h, name: HABIT_STEPS[h][0], before: null, after: all.length ? right / all.length : 0, wrong: 0 }
    })
    const of = (phone: boolean) => t.result!.filter((r) => isPhone(r.id as Habit) === phone).map((r) => r.after)
    // The lap matters most. Work that is taken for the phone would be worse than asking.
    t.kept = t.result.find((r) => r.id === 'lap')!.after >= 0.7 && Math.min(...of(false)) >= 0.85
    if (t.kept) this.keepHabits([...first, ...second])
  }

  /** The first round says how far the brows, the mouth and the lids go. The second one only measures. */
  private face(t: NonNullable<Core['state']['teach']>): void {
    const shown = (id: FaceSign) => this.of('teach').filter((d) => d.take.id === id).flatMap((d) => d.cues.map((_, i) => { const { from, to } = between(d, i); return peak(rows(d.frames.filter((f) => f.t >= from && f.t < to))) }))
    const own = ownFace(rows(this.of('teach').find((d) => d.take.id === 'rest')!.frames), { brows: [...shown('browsUp'), ...shown('browsTwice')], jaw: shown('mouthOpen'), lids: shown('longBlink') })
    const fired = (d: Taken) => {
      const e = new FaceSigns(own)
      return d.frames.flatMap((f) => { const id = e.frame(f.face ?? null, f.t, new Set(FACE_SIGNS)); return id ? [{ id, t: f.t }] : [] })
    }
    const free = this.of('others').flatMap(fired)
    t.result = this.of('test').map((d) => {
      const id = d.take.id as FaceSign
      const all = fired(d)
      // A long blink counts when the eyes open again, which may be after the next sound.
      const right = d.cues.filter((_, i) => { const { from, to } = between(d, i); return all.some((e) => e.id === id && e.t >= from && e.t < to + 300) }).length
      return { id, name: FACE_STEPS[id][0], before: null, after: right / d.cues.length, wrong: free.filter((e) => e.id === id).length }
    })
    t.kept = t.result.some((r) => r.after >= 0.8 && r.wrong === 0)
    if (!t.kept) return
    this.store.saveFace(own)
    this.onFace(own)
    this.core.state.faceTaught = true
  }

  private signs(t: NonNullable<Core['state']['teach']>): void {
    const first = this.of('teach').flatMap((d) => thin(shown(d)))
    const second = this.of('test').flatMap((d) => thin(shown(d)))
    t.result = compare(first, second)
    const sum = (k: 'before' | 'after') => t.result!.reduce((n, r) => n + r[k]!, 0)
    // Better on the whole is not enough: no sign may be lost for it.
    t.kept = sum('after') > sum('before') && t.result.every((r) => r.id === 'other' || r.after > r.before! - 0.15)
    if (!t.kept) return
    const samples = [...first, ...second].map(({ sign, x }) => ({ sign, x: rounded(x) }))
    this.store.saveHands(samples)
    this.useHands(samples)
  }

  /** How many prompts the whole hand engine answered with the right gesture, and what fired without one. */
  private async measure(ids: string[]): Promise<Map<string, { share: number; wrong: number }>> {
    const round = this.round
    const { unsure: _, own: _own, ...air } = this.core.settings.air
    // Everything is on while measuring, also what is switched off at the moment.
    const mapping = defaultSettings().air.mapping
    const run = async (d: Taken, on: boolean) => {
      await new Promise((r) => setImmediate(r))
      if (round !== this.round) throw new Error('closed')
      return runAir(d.frames, { ...air, mapping }, on)
    }
    const free = (await Promise.all(this.of('others').map((d) => run(d, false)))).flat()
    const out = new Map<string, { share: number; wrong: number }>()
    for (const id of ids) {
      const tests = this.of('test').filter((d) => (d.take.id === 'own' ? this.own!.id : d.take.id) === id)
      let hits = 0
      let mixed = 0
      let of = 0
      for (const d of tests) {
        const events = await run(d, true)
        d.cues.forEach((_, i) => {
          const { from, to } = between(d, i)
          of++
          const mine = events.filter((e) => e.t >= from && e.t < to)
          if (mine.some((e) => e.what === id)) hits++
          // The wheel closes again without doing anything. A click cannot be taken back.
          if (d.take.id === 'own' && mine.some((e) => ![id, 'engage', 'fist', 'pinkyPinch', 'scroll'].includes(e.what))) mixed++
        })
      }
      out.set(id, { share: of ? hits / of : 0, wrong: mixed + free.filter((e) => e.what === id).length })
    }
    return out
  }

  private async motion(t: NonNullable<Core['state']['teach']>): Promise<boolean> {
    const ids = this.of('test').map((d) => d.take.id as GestureId)
    const before = await this.measure(ids)
    const taught = this.of('teach')
    const samples = [...this.store.hands(), ...taught.filter((d) => d.take.cues === 0).flatMap((d) => thin(shown(d))).map(({ sign, x }) => ({ sign, x: rounded(x) }))]
    const swipes = taught.filter((d) => d.take.cues > 0).flatMap(motions).map(slim)
    const own = new Set(this.core.settings.air.own.map((o) => o.id))
    const all = [...this.store.motions().filter((m) => own.has(m.id) || m.id === 'others'), ...swipes]
    // Pinches in motion only help when the still signs were taught too; three signs alone would hide the others.
    const still = this.store.hands().length > 0
    if (still) setOwnHand(new OwnHand(clear(samples)))
    this.useMotions(all)
    const after = await this.measure(ids)
    const total = (m: Awaited<ReturnType<Teacher['measure']>>) => [...m.values()].reduce((n, v) => n + v.share - v.wrong, 0)
    const kept = total(after) > total(before)
    const now = kept ? after : before
    t.result = ids.map((id) => ({ id, name: GESTURE_NAMES[id][0], before: before.get(id)!.share, after: now.get(id)!.share, wrong: now.get(id)!.wrong }))
    if (kept) {
      this.keepMotions(all)
      if (still) {
        this.store.saveHands(samples)
        this.useHands(samples)
      }
    }
    this.core.settings.air.unsure = ids.filter((id) => now.get(id)!.share < TARGET || now.get(id)!.wrong > 0)
    this.save()
    return kept
  }

  private async gesture(t: NonNullable<Core['state']['teach']>): Promise<boolean> {
    const own = this.own!
    const taught = this.of('teach').flatMap(motions).map((m) => slim({ ...m, id: own.id }))
    const rest = this.of('others')[0]!
    // The first half keeps the limits tight, the second half measures.
    const half = rest.frames.length >> 1
    const all = [...this.store.motions().filter((m) => m.id !== own.id), ...taught, ...pieces(rest.frames.slice(0, half)).map(slim)]
    rest.frames = rest.frames.slice(half)
    this.useMotions(all)
    const now = (await this.measure([own.id])).get(own.id)!
    t.result = [{ id: own.id, name: own.label, before: null, after: now.share, wrong: now.wrong }]
    if (now.share < 0.8 || now.wrong > 0) return false
    this.keepMotions(all)
    const list = this.core.settings.air.own
    this.core.settings.air.own = [...list.filter((o) => o.id !== own.id), own]
    this.save()
    return true
  }
}
