import { mix } from './dots'
import type { Pt } from './dots'

/** Glyphs as dots. Coordinates are grid cells around the centre, so the same glyph works at every size. */

function bitmap(rows: string[]): Pt[] {
  const w = rows[0]!.length
  return rows.flatMap((r, y) => [...r].flatMap((c, x) => (c === '.' ? [] : [{ x: x - (w - 1) / 2, y: y - (rows.length - 1) / 2, a: c === 'o' ? 0.4 : 1 }])))
}

const EYE = bitmap([
  '.....#####.....',
  '...##.....##...',
  '.##.........##.',
  '#.............#',
  '.##.........##.',
  '...##.....##...',
  '.....#####.....'
])
const IRIS = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]

/** `look` moves the iris, -1 to 1 in both directions. */
export const eye = (look = { x: 0, y: 0 }): Pt[] => [...EYE, ...IRIS.map(([x, y]) => ({ x: x! + look.x * 3.4, y: y! + look.y * 1.1, a: 1 }))]

export const shield = (): Pt[] => bitmap([
  '#########',
  '#.......#',
  '#.......#',
  '#...#...#',
  '#...#...#',
  '#...#...#',
  '.#.....#.',
  '..#...#..',
  '...###...'
])

const FINGERS: [base: [number, number], tip: [number, number], n: number][] = [
  [[-2.4, 0.6], [-3.4, -4.6], 5],
  [[-0.8, 0.2], [-1.1, -5.8], 6],
  [[0.8, 0.4], [1.2, -5.2], 5],
  [[2.3, 1.1], [3.4, -3.4], 4]
]
/** An open hand whose thumb and index finger close with `pinch`, 0 to 1. */
export function hand(pinch = 0): Pt[] {
  // Centred between thumb and little finger.
  const meet = { x: -5, y: -1.9 }
  const out: Pt[] = []
  FINGERS.forEach(([b, t, n], f) => {
    const tip = f === 0 ? { x: mix(t[0], meet.x, pinch), y: mix(t[1], meet.y, pinch) } : { x: mix(t[0], b[0] + (t[0] - b[0]) * 0.8, pinch), y: mix(t[1], b[1] + (t[1] - b[1]) * 0.72, pinch) }
    const bend = f === 0 ? pinch * 1.9 : 0
    for (let i = 1; i <= n; i++) {
      const u = i / n
      const arc = Math.sin(u * Math.PI) * bend
      out.push({ x: mix(b[0], tip.x, u) - arc * 0.2, y: mix(b[1], tip.y, u) - arc, a: 1 })
    }
  })
  for (let i = 0; i <= 4; i++) {
    const u = i / 4
    out.push({ x: mix(-2.2, mix(-6.2, meet.x, pinch), u), y: mix(4.2, mix(0.2, meet.y + 0.9, pinch), u), a: 1 })
  }
  for (let y = 0; y < 3; y++) for (let x = 0; x < 4; x++) out.push({ x: -2 + x * 1.4, y: 2 + y * 1.4, a: 1 })
  return out.map((p) => ({ ...p, x: p.x + 1.4 }))
}

/** `open` parts the lips, 0 to 1. */
export function lips(open = 0): Pt[] {
  const out: Pt[] = []
  for (let i = -6; i <= 6; i++) {
    const u = i / 6
    const e = 1 - u * u
    out.push({ x: i, y: -1.9 * Math.sqrt(e) - (Math.abs(i) === 2 ? 0.7 : i === 0 ? -0.1 : 0) - open * e * 1.2, a: 1 })
    if (Math.abs(i) < 6) out.push({ x: i, y: 2.5 * Math.sqrt(e) + open * e * 1.6, a: 1 })
    if (Math.abs(i) < 5) {
      out.push({ x: i, y: -open * e * 1.3, a: 0.55 })
      out.push({ x: i, y: open * e * 1.5, a: 0.55 })
    }
  }
  return out
}

/** Voice or mouth movement: columns of dots that open around the middle line. */
export function wave(level: number, t: number, columns = 15): Pt[] {
  const out: Pt[] = []
  for (let c = 0; c < columns; c++) {
    const env = Math.sin(((c + 0.5) / columns) * Math.PI)
    const h = level * env * (0.55 + 0.45 * Math.sin(t / 90 + c * 1.7) * Math.cos(t / 210 + c * 0.6)) * 5
    for (const k of [-1, 0, 1]) out.push({ x: c - (columns - 1) / 2, y: k * Math.min(3.4, h), a: k === 0 ? 1 : Math.min(1, 0.25 + h / 2) })
  }
  return out
}

/** A turning ring, for loading. */
export function ring(t: number, n = 24, r = 5): Pt[] {
  return Array.from({ length: n }, (_, i) => {
    const u = i / n
    const lead = (((u - t / 1400) % 1) + 1) % 1
    return { x: Math.cos(u * 2 * Math.PI) * r, y: Math.sin(u * 2 * Math.PI) * r, a: 0.15 + 0.85 * lead ** 2 }
  })
}

/** Drawing together while a calibration dot is looked at. */
export const focus = (p: number, n = 28): Pt[] =>
  Array.from({ length: n }, (_, i) => {
    const u = (i / n) * 2 * Math.PI
    const layer = i % 2 ? 1 : 0.62
    const r = 1 + (1 - p) * 8 * layer
    return { x: Math.cos(u) * r, y: Math.sin(u) * r, a: 0.4 + p * 0.6 }
  }).concat({ x: 0, y: 0, a: 1 })

const FONT: Record<string, string[]> = {
  '0': ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '...#.', '..#..', '..#..', '..#..'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  ':': ['.', '.', '#', '.', '#', '.', '.']
}
export const textWidth = (s: string) => [...s].reduce((w, c) => w + (FONT[c]?.[0]?.length ?? 3) + 1, -1)
export function digits(s: string): Pt[] {
  const out: Pt[] = []
  let x = -(textWidth(s) - 1) / 2
  for (const c of s) {
    const g = FONT[c]
    if (g) g.forEach((row, y) => [...row].forEach((p, i) => p === '#' && out.push({ x: x + i, y: y - 3, a: 1 })))
    x += (g?.[0]?.length ?? 3) + 1
  }
  return out
}
