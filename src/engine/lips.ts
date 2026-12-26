/** Silent commands: dynamic time warping over lip shapes, nearest neighbours, and a strict "not sure". */

export type LipSequence = number[][]
export interface LipTemplate { command: string; frames: LipSequence }

const MIN_FRAMES = 6

/** Cuts the still parts at both ends and removes the resting mouth shape, so posture does not matter. */
export function prepare(raw: LipSequence): LipSequence | null {
  if (raw.length < MIN_FRAMES) return null
  const step = raw.map((r, i) => (i === 0 ? 0 : Math.sqrt(r.reduce((s, v, k) => s + (v - raw[i - 1]![k]!) ** 2, 0))))
  const peak = Math.max(...step)
  if (peak < 0.02) return null
  const moving = step.map((v) => v > peak * 0.18)
  const a = Math.max(0, moving.indexOf(true) - 2)
  const b = Math.min(raw.length, moving.lastIndexOf(true) + 3)
  const cut = raw.slice(a, b)
  if (cut.length < MIN_FRAMES) return null
  const mean = cut[0]!.map((_, k) => cut.reduce((s, r) => s + r[k]!, 0) / cut.length)
  return cut.map((r) => r.map((v, k) => v - mean[k]!))
}

/** Path-length normalised DTW with a Sakoe-Chiba band. */
export function dtw(a: LipSequence, b: LipSequence): number {
  const n = a.length
  const m = b.length
  const band = Math.max(Math.abs(n - m), Math.ceil(Math.max(n, m) * 0.25))
  let prev = new Float64Array(m + 1).fill(Infinity)
  prev[0] = 0
  for (let i = 1; i <= n; i++) {
    const cur = new Float64Array(m + 1).fill(Infinity)
    for (let j = Math.max(1, i - band); j <= Math.min(m, i + band); j++) {
      let d = 0
      const x = a[i - 1]!
      const y = b[j - 1]!
      for (let k = 0; k < x.length; k++) d += (x[k]! - y[k]!) ** 2
      cur[j] = Math.sqrt(d) + Math.min(prev[j]!, cur[j - 1]!, prev[j - 1]!)
    }
    prev = cur
  }
  return prev[m]! / (n + m)
}

export interface Match { command: string; distance: number; /** 0 to 1, how clearly it beats the runner-up. */ margin: number }

const nearest = (ds: number[]) => {
  const s = [...ds].sort((a, b) => a - b).slice(0, 3)
  return s.reduce((x, y) => x + y, 0) / s.length
}

export class LipRecognizer {
  private byCommand = new Map<string, LipSequence[]>()
  /** Largest distance a real repetition of a command shows, plus some room. */
  private limit = new Map<string, number>()

  constructor(templates: LipTemplate[]) {
    for (const t of templates) this.byCommand.set(t.command, [...(this.byCommand.get(t.command) ?? []), t.frames])
    for (const [c, list] of this.byCommand) {
      if (list.length < 3) {
        this.byCommand.delete(c)
        continue
      }
      const intra = list.map((f, i) => nearest(list.filter((_, j) => j !== i).map((g) => dtw(f, g))))
      this.limit.set(c, Math.max(...intra) * 1.3)
    }
  }

  get commands(): string[] {
    return [...this.byCommand.keys()]
  }

  private rank(frames: LipSequence, skip?: LipSequence): { command: string; distance: number }[] {
    return [...this.byCommand].map(([command, list]) => ({ command, distance: nearest(list.filter((l) => l !== skip).map((l) => dtw(frames, l))) })).sort((a, b) => a.distance - b.distance)
  }

  /** Best guess without the certainty checks, for the live preview. */
  best(raw: LipSequence): Match | null {
    const frames = prepare(raw)
    return frames ? this.toMatch(this.rank(frames)) : null
  }

  /** The likeliest commands so far with their share, for the live view. */
  guesses(raw: LipSequence, n = 3): { command: string; share: number }[] {
    const frames = prepare(raw)
    if (!frames) return []
    const all = this.rank(frames)
    const low = Math.max(all[0]?.distance ?? 1, 1e-9)
    // Half as far away again counts for almost nothing: the runner-up has to be 12 % further for a clear answer.
    const weight = all.map((x) => Math.exp((1 - x.distance / low) * 10))
    const sum = weight.reduce((a, b) => a + b, 0)
    return all.slice(0, n).map((x, i) => ({ command: x.command, share: weight[i]! / sum }))
  }

  private toMatch(r: { command: string; distance: number }[]): Match | null {
    const first = r[0]
    if (!first) return null
    const second = r[1]
    return { ...first, margin: second ? 1 - first.distance / Math.max(second.distance, 1e-9) : 1 }
  }

  private accept(m: Match | null): Match | null {
    if (!m || m.distance > this.limit.get(m.command)! || m.margin < 0.12) return null
    return m
  }

  /** Null means "Didn't catch that". */
  recognize(raw: LipSequence): Match | null {
    return this.accept(this.best(raw))
  }

  /** Leave-one-out test: every stored repetition is judged by all the others. */
  evaluate(): { command: string; accuracy: number; confusedWith: string | null }[] {
    return [...this.byCommand].map(([command, list]) => {
      let ok = 0
      const wrong = new Map<string, number>()
      for (const f of list) {
        const m = this.toMatch(this.rank(f, f))
        if (this.accept(m)?.command === command) ok++
        else if (m && m.command !== command) wrong.set(m.command, (wrong.get(m.command) ?? 0) + 1)
      }
      const worst = [...wrong].sort((a, b) => b[1] - a[1])[0]
      return { command, accuracy: ok / list.length, confusedWith: worst?.[0] ?? null }
    })
  }

  /** Pairs of which at least one take really looked more like the other command. */
  similarPairs(): [string, string][] {
    const out = new Map<string, [string, string]>()
    for (const { command, confusedWith } of this.evaluate()) if (confusedWith) {
      const pair = [command, confusedWith].sort() as [string, string]
      out.set(pair.join('|'), pair)
    }
    return [...out.values()]
  }
}
