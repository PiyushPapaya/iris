/** The dot field: one set of dots that rearranges into every sign, digit and chart. Dots travel, they never fade over. */
export interface Pt { x: number; y: number; /** Brightness. */ a?: number; /** Size factor. */ r?: number; /** 1 = red. */ c?: number }
export const mix = (a: number, b: number, u: number) => a + (b - a) * u

interface Dot { x: number; y: number; vx: number; vy: number; a: number; r: number; c: number; to: number; lag: number }

const STIFF = 170
const DAMP = 26 // critical damping for this stiffness: arrives without bouncing
const RED = [255, 59, 48]

export class Dots {
  private dots: Dot[] = []
  private key: string | null = null
  private targets: Pt[] = []
  moving = false

  /** New positions. A new `key` means a new figure, so every dot picks the closest free place in it. */
  aim(key: string, pts: Pt[]): void {
    const fresh = key !== this.key || pts.length !== this.targets.length
    this.key = key
    this.targets = pts
    if (fresh) this.match(pts)
    this.moving = true
  }

  private match(pts: Pt[]): void {
    if (pts.length === 0) return
    if (this.dots.length === 0) {
      this.dots = pts.map((p, i) => ({ x: p.x, y: p.y, vx: 0, vy: 0, a: 0, r: p.r ?? 1, c: p.c ?? 0, to: i, lag: 0 }))
      return
    }
    // Missing dots split off from existing ones.
    for (let i = 0; this.dots.length < pts.length; i++) this.dots.push({ ...this.dots[i]! })
    const free = new Set(this.dots.keys())
    const near = (p: Pt) => {
      let best = -1
      let d = Infinity
      for (const i of free) {
        const o = this.dots[i]!
        const e = (o.x - p.x) ** 2 + (o.y - p.y) ** 2
        if (e < d) {
          d = e
          best = i
        }
      }
      return [best, d] as const
    }
    // Places that already hold a dot keep it; the others are served in random order, which spreads the paths.
    const rest: number[] = []
    pts.forEach((p, t) => {
      const [i, d] = near(p)
      if (i >= 0 && d < 0.05) {
        this.dots[i]!.to = t
        free.delete(i)
      } else rest.push(t)
    })
    rest.sort((a, b) => ((a * 7919) % 101) - ((b * 7919) % 101))
    for (const t of rest) {
      const [i] = near(pts[t]!)
      if (i < 0) break
      const o = this.dots[i]!
      o.to = t
      o.lag = ((t * 37) % 11) * 5
      free.delete(i)
    }
    // Spare dots slip under a neighbour instead of vanishing.
    for (const i of free) {
      const o = this.dots[i]!
      let best = 0
      let d = Infinity
      pts.forEach((p, t) => {
        const e = (o.x - p.x) ** 2 + (o.y - p.y) ** 2
        if (e < d) {
          d = e
          best = t
        }
      })
      o.to = best
    }
  }

  step(dt: number, snap: boolean): void {
    let moving = false
    for (const o of this.dots) {
      const p = this.targets[o.to]
      if (!p) continue
      const a = p.a ?? 1
      if (snap) {
        Object.assign(o, { x: p.x, y: p.y, vx: 0, vy: 0, a, r: p.r ?? 1, c: p.c ?? 0 })
        continue
      }
      const k = 1 - Math.exp(-dt * 14)
      o.a += (a - o.a) * k
      o.r += ((p.r ?? 1) - o.r) * k
      o.c += ((p.c ?? 0) - o.c) * k
      if (o.lag > 0) {
        o.lag -= dt * 1000
        moving = true
        continue
      }
      for (let left = dt; left > 0; left -= 0.008) {
        const h = Math.min(left, 0.008)
        o.vx += ((p.x - o.x) * STIFF - o.vx * DAMP) * h
        o.vy += ((p.y - o.y) * STIFF - o.vy * DAMP) * h
        o.x += o.vx * h
        o.y += o.vy * h
      }
      if (Math.abs(o.x - p.x) + Math.abs(o.y - p.y) + Math.abs(o.vx) * 0.02 + Math.abs(o.vy) * 0.02 + Math.abs(a - o.a) > 0.02) moving = true
    }
    this.moving = moving
  }

  draw(g: CanvasRenderingContext2D, cx: number, cy: number, pitch: number, radius: number): void {
    // Dots sharing a place are drawn once, so stacked dots are no brighter than single ones.
    const seen = new Set<string>()
    for (const o of this.dots) {
      const k = `${Math.round(o.x * 8)},${Math.round(o.y * 8)}`
      if (seen.has(k)) continue
      seen.add(k)
      const a = Math.min(1, o.a)
      if (a < 0.01) continue
      const c = (i: number) => Math.round(mix(255, RED[i]!, o.c))
      g.fillStyle = `rgba(${c(0)},${c(1)},${c(2)},${a})`
      g.beginPath()
      g.arc(cx + o.x * pitch, cy + o.y * pitch, radius * o.r, 0, 6.2832)
      g.fill()
    }
  }
}
