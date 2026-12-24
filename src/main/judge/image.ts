/** Helpers on raw BGRA pixels. Everything stays in memory. */

/** 256 bit difference hash of a 17x16 image: small changes flip few bits. */
export function diffHash(bgra: Uint8Array): Uint8Array {
  const g = (i: number) => bgra[i * 4]! * 0.11 + bgra[i * 4 + 1]! * 0.59 + bgra[i * 4 + 2]! * 0.3
  const out = new Uint8Array(256)
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) out[y * 16 + x] = g(y * 17 + x) > g(y * 17 + x + 1) + 2 ? 1 : 0
  return out
}
export const hashDistance = (a: Uint8Array, b: Uint8Array) => a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0)
export const SAME_SCREEN = 6

/** Share of pixels that are pure black. Protected video is captured as a black area. */
export function blackShare(bgra: Uint8Array): number {
  let n = 0
  for (let i = 0; i < bgra.length; i += 4) if (bgra[i]! < 3 && bgra[i + 1]! < 3 && bgra[i + 2]! < 3) n++
  return n / (bgra.length / 4)
}

export function toRgba(bgra: Uint8Array): Uint8Array {
  const out = new Uint8Array(bgra)
  for (let i = 0; i < out.length; i += 4) {
    out[i] = bgra[i + 2]!
    out[i + 2] = bgra[i]!
  }
  return out
}

interface Picture { data: Uint8Array; width: number; height: number }

/** Puts all displays below each other. The models are only reliable with one picture. */
export function stack(shots: Picture[]): Picture {
  if (shots.length === 1) return shots[0]!
  const width = Math.max(...shots.map((s) => s.width))
  const data = new Uint8Array(width * shots.reduce((n, s) => n + s.height, 0) * 4)
  let row = 0
  for (const s of shots) for (let y = 0; y < s.height; y++) data.set(s.data.subarray(y * s.width * 4, (y + 1) * s.width * 4), row++ * width * 4)
  return { data, width, height: row }
}
