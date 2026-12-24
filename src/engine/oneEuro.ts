/** One Euro filter (Casiez et al. 2012): smooth when slow, responsive when fast. */
export class OneEuro {
  private x: number | null = null
  private dx = 0
  private t = 0
  constructor(
    private readonly minCutoff = 1,
    private readonly beta = 0.02,
    private readonly dCutoff = 1
  ) {}

  reset(): void {
    this.x = null
    this.dx = 0
  }

  filter(value: number, tMs: number): number {
    if (this.x === null) {
      this.x = value
      this.t = tMs
      return value
    }
    const dt = Math.max((tMs - this.t) / 1000, 1e-3)
    this.t = tMs
    this.dx += alpha(this.dCutoff, dt) * ((value - this.x) / dt - this.dx)
    this.x += alpha(this.minCutoff + this.beta * Math.abs(this.dx), dt) * (value - this.x)
    return this.x
  }
}

function alpha(cutoff: number, dt: number): number {
  const tau = 1 / (2 * Math.PI * cutoff)
  return 1 / (1 + tau / dt)
}
