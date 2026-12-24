import { app, BrowserWindow, ipcMain } from 'electron'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { registerScheme, setupSession } from '../src/main/protocol'
import { cleanUp } from '../src/main/speech/text'

/** Transcribes 16 kHz mono WAV files with the real model window. IRIS_WAV=a.wav;b.wav */
const id = process.env['IRIS_BENCH_WHISPER'] ?? 'whisper-small'
registerScheme()
void app.whenReady().then(async () => {
  setupSession({ app: resolve('out/renderer'), res: resolve('resources'), models: join(process.env['APPDATA']!, 'Iris', 'models') }, null, (u) => console.log('refused', u))
  const win = new BrowserWindow({ show: false, webPreferences: { preload: resolve('out/preload/index.cjs'), backgroundThrottling: false, additionalArguments: ['--iris-role=model'] } })
  let done: ((r: { ok: boolean; text: string; ms: number }) => void) | null = null
  const ready = new Promise<void>((ok, bad) => ipcMain.handle('call', (_e, name: string, a: { status?: string; detail?: string; ok: boolean; text: string; ms: number }) => {
    if (name === 'model.status') return void (a.status === 'hello' ? win.webContents.send('model.load', { kind: 'whisper', id }) : a.status === 'ready' ? ok() : bad(new Error(a.detail)))
    if (name === 'model.result') done?.(a)
  }))
  const t0 = Date.now()
  await win.loadURL('iris://app/index.html?role=model')
  await ready
  console.log(id, 'loaded in', Date.now() - t0, 'ms')
  for (const file of process.env['IRIS_WAV']!.split(';')) {
    const b = readFileSync(file).subarray(44)
    const pcm = Float32Array.from({ length: b.length >> 1 }, (_, i) => b.readInt16LE(i * 2) / 32768)
    for (const language of ['auto', 'en', 'de']) {
      const r = await new Promise<{ ok: boolean; text: string; ms: number }>((ok) => { done = ok; win.webContents.send('model.whisper', { id: 1, pcm, language }) })
      console.log(language, Math.round(r.ms), 'ms for', (pcm.length / 16000).toFixed(1), 's:', r.ok ? cleanUp(r.text) : r.text)
    }
  }
  app.quit()
}).catch((e: unknown) => { console.log('FAILED', e); app.exit(1) })
