/** Most of what the camera window can take from picture to picture before anything here is a pause and not a pace. */
const SLOWEST = 200

/**
 * How far apart the pictures of the hand usually are. A limit in milliseconds that means "in the next picture" has to grow
 * with that, or it never holds at a low rate. At a good rate every limit stays as it was.
 */
export function limitAt(ms: number, times: readonly number[]): number {
  const gaps = times.slice(-6).flatMap((t, i, all) => (i > 0 && t - all[i - 1]! < 2 * SLOWEST ? [t - all[i - 1]!] : [])).sort((a, b) => a - b)
  // One late picture is no pace.
  return gaps.length < 3 ? ms : Math.max(ms, Math.min(SLOWEST, gaps[gaps.length >> 1]!) * 2.2)
}

export class Pace {
  private times: number[] = []
  see(t: number): void {
    if (t !== this.times.at(-1)) this.times = [...this.times.slice(-5), t]
  }
  limit(ms: number): number {
    return limitAt(ms, this.times)
  }
}
