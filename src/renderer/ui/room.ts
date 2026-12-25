import type { Room } from '../../shared/settings'

/**
 * The sound of a quiet place, computed here from noise and short tones. No recording, no licence, and nobody in it.
 * A bed that never repeats audibly, plus small single events at random moments.
 */
type Kind = Exclude<Room, 'off'>
const SECONDS = 23

function noise(ctx: BaseAudioContext, brown: boolean): AudioBuffer {
  const b = ctx.createBuffer(2, SECONDS * ctx.sampleRate, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c)
    let last = 0
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1
      last = (last + 0.02 * w) / 1.02
      d[i] = brown ? last * 3.5 : w * 0.5
    }
    // The end fades into the start, so the loop has no click.
    const n = ctx.sampleRate
    for (let i = 0; i < n; i++) d[i] = d[i]! * Math.sqrt(i / n) + d[d.length - n + i]! * Math.sqrt(1 - i / n)
  }
  return b
}
/** Filter, width and loudness of each layer, and how deeply and quickly it swells. */
const BEDS: Record<Kind, { brown: boolean; type: BiquadFilterType; hz: number; q: number; level: number; swell: number; rate: number }[]> = {
  library: [{ brown: true, type: 'lowpass', hz: 320, q: 0.3, level: 0.5, swell: 0.1, rate: 0.05 }, { brown: false, type: 'bandpass', hz: 2600, q: 0.4, level: 0.012, swell: 0.3, rate: 0.03 }],
  // Many voices far away are bands of noise that swell at the pace of speech.
  cafe: [{ brown: true, type: 'lowpass', hz: 260, q: 0.3, level: 0.35, swell: 0.1, rate: 0.04 }, { brown: false, type: 'bandpass', hz: 420, q: 1.6, level: 0.09, swell: 0.55, rate: 2.7 }, { brown: false, type: 'bandpass', hz: 780, q: 2, level: 0.05, swell: 0.6, rate: 3.6 }, { brown: false, type: 'bandpass', hz: 1500, q: 2.2, level: 0.02, swell: 0.6, rate: 4.4 }],
  rain: [{ brown: false, type: 'highpass', hz: 1100, q: 0.2, level: 0.05, swell: 0.15, rate: 0.07 }, { brown: true, type: 'lowpass', hz: 500, q: 0.2, level: 0.45, swell: 0.1, rate: 0.05 }]
}

export class RoomSound {
  private ctx: AudioContext | null = null
  private out: GainNode | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private now: Room = 'off'

  /** Fades to the wished room. "off" frees everything. */
  set(room: Room, volume: number): void {
    if (room !== this.now) {
      this.stop()
      this.now = room
      if (room !== 'off') this.start(room)
    }
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.6)
  }

  private start(kind: Kind): void {
    const ctx = (this.ctx = new AudioContext())
    void ctx.resume()
    this.out = build(ctx, kind)
    const again = () => {
      this.timer = setTimeout(() => {
        if (this.ctx === ctx) event(ctx, this.out!, kind)
        again()
      }, 4000 + Math.random() * 14_000)
    }
    if (kind !== 'rain') again()
  }
  private stop(): void {
    clearTimeout(this.timer)
    const { ctx, out } = this
    this.ctx = this.out = null
    if (!ctx || !out) return
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.25)
    setTimeout(() => void ctx.close(), 1200)
  }
}

export function build(ctx: BaseAudioContext, kind: Kind): GainNode {
  const out = ctx.createGain()
  out.gain.value = 0
  out.connect(ctx.destination)
  const beds = { true: noise(ctx, true), false: noise(ctx, false) }
  for (const l of BEDS[kind]) {
    const src = new AudioBufferSourceNode(ctx, { buffer: beds[`${l.brown}`], loop: true })
    const filter = new BiquadFilterNode(ctx, { type: l.type, frequency: l.hz, Q: l.q })
    const level = new GainNode(ctx, { gain: l.level })
    // Two swells that never line up sound less like a machine than one.
    for (const r of [l.rate, l.rate * 0.37]) {
      const lfo = new OscillatorNode(ctx, { frequency: r })
      lfo.connect(new GainNode(ctx, { gain: (l.level * l.swell) / 2 })).connect(level.gain)
      lfo.start()
    }
    src.connect(filter).connect(level).connect(out)
    src.start(0, Math.random() * SECONDS)
  }
  return out
}

/** A page that turns, or a cup that is put down. */
function event(ctx: AudioContext, out: AudioNode, kind: Kind): void {
  const at = ctx.currentTime + 0.05
  const side = new StereoPannerNode(ctx, { pan: Math.random() * 1.6 - 0.8 })
  const v = new GainNode(ctx, { gain: 0 })
  v.connect(side).connect(out)
  if (kind === 'library') {
    const b = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate)
    b.getChannelData(0).forEach((_, i, d) => (d[i] = Math.random() * 2 - 1))
    const src = new AudioBufferSourceNode(ctx, { buffer: b })
    const f = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 2200, Q: 0.7 })
    f.frequency.linearRampToValueAtTime(4200, at + 0.4)
    v.gain.setValueAtTime(0, at)
    v.gain.linearRampToValueAtTime(0.05, at + 0.12)
    v.gain.linearRampToValueAtTime(0.015, at + 0.25)
    v.gain.linearRampToValueAtTime(0.04, at + 0.33)
    v.gain.linearRampToValueAtTime(0, at + 0.48)
    src.connect(f).connect(v)
    src.start(at)
  } else for (const [i, hz] of [2100, 3370, 5200].entries()) {
    const o = new OscillatorNode(ctx, { frequency: hz * (0.94 + Math.random() * 0.12) })
    v.gain.setValueAtTime(0.02, at)
    v.gain.exponentialRampToValueAtTime(0.0001, at + 0.35)
    o.connect(new GainNode(ctx, { gain: 1 / (i + 1) })).connect(v)
    o.start(at)
    o.stop(at + 0.4)
  }
}
