import { beforeEach, expect, it, vi } from 'vitest'

/** The real microphone code with a pretended sound engine. */
const calls: [string, unknown][] = []
const open = new Set<object>()
let taps: { port: { onmessage: ((e: { data: Float32Array }) => void) | null } }[] = []
beforeEach(() => {
  calls.length = 0
  open.clear()
  taps = []
  vi.resetModules()
  vi.useFakeTimers()
  vi.stubGlobal('window', { iris: { call: (n: string, v: unknown) => (n !== 'audio.level' && calls.push([n, v]), Promise.resolve()) } })
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue()
  vi.stubGlobal('AudioContext', class { audioWorklet = { addModule: () => Promise.resolve() }; suspend = () => Promise.resolve(); resume = () => Promise.resolve(); createMediaStreamSource = () => ({ connect: () => {}, disconnect: () => {} }) })
  vi.stubGlobal('AudioWorkletNode', class { port = { onmessage: null }; constructor() { taps.push(this) } })
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => { const s = {}; open.add(s); return { getTracks: () => [{ stop: () => open.delete(s) }] } } } })
})
const settle = () => vi.advanceTimersByTimeAsync(20)

it('keeps listening a moment after the key goes up, then closes', async () => {
  const { record } = await import('../src/renderer/vision/mic')
  record({ on: true, id: 1, deviceId: '' })
  await settle()
  record({ on: false, id: 1, deviceId: '' })
  await settle()
  expect(open.size).toBe(1)
  taps[0]!.port.onmessage!({ data: new Float32Array(128).fill(0.5) })
  await vi.advanceTimersByTimeAsync(400)
  expect(open.size).toBe(0)
  expect(calls).toEqual([['audio.chunk', { id: 1, pcm: expect.any(Float32Array) as unknown }], ['audio.end', { id: 1, error: null }]])
})
it('never leaves a microphone open, however fast the keys are', async () => {
  const { record } = await import('../src/renderer/vision/mic')
  record({ on: true, id: 1, deviceId: '' })
  record({ on: false, id: 1, deviceId: '' })
  record({ on: true, id: 2, deviceId: '' })
  record({ on: false, id: 1, deviceId: '' })
  await vi.advanceTimersByTimeAsync(400)
  expect(open.size).toBe(1)
  record({ on: false, id: 2, deviceId: '' })
  record({ on: false, id: 2, deviceId: '' })
  await vi.advanceTimersByTimeAsync(800)
  expect(open.size).toBe(0)
  expect(calls.filter(([n]) => n === 'audio.end').map(([, v]) => (v as { id: number }).id)).toEqual([1, 2])
})
it('closes the old one when a stop got lost', async () => {
  const { record } = await import('../src/renderer/vision/mic')
  record({ on: true, id: 1, deviceId: '' })
  record({ on: true, id: 2, deviceId: '' })
  await settle()
  expect(open.size).toBe(1)
})
