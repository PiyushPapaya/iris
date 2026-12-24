export const RATE = 16_000
const FRAME = 480
/** Shorter pieces cost accuracy, because the model hears less around each word. */
const SHORTEST = RATE * 6
const LONGEST = RATE * 25
const PAUSE = Math.round((0.6 * RATE) / FRAME)

/**
 * Cuts speech at pauses while it is still coming in. What is finished can be written down
 * right away, so only the last piece is left when the key is let go.
 */
export class Segments {
  private parts: Float32Array[] = []
  private length = 0
  private rest = new Float32Array(0)
  /** Loudness of every frame of the current piece. */
  private loud: number[] = []

  push(pcm: Float32Array): Float32Array[] {
    this.parts.push(pcm)
    this.length += pcm.length
    const all = join([this.rest, pcm])
    const n = Math.floor(all.length / FRAME)
    for (let i = 0; i < n; i++) {
      let s = 0
      for (let k = i * FRAME; k < (i + 1) * FRAME; k++) s += all[k]! * all[k]!
      this.loud.push(Math.sqrt(s / FRAME))
    }
    this.rest = all.slice(n * FRAME)
    const out: Float32Array[] = []
    for (let at = this.cut(); at !== null; at = this.cut()) {
      const whole = join(this.parts)
      out.push(whole.slice(0, at * FRAME))
      this.parts = [whole.slice(at * FRAME)]
      this.length -= at * FRAME
      this.loud = this.loud.slice(at)
    }
    return out
  }
  end(): Float32Array {
    const all = join(this.parts)
    this.parts = []
    this.length = 0
    this.rest = new Float32Array(0)
    this.loud = []
    return all
  }

  /** The frame to cut at: the middle of a pause, or the quietest moment if nobody ever pauses. */
  private cut(): number | null {
    if (this.length < SHORTEST) return null
    // Whispering is quiet, so silence is measured against the voice itself.
    const sorted = [...this.loud].sort((a, b) => a - b)
    const quiet = sorted[Math.floor(sorted.length * 0.9)]! * 0.15
    let run = 0
    for (let i = 0; i < this.loud.length; i++) {
      run = this.loud[i]! < quiet ? run + 1 : 0
      const middle = i - Math.floor(PAUSE / 2)
      if (run >= PAUSE && middle * FRAME >= SHORTEST) return middle
    }
    if (this.length < LONGEST) return null
    const from = Math.floor(SHORTEST / FRAME)
    const tail = this.loud.slice(from)
    return from + tail.indexOf(Math.min(...tail))
  }
}

export function join(parts: Float32Array[]): Float32Array<ArrayBuffer> {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
