import type { SoundName } from '../../shared/state'

let audio: AudioContext | null = null
/** Up for start, down for the end, one short tick for the next try: understandable without looking. */
export function beep(kind: 'start' | 'cue' | 'end'): void {
  audio ??= new AudioContext()
  const notes = { start: [523, 784], cue: [660], end: [784, 523, 392] }[kind]
  notes.forEach((hz, i) => {
    const at = audio!.currentTime + i * 0.13
    const o = audio!.createOscillator()
    const v = audio!.createGain()
    o.frequency.value = hz
    v.gain.setValueAtTime(0.0001, at)
    v.gain.exponentialRampToValueAtTime(0.25, at + 0.01)
    v.gain.exponentialRampToValueAtTime(0.0001, at + 0.12)
    o.connect(v).connect(audio!.destination)
    o.start(at)
    o.stop(at + 0.13)
  })
}

/** Guard's three sounds. They rise in weight with the step: a soft touch, two notes, a low chord. */
const CUES: Record<SoundName, { notes: number[]; gap: number; long: number; level: number }> = {
  nudge: { notes: [587], gap: 0, long: 0.5, level: 0.12 },
  dim: { notes: [587, 440], gap: 0.2, long: 0.6, level: 0.22 },
  block: { notes: [196, 247, 294], gap: 0.05, long: 1.1, level: 0.3 }
}
export function cue(name: SoundName, volume: number): void {
  audio ??= new AudioContext()
  void audio.resume()
  const c = CUES[name]
  c.notes.forEach((hz, i) => {
    const at = audio!.currentTime + 0.02 + i * c.gap
    const o = audio!.createOscillator()
    const v = audio!.createGain()
    o.type = 'triangle'
    o.frequency.value = hz
    v.gain.setValueAtTime(0.0001, at)
    v.gain.exponentialRampToValueAtTime(Math.max(0.0002, c.level * volume), at + 0.03)
    v.gain.exponentialRampToValueAtTime(0.0001, at + c.long)
    o.connect(v).connect(audio!.destination)
    o.start(at)
    o.stop(at + c.long + 0.05)
  })
}
