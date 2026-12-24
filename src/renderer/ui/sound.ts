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
