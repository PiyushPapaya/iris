import { join } from '../../engine/segments'

/** Hands the sound of one dictation on while it is spoken, at 16 kHz. Nothing is kept. */
let stream: MediaStream | null = null
let source: MediaStreamAudioSourceNode | null = null
let tap: AudioWorkletNode | null = null
let chunks: Float32Array[] = []
let error: string | null = null
let starting: Promise<void> | null = null
const MAX = 16_000 * 300

const WORKLET = `registerProcessor('tap', class extends AudioWorkletProcessor {
  process(i) { if (i[0][0]) this.port.postMessage(i[0][0].slice()); return true }
})`

/** The sound engine is ready before it is needed, because the first word is spoken right after the key press. The microphone itself opens only then. */
const engine = (async () => {
  const ctx = new AudioContext({ sampleRate: 16_000 })
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
  await ctx.audioWorklet.addModule(url)
  URL.revokeObjectURL(url)
  await ctx.suspend()
  return ctx
})()

async function start(deviceId: string): Promise<void> {
  chunks = []
  error = null
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { ...(deviceId ? { deviceId: { ideal: deviceId } } : {}), echoCancellation: false, noiseSuppression: true, autoGainControl: true } })
    const ctx = await engine
    tap = new AudioWorkletNode(ctx, 'tap')
    let n = 0
    let peak = 0
    let total = 0
    tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (total < MAX) chunks.push(e.data)
      total += e.data.length
      if (chunks.length >= 25) flush()
      for (const v of e.data) peak = Math.max(peak, Math.abs(v))
      if (++n % 6 === 0) {
        void window.iris.call('audio.level', Math.min(1, Math.sqrt(peak) * 1.4))
        peak = 0
      }
    }
    source = ctx.createMediaStreamSource(stream)
    source.connect(tap)
    await ctx.resume()
  } catch (e) {
    error = e instanceof DOMException && e.name === 'NotAllowedError' ? 'Microphone access is blocked in Windows' : 'No microphone available'
  }
}

async function stop(): Promise<void> {
  await starting
  stream?.getTracks().forEach((t) => t.stop())
  source?.disconnect()
  await (await engine).suspend()
  stream = source = tap = null
  flush()
  void window.iris.call('audio.level', 0)
  await window.iris.call('audio.end', { error })
}
function flush(): void {
  if (chunks.length > 0) void window.iris.call('audio.chunk', join(chunks))
  chunks = []
}

export function record(r: { on: boolean; deviceId: string }): void {
  if (r.on) starting = start(r.deviceId)
  else void stop()
}
