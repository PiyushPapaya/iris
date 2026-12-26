import type { Body, VisionFrame } from '../shared/signals'
import { OneEuro } from './oneEuro'

type Hand = NonNullable<VisionFrame['hands']>[number]
export type Joint = [x: number, y: number, visible: number]

/** From here on a joint is really in the picture. Others are not drawn, and nothing is concluded from them. */
export const SEEN = 0.5
/** Without a new look at the body for this long, nobody knows where its wrists are. */
const OLD_MS = 600

/** The numbers of the joints in the answer of MediaPipe, in the order of `Body`: left and right shoulder, elbow, wrist, hip. */
export const POSE_POINTS = [11, 12, 13, 14, 15, 16, 23, 24]

/** Points that rest while the person does, and follow without lag when they move. Units are picture heights. */
export class CalmBody {
  private filters = POSE_POINTS.map(() => [new OneEuro(0.8, 12), new OneEuro(0.8, 12)] as const)
  add(b: Body, t: number): Body {
    return b.map(([x, y, v], i): Joint => {
      const [fx, fy] = this.filters[i]!
      if (v < SEEN) {
        fx.reset()
        fy.reset()
        return [x, y, v]
      }
      return [fx.filter(x, t), fy.filter(y, t), v]
    })
  }
  reset(): void {
    this.filters.flat().forEach((f) => f.reset())
  }
}

interface Track { t: number; hand: Hand; past: { t: number; x: number; y: number; size: number }[]; side: 'left' | 'right' | null; own: boolean | null; against: number; /** When it was last found at an arm. */ sure: number }
const size = (h: Hand) => Math.max(Math.hypot(h.points[0]![0] - h.points[9]![0], h.points[0]![1] - h.points[9]![1]), 1e-3)
/** Hand sizes between the wrist of the body and that of the hand. The body network is not exact there. */
const NEAR = 1.3
/** One look at the body may be wrong. This many in a row are not. */
const AGAINST = 3
/** Being the user's hand has to be seen again within this time. */
const CONFIRMED_MS = 2000

/**
 * Joins hands and body: the wrist of the hand is the end of an arm. So a hand keeps its side when the arms cross, and a
 * hand at nobody's arm belongs to somebody else. The two networks look at different pictures, so each comparison uses
 * where the hand was at the time of the body's picture.
 */
export class Sides {
  private tracks: Track[] = []

  reset(): void {
    this.tracks = []
  }

  /** Adds what is known about each hand: whose it is and which side. */
  hands(seen: Hand[], t: number): Hand[] {
    const old = this.tracks.filter((o) => t - o.t < 700)
    this.tracks = seen.map((hand) => {
      const [x, y] = hand.points[0]!
      const s = size(hand)
      const best = old.map((o) => ({ o, way: Math.hypot(o.hand.points[9]![0] - hand.points[9]![0], o.hand.points[9]![1] - hand.points[9]![1]) / s })).filter((q) => q.way < 2.5).sort((a, b) => a.way - b.way)[0]?.o
      if (best) old.splice(old.indexOf(best), 1)
      const past = [...(best?.past ?? []).filter((p) => t - p.t < OLD_MS), { t, x, y, size: s }]
      return { t, hand, past, side: best?.side ?? null, own: best?.own ?? null, against: best?.against ?? 0, sure: best?.sure ?? -1e9 }
    })
    const out = this.tracks.map((k): Hand => ({ ...k.hand, ...(k.side ? { side: k.side } : {}), ...(k.own === null || (k.own && t - k.sure > CONFIRMED_MS) ? {} : { own: k.own }) }))
    // Kept for a moment, so a hand that blinks does not lose its side.
    this.tracks.push(...old)
    return out
  }

  /** `t` is the time of the picture that the body was found in. */
  body(b: Body | null, t: number): void {
    if (!b) return
    const wrists = ([['left', b[4]!], ['right', b[5]!]] as const).filter(([, w]) => w[2] >= SEEN)
    const here = this.tracks.filter((k) => t - k.t < OLD_MS).map((k) => ({ k, at: k.past.reduce((a, p) => (Math.abs(p.t - t) < Math.abs(a.t - t) ? p : a)) })).filter((x) => Math.abs(x.at.t - t) < 150)
    // A large hand in front belongs to somebody closer to the camera, or is a picture of one.
    const reach = b[0]![2] >= SEEN && b[1]![2] >= SEEN ? Math.hypot(b[0]![0] - b[1]![0], b[0]![1] - b[1]![1]) * 0.3 : Infinity
    const pairs = here.flatMap(({ k, at }) => wrists.map(([side, w]) => ({ k, side, way: Math.hypot(w[0] - at.x, w[1] - at.y) / Math.min(at.size, reach) }))).sort((p, q) => p.way - q.way)
    // Each hand goes with the nearest free wrist.
    const taken = new Map<Track, 'left' | 'right'>()
    for (const p of pairs) if (p.way < NEAR && !taken.has(p.k) && ![...taken.values()].includes(p.side)) taken.set(p.k, p.side)
    // Two hands right next to each other: whoever is nearest to which wrist says nothing.
    const unclear = here.length > 1 && wrists.length > 1 && Math.hypot(wrists[0]![1][0] - wrists[1]![1][0], wrists[0]![1][1] - wrists[1]![1][1]) < here[0]!.at.size * 0.8
    for (const { k } of here) {
      const side = taken.get(k)
      if (side && !unclear) {
        const agrees = k.side === null || k.side === side
        k.against = agrees ? 0 : k.against + 1
        if (agrees || k.against >= AGAINST) {
          k.side = side
          k.against = 0
        }
        k.own = true
        k.sure = t
      } else if (!side && wrists.length === 2) {
        // Both arms end somewhere else.
        k.against++
        if (k.against >= AGAINST) {
          k.own = false
          k.side = null
        }
      }
    }
  }
}

