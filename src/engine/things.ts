/**
 * Keeps detections calm. The detector looks a few times per second, every second time only closely at a hand,
 * and names the same thing differently from look to look. One place in the picture has one name here.
 */
export type ThingBox = [x: number, y: number, width: number, height: number]
export interface Found<K extends string> { kind: K; score: number; held: boolean; box: ThingBox }
interface Track<K extends string> extends Found<K> { looks: number; missed: number; heldAt: number }

/** Share of the new look. The rest comes from before. */
const NEW = 0.45
/** Seen twice, or very clearly once. */
const CLEAR = 0.6
/** Looks that could have seen it and did not. */
const MISSES = 3
const HELD_MS = 1000

const overlap = (a: ThingBox, b: ThingBox): number => {
  const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])
  const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1])
  return w <= 0 || h <= 0 ? 0 : (w * h) / (a[2] * a[3] + b[2] * b[3] - w * h)
}
/** A small thing that moved a little may not overlap at all. */
const near = (a: ThingBox, b: ThingBox) => overlap(a, b) > 0.2 || Math.hypot(a[0] + a[2] / 2 - b[0] - b[2] / 2, a[1] + a[3] / 2 - b[1] - b[3] / 2) < Math.min(Math.max(a[2], a[3]), Math.max(b[2], b[3])) * 0.6

export class ThingTracker<K extends string> {
  private tracks: Track<K>[] = []
  /** Things that stand in the room are remembered longer than things in a hand. */
  constructor(private readonly misses = MISSES) {}

  reset(): void {
    this.tracks = []
  }

  /** `area` is the part of the picture that was looked at. Null means all of it. */
  add(found: Found<K>[], area: ThingBox | null, now: number): Found<K>[] {
    const free = [...found].sort((a, b) => b.score - a.score)
    for (const t of this.tracks) {
      const i = free.findIndex((f) => f.kind === t.kind && near(f.box, t.box))
      if (i >= 0) {
        const f = free.splice(i, 1)[0]!
        const mix = (a: number, b: number) => a + (b - a) * NEW
        Object.assign(t, { score: mix(t.score, f.score), box: t.box.map((v, k) => mix(v, f.box[k]!)), looks: t.looks + 1, missed: 0, heldAt: f.held ? now : t.heldAt })
        continue
      }
      const [x, y] = [t.box[0] + t.box[2] / 2, t.box[1] + t.box[3] / 2]
      // What was outside the closer look is not gone.
      if (area && !(x > area[0] && x < area[0] + area[2] && y > area[1] && y < area[1] + area[3])) continue
      t.missed++
      if (this.misses === MISSES) t.score *= 0.8
    }
    this.tracks = this.tracks.filter((t) => t.missed < this.misses)
    for (const f of free) this.tracks.push({ ...f, looks: 1, missed: 0, heldAt: f.held ? now : -1e9 })
    const all = this.tracks.filter((t) => t.looks > 1 || t.score >= CLEAR).sort((a, b) => b.score - a.score)
    // Two names for one place: the one that was surer over time stays.
    const kept = all.filter((t, i) => !all.slice(0, i).some((o) => overlap(o.box, t.box) > 0.5))
    return kept.map(({ kind, score, box, heldAt }) => ({ kind, score, box, held: now - heldAt <= HELD_MS }))
  }
}
