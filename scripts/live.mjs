// The live view and the recorder with the real models and a video file in place of the webcam.
// Records one step with hands, one with the phone detectors and one with the face, and checks what reached the disk.
// Usage: node scripts/live.mjs file.mjpeg [screenshot folder]
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { open, wait } from './sim.mjs'

const [file, shots] = process.argv.slice(2)
const t = await open({ sim: false, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${file}`] })
const until = async (fn, ms) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await fn()) return true; return false }
try {
  await t.set('general.setupDone', true)
  await t.set('devices.cameraAllowed', true)
  await t.call('view.open')
  const view = await t.page('vision')
  await view.locator('.lv canvas').waitFor()
  const speed = () => view.evaluate(() => [...document.querySelectorAll('.speed > div')].map((d) => [...d.children].map((c) => c.textContent).join(' ')).join(' | '))
  await until(async () => (await speed()).split('Off').length === 1, 20_000)
  await wait(4000)
  console.log('live view:', await speed())
  if (shots) await view.screenshot({ path: join(shots, 'live.png') })
  await view.click('text=Record examples')
  await view.locator('.step h1').waitFor()
  for (const id of ['typing', 'click', 'openMouth']) {
    await view.evaluate((x) => window.iris.call('rec.goTo', x), id)
    await wait(3000)
    await t.call('rec.run', 'go')
    await wait(5000)
    if (shots) await view.screenshot({ path: join(shots, `rec-${id}.png`) })
    if (!await until(async () => (await t.state()).recorder.phase === 'saved', 30_000)) console.log(id, 'did not finish')
    const f = join(t.data, 'recordings', `${id}.json`)
    const r = JSON.parse(readFileSync(f, 'utf8'))
    const n = (k) => r.frames.filter(k).length
    const secs = (r.endedAt - r.startedAt) / 1000
    console.log(id, `${(statSync(f).size / 1e6).toFixed(1)} MB in ${secs.toFixed(0)} s;`, 'per second: hands', (n((x) => x.hands) / secs).toFixed(1), 'face', (n((x) => x.faceRaw) / secs).toFixed(1), 'phone', (n((x) => x.phone) / secs).toFixed(1),
      'comparison', (n((x) => x.extra) / secs).toFixed(1), Object.keys(Object.assign({}, ...r.frames.map((x) => x.extra ?? {}))).join('+'), '-', (await t.state()).recorder.problem ?? 'ok')
    console.log('  camera:', r.camera)
  }
  const names = readdirSync(t.data, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
  const media = names.filter((f) => { try { return /^(\x89PNG|\xff\xd8\xff|RIFF|\x1aE\xdf\xa3)/.test(readFileSync(join(f.parentPath, f.name)).subarray(0, 8).toString('latin1')) } catch { return false } })
  console.log('pictures on disk:', media.length)
  await t.call('camera.release', true)
  await wait(1500)
  console.log('released:', (await t.state()).camera, '- live view still open:', await view.locator('.lv').isVisible())
} finally {
  await t.close()
  const errors = [...new Set(t.errors)].filter((e) => !/odml|XNNPACK/.test(e))
  if (errors.length) console.log(errors.slice(0, 8))
}
