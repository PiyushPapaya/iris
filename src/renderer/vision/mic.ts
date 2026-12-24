/** Records one dictation into memory at 16 kHz. */
let ctx: AudioContext | null = null
let stream: MediaStream | null = null
let chunks: Float32Array[] = []
let error: string | null = null
let starting: Promise<void> | null = null
const MAX = 16_000 * 120

const WORKLET = `registerProcessor('tap', class extends AudioWorkletProcessor {
  process(i) { if (i[0][0]) this.port.postMessage(i[0][0].slice()); return true }
})`

async function start(deviceId: string): Promise<void> {
  chunks = []
  error = null
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { ...(deviceId ? { deviceId: { ideal: deviceId } } : {}), echoCancellation: false, noiseSuppression: true, autoGainControl: true } })
    ctx = new AudioContext({ sampleRate: 16_000 })
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
    await ctx.audioWorklet.addModule(url)
    URL.revokeObjectURL(url)
    const tap = new AudioWorkletNode(ctx, 'tap')
    let n = 0
    let peak = 0
    let total = 0
    tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (total < MAX) chunks.push(e.data)
      total += e.data.length
      for (const v of e.data) peak = Math.max(peak, Math.abs(v))
      if (++n % 6 === 0) {
        void window.iris.call('audio.level', Math.min(1, Math.sqrt(peak) * 1.4))
        peak = 0
      }
    }
    ctx.createMediaStreamSource(stream).connect(tap)
  } catch (e) {
    error = e instanceof DOMException && e.name === 'NotAllowedError' ? 'Microphone access is blocked in Windows' : 'No microphone available'
  }
}

async function stop(): Promise<void> {
  await starting
  stream?.getTracks().forEach((t) => t.stop())
  await ctx?.close()
  stream = null
  ctx = null
  const pcm = new Float32Array(chunks.reduce((n, c) => n + c.length, 0))
  let at = 0
  for (const c of chunks) {
    pcm.set(c, at)
    at += c.length
  }
  chunks = []
  void window.iris.call('audio.level', 0)
  await window.iris.call('audio.data', { pcm, error })
}

export function record(r: { on: boolean; deviceId: string }): void {
  if (r.on) starting = start(r.deviceId)
  else void stop()
}
