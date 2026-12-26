import type { FaceSign } from '../shared/settings'
import type { VisionFrame } from '../shared/signals'
import { PITCH } from './posture'

type Face = NonNullable<VisionFrame['face']>
/** Inner brows, left and right outer brow, left and right lid, jaw. Each 0 to 1 as the face network says it. */
export type FaceRow = [number, number, number, number, number, number]
/** How the user looks at rest, how much each value wavers then, and how far it goes when they mean it. */
export interface OwnFace { rest: FaceRow; noise: FaceRow; full: FaceRow }

/** A brow counts from this share of the way between rest and what the user showed, and is down again below the second one. */
const UP = 0.5
const DOWN = 0.28
const HOLD_MS = 500
/** Two short raises within this time are "twice". */
const TWICE_MS = 1100
const SHORT_MS = 450
const JAW_MS = 700
/** A yawn opens the mouth slowly, a sign does it at once. */
const JAW_QUICK_MS = 350
const LIDS_MS = 800
/** Whoever closes their eyes for longer rests or dozes. */
const LIDS_MOST_MS = 2500
const LIDS_QUICK_MS = 300
/** After a sign the face has to rest, and nothing counts for this long. */
const PAUSE_MS = 1200
/** Talking, laughing and looking around are over only after this long. */
const CALM_MS = 700
/** A head that turned this far (radians) in that time moves the brows as well. */
const TURN = 0.18
const FAR_UP = 0.4

export const faceRow = (f: Face): FaceRow | null => (f.signs ? [...f.signs.brows, ...f.signs.lids, f.jawOpen] : null)
const mid = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0
const over = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i)) as FaceRow

/** Learns from pictures of the resting face. `shown` is how far each value went every time the user made a sign, if they did. */
export function ownFace(resting: FaceRow[], shown: { brows?: FaceRow[]; jaw?: FaceRow[]; lids?: FaceRow[] } = {}): OwnFace {
  const rest = over(6, (i) => mid(resting.map((r) => r[i]!)))
  const noise = over(6, (i) => mid(resting.map((r) => Math.abs(r[i]! - rest[i]!))) * 1.5)
  const top = (rows: FaceRow[] | undefined, i: number) => (rows?.length ? mid(rows.map((r) => r[i]!)) : null)
  const usual = [0.7, 0.6, 0.6, 0.65, 0.65, 0.45]
  const full = over(6, (i) => {
    const seen = top(i < 3 ? shown.brows : i < 5 ? shown.lids : shown.jaw, i)
    // Never so close to the resting face that its own trembling is enough.
    return Math.max(seen ?? Math.max(usual[i]!, rest[i]! + 0.35), rest[i]! + Math.max(0.12, noise[i]! * 6))
  })
  return { rest, noise, full }
}
/** How far each value went in these pictures. The very highest ones may be a mistake of the network. */
export const peak = (rows: FaceRow[]): FaceRow => over(6, (i) => [...rows.map((r) => r[i]!)].sort((a, b) => a - b)[Math.floor(rows.length * 0.92)] ?? 0)
export const NO_FACE: OwnFace = ownFace([[0.05, 0.08, 0.08, 0.1, 0.1, 0.02]])

export interface FaceView {
  /** How far each part is on its way, 0 to 1 and more. */
  brows: number; lids: number; jaw: number
  /** Why nothing counts right now. */
  busy: 'talking' | 'laughing' | 'moving' | null
}

/** Finds signs of the face. A look at `view` says what it sees, also while nothing is connected to an action. */
export class FaceSigns {
  view: FaceView = { brows: 0, lids: 0, jaw: 0, busy: null }
  private past: { t: number; jaw: number; brows: number; lids: number; pitch: number; yaw: number; up: number }[] = []
  private raised: { since: number; done: boolean } | null = null
  private raises: { from: number; to: number }[] = []
  private open: { since: number; quick: boolean; done: boolean } | null = null
  private shut: { since: number; quick: boolean; done: boolean } | null = null
  private quiet = 0
  /** Something else moved the face until then. */
  private busyUntil = 0
  constructor(public own: OwnFace = NO_FACE) {}

  reset(): void {
    this.past = []
    this.raises = []
    this.raised = this.open = this.shut = null
  }

