import type { VisionFrame } from '../shared/signals'

type Hand = NonNullable<VisionFrame['hands']>[number]

/** A hand that is not seen any more is guessed for this long. */
export const KEEP_MS = 200
/** The guess slows down: after this long it has lost two thirds of its speed. */
const FADE_MS = 120
/** Hand sizes. A hand that is seen again this close to the last one is the same. */
const SAME = 2

interface Track { hand: Hand; t: number; vx: number; vy: number }
const at = (h: Hand) => h.points[9]!
const size = (h: Hand) => Math.max(Math.hypot(h.points[0]![0] - at(h)[0], h.points[0]![1] - at(h)[1]), 1e-3)

/** Carries a hand over a short gap: it goes on the way it was going. A guess is marked, so that nothing clicks with it. */
export class Keep {
  private tracks: Track[] = []

  reset(): void {
    this.tracks = []
  }

  /** `width` is that of the picture in units of its height. Returns what was seen, and the guesses for what is missing. */
  add(seen: Hand[], t: number, width: number): Hand[] {
    const old = this.tracks
    this.tracks = seen.map((hand) => {
      const near = old.map((o) => ({ o, way: Math.hypot(at(o.hand)[0] - at(hand)[0], at(o.hand)[1] - at(hand)[1]) / size(hand) })).filter((x) => x.way < SAME).sort((a, b) => a.way - b.way)[0]?.o
      if (!near) return { hand, t, vx: 0, vy: 0 }
      old.splice(old.indexOf(near), 1)
      const dt = Math.max(t - near.t, 1)
      // Half of the speed comes from before, because a single picture may be off.
      return { hand, t, vx: near.vx / 2 + (at(hand)[0] - at(near.hand)[0]) / dt / 2, vy: near.vy / 2 + (at(hand)[1] - at(near.hand)[1]) / dt / 2 }
    })
    const guesses = old.flatMap((o) => {
      const gone = t - o.t
      if (gone > KEEP_MS) return []
      this.tracks.push(o)
      const way = FADE_MS * (1 - Math.exp(-gone / FADE_MS))
      const [dx, dy] = [o.vx * way, o.vy * way]
      const [x, y] = [at(o.hand)[0] + dx, at(o.hand)[1] + dy]
      // A hand that was leaving the picture has left it.
      if (x < 0 || x > width || y < 0 || y > 1) return []
      return [{ ...o.hand, guessed: true, points: o.hand.points.map((p): [number, number, number] => [p[0] + dx, p[1] + dy, p[2]]) }]
    })
    return [...seen, ...guesses]
  }
}