export interface BodySigns {
  /** The shoulders have sunk or the head hangs far below its usual height above them. */
  slouch: boolean | null
  /** The shoulders stand much more askew than usual. */
  lean: boolean | null
  /** An arm goes down, with its wrist out of the picture or below the hips. */
  reach: boolean | null
}

const LEARN_MS = 1000
const KEEP = 60
const middle = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!

/** Learns how the person sits while they work, and says what is different now. All of it is weak: Guard never acts on it alone. */
export class BodySense {
  private usual: { high: number; tilt: number }[] = []
  private learned = 0
  private now: BodySigns = { slouch: null, lean: null, reach: null }
  private at = -1e9

  /** `face` in picture heights. `typing` proves that the person sits as usual. */
  add(b: Body | null, face: { x: number; y: number; size: number } | null, now: number, typing: boolean): void {
    this.at = now
    this.now = { slouch: null, lean: null, reach: null }
    if (!b) return
    const [l, r, el, er, wl, wr] = b as [Joint, Joint, Joint, Joint, Joint, Joint]
    const wide = Math.hypot(l[0] - r[0], l[1] - r[1])
    if (l[2] >= SEEN && r[2] >= SEEN && wide > 0.05) {
      const tilt = Math.asin(Math.max(-1, Math.min(1, (l[1] - r[1]) / wide)))
      // The height of the head above the shoulders, in shoulder widths, does not depend on the distance to the camera.
      const high = face ? ((l[1] + r[1]) / 2 - face.y) / wide : null
      if (typing && high !== null && now - this.learned >= LEARN_MS) {
        this.learned = now
        this.usual = [...this.usual, { high, tilt }].slice(-KEEP)
      }
      if (this.usual.length >= 5) {
        if (high !== null) this.now.slouch = high < middle(this.usual.map((u) => u.high)) * 0.72
        this.now.lean = Math.abs(tilt - middle(this.usual.map((u) => u.tilt))) > 0.2
      }
      // An arm at the keyboard goes forward: the elbow is then seen about as far out as the shoulder, and so is the hand.
      this.now.reach = ([[l, el, wl], [r, er, wr]] as const).some(([s, e, w]) => e[2] >= SEEN && e[1] - s[1] > wide * 0.55 && (w[2] < SEEN || w[1] - e[1] > wide * 0.35) && Math.abs(e[0] - s[0]) < wide * 0.35)
    }
  }
  signs(now: number): BodySigns {
    return now - this.at > 2000 ? { slouch: null, lean: null, reach: null } : this.now
  }
}

/**
 * The neck. No network finds it: it is calculated from the corners of the jaw (from the face mesh) and the shoulders.
 * It returns its two edges from top to bottom, bent like a real one.
 */
export function neck(jaw: [left: readonly [number, number], right: readonly [number, number]], left: Joint, right: Joint): [number, number][][] {
  const mid = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2] as const
  return ([[jaw[0], left], [jaw[1], right]] as const).map(([j, s]) => {
    // It narrows a little below the jaw and runs out on the shoulder, a third of the way from the middle.
    const end = [mid[0] + (s[0] - mid[0]) * 0.42, mid[1] + (s[1] - mid[1]) * 0.42 - Math.abs(mid[1] - j[1]) * 0.12] as const
    const bend = [j[0] + (mid[0] - j[0]) * 0.12, j[1] + (end[1] - j[1]) * 0.7] as const
    return Array.from({ length: 9 }, (_, i): [number, number] => {
      const u = i / 8
      const k = (a: number, b: number, c: number) => (1 - u) ** 2 * a + 2 * u * (1 - u) * b + u * u * c
      return [k(j[0], bend[0], end[0]), k(j[1], bend[1], end[1])]
    })
  })
}
