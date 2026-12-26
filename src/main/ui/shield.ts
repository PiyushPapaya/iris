/** The parts of a window that hiding needs. */
export interface Shielded {
  setContentProtection(on: boolean): void
  isVisible(): boolean
  isDestroyed(): boolean
  on(event: 'show' | 'closed', f: () => void): unknown
}

/**
 * The one place that decides whether screenshots, recordings and shared screens see the windows of Iris.
 * Guard must never see them, whatever the user chose, so they are hidden for the moment of its own capture.
 */
export class Shield<W extends Shielded> {
  private readonly windows = new Set<W>()
  /** Captures by Guard that run right now. */
  private captures = 0

  constructor(
    /** `--allow-capture` wins over everything, also over Guard. */
    private readonly allowed: boolean,
    private readonly wanted: () => boolean,
    /** Asks Windows itself whether it leaves this window out. */
    private readonly hidden: (w: W) => boolean,
    /** Resolves when what is on the screen was drawn anew. */
    private readonly drawn: () => Promise<void>
  ) {}

  add(w: W): void {
    this.windows.add(w)
    w.on('closed', () => this.windows.delete(w))
    // Windows may forget it while a window is hidden.
    w.on('show', () => this.apply(w))
    this.apply(w)
  }
  sync(): void {
    for (const w of this.windows) this.apply(w)
  }
  private apply(w: W): void {
    if (!w.isDestroyed()) w.setContentProtection(!this.allowed && (this.captures > 0 || this.wanted()))
  }
  private confirm(): void {
    for (const w of this.windows) if (!w.isDestroyed() && w.isVisible() && !this.hidden(w)) throw new Error('Iris could not be hidden from its own capture')
  }

  /** Runs a capture that shows no window of Iris, or fails without one. */
  async without<T>(capture: () => Promise<T>): Promise<T> {
    if (this.allowed) return capture()
    this.captures++
    try {
      this.sync()
      this.confirm()
      await this.drawn()
      const shot = await capture()
      // A window that opened meanwhile must not have slipped in.
      this.confirm()
      return shot
    } finally {
      this.captures--
      this.sync()
    }
  }
}
