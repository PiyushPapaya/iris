// Dictates a WAV file through the whole program: microphone, cutting at pauses, model, clean up. Prints the text and the waiting time.
// The model is taken from the installed Iris. Nothing is typed anywhere, the desktop is simulated.
// Usage: node scripts/dictate.mjs file.wav [seconds of speech] [de|en|auto]
import { resolve } from 'node:path'
import { open, wait } from './sim.mjs'

const [file, seconds = '10', language = 'de'] = process.argv.slice(2)
const t = await open({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${resolve(file)}%noloop`] })
try {
  await t.set('dictation.language', language)
  await t.set('features.lips', true)
  await wait(6000)
  const state = await t.state()
  if (!state.models.some((m) => m.kind === 'speech' && m.installed)) throw new Error('the model is not installed')
  const level = t.control.evaluate(() => new Promise((r) => { const from = performance.now(); const off = window.iris.on('live', (l) => { if (l.level > 0) { off(); r(performance.now() - from) } }) }))
  await t.call('lips.dictate', true)
  console.log(`microphone open after ${Math.round(await level)} ms`)
  await wait(Number(seconds) * 1000)
  await t.call('lips.dictate', false)
  for (let i = 0; i < 600 && (await t.state()).dictated === null && (await t.state()).lips.phase !== 'result'; i++) await wait(50)
  const s = await t.state()
  console.log((await t.log()).log.filter((l) => l.startsWith('type')).join('\n') || s.lips.text)
  if (s.dictated) console.log(`${s.dictated.seconds.toFixed(1)} s of speech, text ${s.dictated.ms} ms after letting go`)
} finally {
  await t.close()
  if (t.errors.length) console.log([...new Set(t.errors)].slice(0, 5))
}
