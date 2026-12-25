import { join } from '../../engine/segments'

/**
 * Windows' and Chromium's own cleaning is off: on ten real speakers it raised the wrong words from 7 to 12 %.
 * The last syllable is often still spoken when the key goes up.
 */
const TAIL_MS = 300
/** Hands the sound of one dictation on while it is spoken, at 16 kHz. Nothing is kept. */
let stream: MediaStream | null = null
let source: MediaStreamAudioSourceNode | null = null
let tap: AudioWorkletNode | null = null
let chunks: Float32Array[] = []
let error: string | null = null
let current = 0
/** Opening and closing happen strictly one after the other, however fast the keys are. */
let turn: Promise<void> = Promise.resolve()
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

async function start(deviceId: string, id: number): Promise<void> {
  close()
  current = id
  chunks = []
  error = null
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { ...(deviceId ? { deviceId: { ideal: deviceId } } : {}), echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
    const ctx = await engine
    tap = new AudioWorkletNode(ctx, 'tap')
    let n = 0
    let peak = 0
    let total = 0
    tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (total < MAX) chunks.push(e.data)
      total += e.data.length
      // The first one says that the microphone is open.
      if (chunks.length >= 25 || total === e.data.length) flush()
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

function close(): void {
  stream?.getTracks().forEach((t) => t.stop())
  source?.disconnect()
  if (tap) tap.port.onmessage = null
  stream = source = tap = null
}
async function stop(id: number): Promise<void> {
  if (id !== current) return
  if (!error) await new Promise((r) => setTimeout(r, TAIL_MS))
  close()
  await (await engine).suspend()
  flush()
  current = 0
  void window.iris.call('audio.level', 0)
  await window.iris.call('audio.end', { id, error })
}
function flush(): void {
  if (chunks.length > 0) void window.iris.call('audio.chunk', { id: current, pcm: join(chunks) })
  chunks = []
}

export function record(r: { on: boolean; id: number; deviceId: string }): void {
  turn = turn.then(() => (r.on ? start(r.deviceId, r.id) : stop(r.id)))
}
