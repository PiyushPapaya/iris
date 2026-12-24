// Runs the real camera pipeline (camera, MediaPipe, signals) with a video file in place of the webcam.
// Usage: node scripts/camera.mjs file.mjpeg|pattern [half seconds]
import { open, wait } from './sim.mjs'

const file = process.argv[2]
const t = await open({ sim: false, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(file === 'pattern' ? [] : [`--use-file-for-fake-video-capture=${file}`])] })
try {
  const seen = {}
  const live = () => t.control.evaluate(() => new Promise((r) => { const off = window.iris.on('live', (l) => { off(); r(l) }) }))
  console.log('before consent:', (await t.state()).camera)
  await t.set('general.setupDone', true)
  await t.set('devices.cameraAllowed', true)
  await t.set('features.gaze', true)
  // The practice screen runs the hand engine without touching mouse or keyboard.
  await t.call('air.practice', true)
  for (let i = 0; i < Number(process.argv[3] ?? 50); i++) {
    await wait(500)
    const s = await t.state()
    const l = await live()
    const key = `${s.camera} face=${l.face} hand=${l.signalConfidence.hands > 0.5}`
    if (!seen[key]) console.log(`${(i / 2).toFixed(1)} s`, key, `${l.fps} fps`, `${Math.round(l.latency)} ms`, `light ${l.light.toFixed(2)}`, `look ${l.look && `${l.look.x.toFixed(2)}, ${l.look.y.toFixed(2)}`}`)
    seen[key] = l
  }
  await t.call('camera.release', true)
  await wait(800)
  console.log('released:', (await t.state()).camera)
  await t.call('camera.release', false)
  for (let i = 0; i < 20 && (await t.state()).camera !== 'on'; i++) await wait(500)
  console.log('taken back:', (await t.state()).camera)
  const pid = () => t.app.evaluate(({ webContents }) => webContents.getAllWebContents().find((w) => w.getURL().endsWith('role=vision'))?.getOSProcessId() ?? 0)
  // Let the models finish loading first.
  await wait(4000)
  const before = await pid()
  await t.app.evaluate((_e, id) => process.kill(id), before)
  const t0 = Date.now()
  const end = t0 + 25_000
  let now = before
  while (Date.now() < end && (now === before || now === 0 || (await t.state()).camera !== 'on')) {
    await wait(200)
    now = await pid()
  }
  console.log('camera process killed and restarted:', now !== before && now !== 0, (await t.state()).camera, `${Date.now() - t0} ms`)
} finally {
  await t.close()
  if (t.errors.length) console.log([...new Set(t.errors)].slice(0, 8))
}
