// How fast Iris sees: the real program with everything on, the live view on the real display, and a video file as the camera.
// Prints for every part how often it ran, how long it took and how old its picture was when the result was there.
// Usage: node scripts/speed.mjs file.mjpeg [seconds] [--closed] [--gpu] [--changes]
//   --closed: without the live view   --gpu: as on a computer without a neural processor
//   --changes: first turns the networks on and off a hundred times, which must break none of them
import { spawn } from 'node:child_process'
import { open, wait } from './sim.mjs'

const args = process.argv.slice(2)
const [closed, gpu, changes] = ['--closed', '--gpu', '--changes'].map((a) => args.includes(a))
const [file, seconds = '30'] = args.filter((a) => !a.startsWith('--'))
const t = await open({ sim: false, env: { IRIS_ASIDE: '' }, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${file}`, ...(gpu ? ['--disable-blink-features=MachineLearningNeuralNetwork'] : [])] })
/** Share of each chip, graphics and neural, that every program together uses. */
const chip = (s) => new Promise((done) => {
  const p = spawn('powershell.exe', ['-NoProfile', '-Command', `$n=@{}; Get-Counter '\\GPU Engine(*)\\Utilization Percentage' -SampleInterval 2 -MaxSamples ${Math.max(1, Math.floor(s / 2) - 2)} | % { $_.CounterSamples | ? { $_.CookedValue -gt 0 -and $_.InstanceName -match 'luid_\\w+_(0x\\w+)_phys.*engtype_(3d|compute)' } | % { $n[$Matches[1]] += $_.CookedValue } }; ($n.GetEnumerator() | sort Name | % { "$($_.Name) $([math]::Round($_.Value / ${Math.max(1, Math.floor(s / 2) - 2)})) %" }) -join ', '`])
  let out = ''
  p.stdout.on('data', (d) => (out += d))
  p.on('close', () => done(out.trim()))
})
try {
  await t.set('general.setupDone', true)
  for (const f of ['gaze', 'lips']) await t.set(`features.${f}`, true)
  await t.set('devices.cameraAllowed', true)
  // The practice screen runs the hand engine without touching mouse or keyboard.
  await t.call('air.practice', true)
  await t.call('session.start', { goal: 'Measure the speed', minutes: 25, mode: 'nudge', places: ['laptop'] })
  if (!closed) await t.call('view.open')
  const view = await t.page('vision')
  view.on('console', (m) => /neural|failed/.test(m.text()) && console.log(m.text().slice(0, 300)))
  await view.evaluate(() => void (globalThis.irisTrace = []))
  if (changes) {
    const on = { gaze: true, lips: true, air: true }
    const names = Object.keys(on)
    for (let i = 0; i < 100; i++) {
      const n = names[Math.floor(Math.random() * 3)]
      on[n] = !on[n]
      if (n === 'air') await t.call('air.practice', on.air)
      else await t.set(`features.${n}`, on[n])
      // From faster than a network loads to slower.
      await wait(Math.random() ** 2 * 900)
    }
    for (const n of ['gaze', 'lips']) await t.set(`features.${n}`, true)
    await t.call('air.practice', true)
    await wait(500)
    await view.evaluate(() => void (globalThis.irisTrace.length = 0))
  }
  const list = () => view.evaluate(() => globalThis.irisTrace)
  for (const end = Date.now() + 25_000; Date.now() < end; await wait(500)) {
    const got = new Set((await list()).map((x) => x[0]))
    if (['hands', 'face', 'look', ...(closed ? [] : ['phone'])].every((x) => got.has(x))) break
  }
  await wait(4000)
  await view.evaluate(() => void (globalThis.irisTrace.length = 0))
  const load = chip(Number(seconds))
  const from = await view.evaluate(() => performance.now())
  await wait(Number(seconds) * 1000)
  const [all, to] = await view.evaluate(() => [globalThis.irisTrace, performance.now()])
  const { onBattery } = await t.state()
  console.log(`${onBattery ? 'On battery' : 'On mains'}, live view ${closed ? 'closed' : 'open'}, ${((to - from) / 1000).toFixed(0)} s, load of each chip: ${await load}`)
  const part = (v, p) => v.toSorted((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))]
  for (const name of [...new Set(all.map((x) => x[0]))].sort()) {
    const mine = all.filter((x) => x[0] === name)
    const ms = mine.map((x) => x[2])
    const ages = mine.filter((x) => x[3] !== null).map((x) => x[3])
    const gaps = mine.slice(1).map((x, i) => x[1] - mine[i][1])
    console.log(`${name.padEnd(14)} ${((mine.length * 1000) / (to - from)).toFixed(1).padStart(5)} per s   ${(ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(1).padStart(6)} ms, 95 % ${part(ms, 0.95).toFixed(0)}${ages.length ? `   age ${part(ages, 0.5).toFixed(0)}, 95 % ${part(ages, 0.95).toFixed(0)}, most ${Math.max(...ages).toFixed(0)}` : ''}${gaps.length ? `   gap 95 % ${part(gaps, 0.95).toFixed(0)}` : ''}`)
  }
} finally {
  await t.close()
  const errors = [...new Set(t.errors)].filter((e) => !/odml|XNNPACK/.test(e))
  if (errors.length) console.log(errors.slice(0, 6))
}
