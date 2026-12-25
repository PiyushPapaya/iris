import { handSize, ownHands } from '../../engine/hand'
import { netPose, setOwnHand, type Pose } from '../../engine/nets'
import { OwnHand, shapeOf, TAUGHT, type HandSample, type Taught } from '../../engine/personal'
import type { VisionFrame } from '../../shared/signals'
import type { Core } from '../core'
import type { Store } from '../store'

const WAIT_MS = 1200
const RECORD_MS = 4000
const PER_TAKE = 60
const ENOUGH = 25
/** The same limits the hand engine acts on. */
const LIMIT = (s: keyof Pose) => (s === 'index' || s === 'middle' || s === 'ring' ? 0.6 : 0.8)

export const said = (p: Pose): Taught => {
  const top = (Object.keys(p) as (keyof Pose)[]).reduce((a, b) => (p[b] > p[a] ? b : a))
  return p[top] > LIMIT(top) ? top : 'other'
}
interface Shown { sign: Taught; x: number[]; net: Pose }

/** How often each sign is read right in the second round, before and after learning from the first. */
export function compare(first: Shown[], second: Shown[]): { sign: Taught; before: number; after: number }[] {
  const own = new OwnHand(first)
  return TAUGHT.map((sign) => {
    const all = second.filter((s) => s.sign === sign)
    const share = (read: (s: Shown) => Pose) => (all.length ? all.filter((s) => said(read(s)) === sign).length / all.length : 0)
    return { sign, before: share((s) => s.net), after: share((s) => mix(s.net, own.look(s.x))) }
  })
}
const mix = (net: Pose, own: { pose: Pose; trust: number } | null): Pose =>
  own ? (Object.fromEntries((Object.keys(net) as (keyof Pose)[]).map((k) => [k, net[k] * (1 - own.trust) + own.pose[k] * own.trust])) as Pose) : net

/** Shows Iris the user's own signs, twice. The first round teaches, the second one measures. */
export class Teacher {
  private takes: Shown[][] = []
  private take: Shown[] = []
  private from = 0

  constructor(private readonly core: Core, private readonly store: Store) {
    this.use(store.hands())
  }
  private use(samples: HandSample[]): void {
    setOwnHand(samples.length ? new OwnHand(samples) : null)
    this.core.state.handTaught = samples.length > 0
  }

  open(): void {
    this.takes = []
    this.core.state.teach = { step: 0, total: TAUGHT.length * 2, sign: TAUGHT[0], phase: 'ready', progress: 0, problem: null, result: null, kept: false }
    this.core.changed()
  }
  close(): void {
    this.core.state.teach = null
    this.core.changed()
  }
  record(): void {
    const t = this.core.state.teach
    if (!t || t.phase === 'recording' || t.phase === 'done') return
    this.take = []
    this.from = this.core.now()
    Object.assign(t, { phase: 'recording', progress: 0, problem: null })
    this.core.changed()
  }
  forget(): void {
    this.store.saveHands([])
    this.use([])
    this.core.changed()
  }

  onFrame(f: VisionFrame): void {
    const t = this.core.state.teach
    if (!t || t.phase !== 'recording') return
    const ran = this.core.now() - this.from - WAIT_MS
    if (ran < 0) return
    t.progress = Math.min(1, ran / RECORD_MS)
    this.core.changed()
    // The raised hand counts, not the one that presses the key.
    const hand = ownHands(f).sort((a, b) => a[9]![1] - b[9]![1])[0]
    if (hand) {
      const size = handSize(hand)
      this.take.push({ sign: t.sign, x: shapeOf(hand, size), net: netPose(hand, size) })
    }
    if (ran >= RECORD_MS) this.next(t)
  }

  private next(t: NonNullable<Core['state']['teach']>): void {
    t.phase = 'ready'
    t.progress = 0
    if (this.take.length < ENOUGH) {
      t.problem = 'Your hand was hardly visible. Try this one again'
      return
    }
    const every = Math.max(1, this.take.length / PER_TAKE)
    this.takes.push(this.take.filter((_, i) => Math.floor(i / every) !== Math.floor((i - 1) / every)))
    t.step++
    if (t.step < t.total) {
      t.sign = TAUGHT[t.step % TAUGHT.length]!
      return
    }
    const first = this.takes.slice(0, TAUGHT.length).flat()
    const second = this.takes.slice(TAUGHT.length).flat()
    t.result = compare(first, second)
    const sum = (k: 'before' | 'after') => t.result!.reduce((n, r) => n + r[k], 0)
    t.kept = sum('after') > sum('before')
    t.phase = 'done'
    if (t.kept) {
      const samples = [...first, ...second].map(({ sign, x }) => ({ sign, x: x.map((v) => Math.round(v * 1e4) / 1e4) }))
      this.store.saveHands(samples)
      this.use(samples)
    }
  }
}
