// `IRIS_OUT` names another folder with a build, for checks while the built program itself runs.
// Small driver for checks in the simulator: starts it beside the desktop and hands out call/sim/state helpers.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from 'playwright-core'

export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
export async function open({ scale = 1, args = [], env: extra = {}, sim: simulated = true, capture = true } = {}) {
  const data = mkdtempSync(join(tmpdir(), 'iris-sim-'))
  const env = { ...process.env, IRIS_ASIDE: '1', IRIS_DATA: data, ...extra }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await electron.launch({ executablePath: 'node_modules/electron/dist/electron.exe', args: [...(scale ? [`--force-device-scale-factor=${scale}`] : []), join(process.env.IRIS_OUT ?? 'out', 'main/index.js'), ...(simulated ? ['--sim'] : []), ...(capture ? ['--allow-capture'] : []), '--open', ...args], env })
  const errors = []
  const watched = new WeakSet()
  const watch = (p) => {
    if (watched.has(p)) return
    watched.add(p)
    p.on('pageerror', (e) => errors.push(String(e)))
    p.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  }
  app.on('window', watch)
  const page = async (role) => {
    for (let i = 0; i < 80; i++) {
      const p = app.windows().find((w) => w.url().endsWith(`role=${role}`))
      if (p) {
        watch(p)
        await p.waitForLoadState()
        return p
      }
      await wait(100)
    }
    throw new Error(`no ${role} window`)
  }
  const proc = app.process()
  const control = await page('control')
  const dev = simulated ? await page('dev') : control
  // Windows take a moment to draw; before that they miss what is sent to them.
  await (await page('pill')).locator('canvas').first().waitFor()
  const call = (name, arg) => dev.evaluate(([n, a]) => window.iris.call(n, a), [name, arg])
  return {
    app, proc, data, errors, page, control, dev, call,
    state: () => call('state.get'),
    set: (path, value) => call('settings.set', { path, value }),
    sim: (o) => Promise.all(Object.entries(o).map(([key, value]) => call('sim.set', { key, value }))),
    run: (name) => call('sim.run', name),
    log: () => dev.evaluate(() => new Promise((r) => { const off = window.iris.on('dev.log', (d) => { off(); r(d) }) })),
    close: async () => {
      if (proc.exitCode === null) {
        const gone = new Promise((r) => proc.once('exit', r))
        await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {})
        await Promise.race([gone, wait(4000)])
      }
      try { rmSync(data, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }) } catch { /* Windows may still hold a file; it is a temp folder */ }
    }
  }
}
