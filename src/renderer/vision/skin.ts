import type { HandPoints } from '../../shared/signals'

/**
 * Draws a closed surface around the 21 joints, only for the eye: round fingers with light from above, calculated from the
 * joints. No network, no measured skin. Nothing in Iris decides by it.
 */
type XY = [x: number, y: number]
type Pen = OffscreenCanvasRenderingContext2D
/** Joints of each finger, and how thick it is there, in hand sizes. */
const FINGERS: [joints: number[], thick: number[]][] = [
  [[1, 2, 3, 4], [0.16, 0.135, 0.11, 0.085]],
  [[5, 6, 7, 8], [0.12, 0.1, 0.09, 0.072]],
  [[9, 10, 11, 12], [0.12, 0.102, 0.092, 0.074]],
  [[13, 14, 15, 16], [0.115, 0.096, 0.086, 0.07]],
  [[17, 18, 19, 20], [0.105, 0.084, 0.074, 0.062]]
]
const PALM = [0, 1, 5, 9, 13, 17]
/** From the edge of a finger to where the light falls: share of its thickness and grey. */
const SHADES: [share: number, grey: number][] = [[1, 58], [0.88, 106], [0.7, 152], [0.48, 194], [0.24, 228]]
const STEPS = 4

/** A smooth curve through the joints, with the thickness at every point. */
function curve(p: XY[], thick: number[]): { at: XY; r: number }[] {
  const out: { at: XY; r: number }[] = []
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, d] = [p[Math.max(0, i - 1)]!, p[i]!, p[i + 1]!, p[Math.min(p.length - 1, i + 2)]!]
    for (let k = 0; k < STEPS + Number(i === p.length - 2); k++) {
      const u = k / STEPS
      const mix = (j: 0 | 1) => 0.5 * (2 * b[j] + (c[j] - a[j]) * u + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * u * u + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * u * u * u)
      out.push({ at: [mix(0), mix(1)], r: thick[i]! + (thick[i + 1]! - thick[i]!) * u })
    }
  }
  return out
}

function tube(g: Pen, line: { at: XY; r: number }[], size: number): void {
  for (const [share, grey] of SHADES) {
    g.fillStyle = `rgb(${grey},${grey},${grey + 3})`
    g.beginPath()
    line.forEach(({ at: [x, y], r }, i) => {
      // The light comes from above, so the bright part lies a little higher.
      const [cx, cy, w] = [x - r * size * (1 - share) * 0.25, y - r * size * (1 - share) * 0.45, r * size * share]
      const next = line[i + 1]
      g.moveTo(cx + w, cy)
      g.arc(cx, cy, w, 0, 7)
      if (!next) return
      const w2 = next.r * size * share
      const [nx, ny] = [next.at[0] - next.r * size * (1 - share) * 0.25, next.at[1] - next.r * size * (1 - share) * 0.45]
      const l = Math.hypot(nx - cx, ny - cy) || 1
      const [sx, sy] = [-(ny - cy) / l, (nx - cx) / l]
      // Always the same way round, or overlapping pieces would cut holes into each other.
      g.moveTo(cx + sx * w, cy + sy * w)
      g.lineTo(cx - sx * w, cy - sy * w)
      g.lineTo(nx - sx * w2, ny - sy * w2)
      g.lineTo(nx + sx * w2, ny + sy * w2)
    })
    g.fill()
  }
}

let layer: Pen | null = null
/** `H` is the height of the picture in pixels, and `strength` how clearly the hand was seen. */
export function drawHand(to: CanvasRenderingContext2D, hand: HandPoints, H: number, strength: number): void {
  const { width, height } = to.canvas
  layer ??= new OffscreenCanvas(width, height).getContext('2d')!
  if (layer.canvas.width !== width || layer.canvas.height !== height) Object.assign(layer.canvas, { width, height })
  const g = layer
  g.clearRect(0, 0, width, height)
  g.lineJoin = 'round'
  const at = (i: number): XY => [hand[i]![0] * H, hand[i]![1] * H]
  const far = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])
  const size = Math.max(far(at(0), at(9)), far(at(5), at(17)) * 1.25, 1)

  const palm = () => {
    const mid = PALM.map(at).reduce<XY>((m, p) => [m[0] + p[0] / PALM.length, m[1] + p[1] / PALM.length], [0, 0])
    for (const [share, grey] of SHADES) {
      const k = 0.45 + share * 0.55
      const p = PALM.map(at).map(([x, y]): XY => [mid[0] + (x - mid[0]) * k, mid[1] + (y - mid[1]) * k - size * (1 - share) * 0.05])
      g.beginPath()
      p.forEach((q, i) => {
        const [prev, next] = [p.at(i - 1)!, p[(i + 1) % p.length]!]
        const [a, b]: [XY, XY] = [[(prev[0] + q[0]) / 2, (prev[1] + q[1]) / 2], [(q[0] + next[0]) / 2, (q[1] + next[1]) / 2]]
        if (i === 0) g.moveTo(...a)
        g.quadraticCurveTo(...q, ...b)
      })
      g.closePath()
      g.fillStyle = g.strokeStyle = `rgb(${grey - 6},${grey - 6},${grey - 3})`
      g.lineWidth = size * 0.26 * share
      g.fill()
      g.stroke()
    }
  }
  // What is further away is drawn first. A finger in front of the palm covers it.
  const depth = (joints: number[]) => joints.reduce((n, j) => n + hand[j]![2], 0) / joints.length
  const parts = [{ z: depth(PALM), draw: palm }, ...FINGERS.map(([joints, thick]) => ({ z: depth(joints.slice(1)) + 0.01, draw: () => tube(g, curve(joints.map(at), thick), size) }))]
  parts.sort((a, b) => b.z - a.z).forEach((p) => p.draw())
  to.save()
  to.globalAlpha = 0.25 + 0.6 * Math.max(0, Math.min(1, strength))
  to.drawImage(g.canvas, 0, 0)
  to.restore()
}
