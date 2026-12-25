/** Head pitch in radians, positive is down. Looking at a phone in the lap bends the head further than any display does. */
const DOWN = 0.4
/** Enough when something phone-like is in the picture as well. */
const DOWN_WITH_PHONE = 0.25
const START = -0.1
/** Place of the head pitch in the gaze features. */
export const PITCH = 9
/** Weaker than a detection, but a hint next to a bent head. */
export const PHONE_LIKE = 0.25
const KEEP = 60
const LEARN_MS = 1000

/** Learns how the head is held while working, and says when it is bent far below that. */
export class Posture {
  private usual: number[] = []
  private learned = 0

  /** Typing and the mouse prove that the person looks at a display. */
  learn(pitch: number, now: number): void {
    if (now - this.learned < LEARN_MS) return
    this.learned = now
    this.usual = [...this.usual, pitch].slice(-KEEP)
  }
  get normal(): number {
    if (this.usual.length < 5) return START
    return [...this.usual].sort((a, b) => a - b)[Math.floor(this.usual.length / 2)]!
  }
  down(pitch: number, phoneLike: boolean): boolean {
    return pitch - this.normal > (phoneLike ? DOWN_WITH_PHONE : DOWN)
  }
}
