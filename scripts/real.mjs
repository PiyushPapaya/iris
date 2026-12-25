// The real program for about a minute: real windows, real screenshots, real screen model, a video file as the camera.
// Runs in Nudge mode with its own windows off screen, and prints numbers only, never what is on your screen.
// Usage: node scripts/real.mjs file.mjpeg [--no-judge] [--all]
import { cpus } from 'node:os'
import { open, wait } from './sim.mjs'

const t = await open({ sim: false, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${process.argv[2]}`] })
const load = async (ms) => {
  const read = () => t.app.evaluate(({ app }) => app.getAppMetrics().map((m) => ({ n: m.name ?? m.type, c: m.cpu.cumulativeCPUUsage ?? 0, p: m.cpu.percentCPUUsage })))
  await read()
  await wait(ms)
  const m = await read()
  const total = m.reduce((a, x) => a + x.p, 0)
  return `${total.toFixed(1)} % of the whole processor (${cpus().length} threads); ${m.filter((x) => x.p > 0.3).map((x) => `${x.n} ${x.p.toFixed(1)}`).join(', ')}`
}
try {
  await t.set('general.setupDone', true)
  await t.control.close()
  const call = (n, a) => t.app.windows().find((w) => w.url().endsWith('role=pill')).evaluate(([x, y]) => window.iris.call(x, y), [n, a])
  const state = () => call('state.get')
  await wait(3000)
  console.log('idle, camera', (await state()).camera, '-', await load(6000))
  await call('settings.set', { path: 'devices.cameraAllowed', value: true })
  const judge = !process.argv.includes('--no-judge')
  const all = process.argv.includes('--all')
  if (all) {
    for (const f of ['gaze', 'lips']) await call('settings.set', { path: `features.${f}`, value: true })
    // The practice screen runs the hand engine without touching mouse or keyboard.
    await call('air.practice', true)
  }
  // Guard settings are locked once the session runs.
  if (judge) await call('settings.set', { path: 'guard.screenChecks', value: true })
  await call('session.start', { goal: 'Check that the program works', minutes: 25, mode: 'nudge', places: ['laptop'] })
  await wait(8000)
  const { camera, onBattery } = await state()
  console.log(all ? 'Everything on, camera' : 'Guard alone, camera', camera, onBattery ? 'on battery' : 'on mains', '-', await load(10_000))
  if (judge) {
    const end = Date.now() + 70_000
    let s = await state()
    while (Date.now() < end && !s.judge.log.length) {
      await wait(1000)
      s = await state()
    }
    console.log('judge', s.judge.status, '- checks', s.judge.log.length, s.judge.log[0] && `${Math.round(s.judge.log[0].ms)} ms, answer ${s.judge.log[0].verdict.onGoal}`)
  }
  console.log('session', (await state()).session?.state)
} finally {
  await t.close()
  if (t.errors.length) console.log([...new Set(t.errors)].filter((e) => !/odml|XNNPACK/.test(e)).slice(0, 8))
}