  /** `wanted` signs only. Brows once waits for a second raise only if "twice" is wanted too. */
  frame(f: Face | null, now: number, wanted: ReadonlySet<FaceSign>): FaceSign | null {
    const row = f && f.confidence > 0.5 ? faceRow(f) : null
    if (!f || !row) {
      this.reset()
      return null
    }
    const { rest, full } = this.own
    const share = (i: number) => (row[i]! - rest[i]!) / Math.max(full[i]! - rest[i]!, 0.05)
    // Both sides have to go up. One brow, or a crooked face, is not enough.
    const brows = Math.min((share(0) + share(1) + share(2)) / 3, Math.min(share(1), share(2)) * 1.4)
    const lids = Math.min(share(3), share(4))
    const jaw = share(5)
    const { up, smile } = f.signs!
    this.past = [...this.past.filter((p) => now - p.t < CALM_MS), { t: now, jaw, brows, lids, pitch: f.gaze[PITCH]!, yaw: f.gaze[PITCH - 1]!, up }]
    const span = (k: 'pitch' | 'yaw' | 'up') => Math.max(...this.past.map((p) => p[k])) - Math.min(...this.past.map((p) => p[k]))

    // The jaw goes up and down again and again while somebody talks. For the mouth sign it only opens once.
    const turns = this.turns()
    const busy = smile > 0.45 ? 'laughing' as const : turns >= 2 ? 'talking' as const : span('pitch') > TURN || span('yaw') > TURN * 1.5 || up > FAR_UP + 0.1 || span('up') > FAR_UP ? 'moving' as const : null
    if (busy) this.busyUntil = now + CALM_MS
    this.view = { brows, lids, jaw, busy: now < this.busyUntil ? (busy ?? this.view.busy) : null }
    const free = now >= this.busyUntil && now >= this.quiet

    const twice = this.browsTwice(brows, jaw, now, free)
    const once = this.browsHeld(jaw, now, free)
    const mouth = this.mouth(brows, lids, jaw, now, free)
    const blink = this.blink(lids, jaw, now, free)
    const found = ([['browsTwice', twice], ['browsUp', once], ['mouthOpen', mouth], ['longBlink', blink]] as const).find(([id, yes]) => yes && wanted.has(id))?.[0] ?? null
    if (found) {
      this.quiet = now + PAUSE_MS
      this.raises = []
    }
    return found
  }

  /** How often the jaw changed its direction lately, small trembling aside. */
  private turns(): number {
    let n = 0
    let way = 0
    let from = this.past[0]!.jaw
    for (const p of this.past) {
      const d = p.jaw - from
      if (Math.abs(d) < 0.12) continue
      if (way !== 0 && Math.sign(d) !== way) n++
      way = Math.sign(d)
      from = p.jaw
    }
    return n
  }

  private browsTwice(brows: number, jaw: number, now: number, free: boolean): boolean {
    if (!this.raised && brows > UP) this.raised = { since: now, done: !free || jaw > 0.5 }
    else if (this.raised && brows < DOWN) {
      const { since, done } = this.raised
      this.raised = null
      if (!done && now - since <= SHORT_MS) this.raises.push({ from: since, to: now })
      this.raises = this.raises.filter((r) => now - r.from <= TWICE_MS)
      return free && this.raises.length >= 2
    }
    return false
  }
  private browsHeld(jaw: number, now: number, free: boolean): boolean {
    const r = this.raised
    if (!r || r.done) return false
    if (!free || jaw > 0.5) r.done = true
    else if (now - r.since >= HOLD_MS) return (r.done = true)
    return false
  }
  /** Whether a value went from low to high within `ms`. */
  private quickly(k: 'jaw' | 'lids', ms: number, now: number): boolean {
    const before = this.past.filter((p) => now - p.t > 0 && now - p.t <= ms)
    return before.some((p) => p[k] < 0.25)
  }
  private mouth(brows: number, lids: number, jaw: number, now: number, free: boolean): boolean {
    if (jaw < 0.35) this.open = null
    else if (!this.open && jaw > 0.65) this.open = { since: now, quick: free && this.quickly('jaw', JAW_QUICK_MS, now), done: false }
    const o = this.open
    if (!o || o.done || !o.quick) return false
    // A yawn also squeezes the eyes or lifts the brows.
    if (lids > 0.6 || brows > 0.6 || !free) o.done = true
    else if (now - o.since >= JAW_MS) return (o.done = true)
    return false
  }
  /** Counts when the eyes open again. With closed eyes nobody sees what happens. */
  private blink(lids: number, jaw: number, now: number, free: boolean): boolean {
    if (!this.shut) {
      if (lids > 0.7) this.shut = { since: now, quick: free && this.quickly('lids', LIDS_QUICK_MS, now), done: false }
      return false
    }
    const s = this.shut
    if (jaw > 0.5 || !free) s.done = true
    if (lids > 0.4) return false
    this.shut = null
    const ms = now - s.since
    return !s.done && s.quick && ms >= LIDS_MS && ms <= LIDS_MOST_MS
  }
}
