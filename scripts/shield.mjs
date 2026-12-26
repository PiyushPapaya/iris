// Real windows on the real display: who sees Iris in a screenshot, with the switch off and on, and what Guard's own capture gets.
// Each window gets a patch of a colour of its own, and only the pixels of these colours are counted. No picture is kept or stored.
// Uses the display for some seconds. Usage: node scripts/shield.mjs file.mjpeg|pattern [--guard]
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { build } from 'rolldown'
import { open, wait } from './sim.mjs'

const file = process.argv[2] ?? 'pattern'
const COLOURS = { pill: [255, 0, 200], control: [0, 255, 200], vision: [200, 255, 0] }
let failed = 0
const ok = (name, pass, detail) => {
  if (!pass) failed++
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}`, JSON.stringify(detail))
}
/** Another program takes the screenshot, as Win+Shift+S would. */
const outside = () => {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', `
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type -ReferencedAssemblies System.Drawing @'
using System; using System.Drawing; using System.Drawing.Imaging; using System.Runtime.InteropServices;
public class Count {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static int[] Of(Bitmap b, int[] c) {
    var d = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
    var p = new byte[d.Stride * b.Height]; Marshal.Copy(d.Scan0, p, 0, p.Length); b.UnlockBits(d);
    var n = new int[c.Length / 3];
    for (int i = 0; i < p.Length; i += 4) for (int k = 0; k < n.Length; k++)
      if (Math.Abs(p[i + 2] - c[k * 3]) < 25 && Math.Abs(p[i + 1] - c[k * 3 + 1]) < 25 && Math.Abs(p[i] - c[k * 3 + 2]) < 25) n[k]++;
    return n;
  }
}
'@
[void][Count]::SetProcessDPIAware()
$s = [System.Windows.Forms.SystemInformation]::VirtualScreen
$b = New-Object System.Drawing.Bitmap $s.Width, $s.Height
$g = [System.Drawing.Graphics]::FromImage($b)
$g.CopyFromScreen($s.X, $s.Y, 0, 0, $b.Size)
[Count]::Of($b, @(${Object.values(COLOURS).flat().join(',')})) -join ','`], { encoding: 'utf8' })
  const n = r.stdout.trim().split(',').map(Number)
  if (n.length !== 3) throw new Error(r.stderr)
  return Object.fromEntries(Object.keys(COLOURS).map((k, i) => [k, n[i]]))
}

const t = await open({ sim: false, capture: false, env: { IRIS_ASIDE: '' }, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(file === 'pattern' ? [] : [`--use-file-for-fake-video-capture=${file}`])] })
const guarded = () => t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.isVisible()).map((w) => `${/role=(\w+)/.exec(w.webContents.getURL())?.[1]} ${w.isContentProtected()}`))
const patch = async (role, at) => (await t.page(role)).evaluate(([rgb, css]) => {
  const d = document.createElement('div')
  d.style.cssText = `position:fixed;z-index:99999;width:200px;height:120px;background:rgb(${rgb});${css}`
  document.body.append(d)
}, [COLOURS[role].join(','), at])
/** Pixels of the patch, even on a display at 100 %. */
const LEAST = 10_000
try {
  await t.set('general.setupDone', true)
  await t.set('devices.cameraAllowed', true)
  await patch('pill', 'left:0;top:200px')
  await patch('control', 'left:300px;top:300px')
  await t.call('view.open')
  await (await t.page('vision')).locator('.lv canvas').waitFor()
  await patch('vision', 'left:0;top:0')
  // Side by side, so nothing hides behind something else.
  await t.app.evaluate(({ BrowserWindow, screen }) => {
    const b = screen.getPrimaryDisplay().bounds
    const of = (r) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith(`role=${r}`))
    const v = of('vision')
    v.setFullScreen(false)
    v.setBounds({ x: b.x + b.width - 480, y: b.y + 40, width: 460, height: 360 })
    of('control').setBounds({ x: b.x, y: b.y + 40, width: 880, height: 600 })
    // Above the other programs on the desktop.
    v.setAlwaysOnTop(true)
    of('control').setAlwaysOnTop(true)
  })
  // What Guard gets passes through here. Only the counts are kept.
  await t.app.evaluate(({ desktopCapturer }, colours) => {
    const get = desktopCapturer.getSources.bind(desktopCapturer)
    globalThis.seen = []
    desktopCapturer.getSources = async (o) => {
      const s = await get(o)
      const n = Object.fromEntries(Object.keys(colours).map((k) => [k, 0]))
      for (const { thumbnail } of s) {
        const d = thumbnail.toBitmap()
        for (let i = 0; i < d.length; i += 4) for (const [k, c] of Object.entries(colours)) if (Math.abs(d[i + 2] - c[0]) < 25 && Math.abs(d[i + 1] - c[1]) < 25 && Math.abs(d[i] - c[2]) < 25) n[k]++
      }
      globalThis.seen.push({ width: o.thumbnailSize.width, displays: s.length, ...n })
      return s
    }
  }, COLOURS)
  await wait(1500)
  const none = (n) => Object.keys(COLOURS).every((k) => n[k] === 0)
  const every = (n) => Object.keys(COLOURS).every((k) => n[k] >= LEAST)
  let n = outside()
  ok('switch on: a screenshot shows none of them', none(n), n)
  ok('switch on: every visible window is hidden', (await guarded()).every((x) => x.endsWith('true')), await guarded())
  await t.set('general.hideFromCapture', false)
  await wait(300)
  n = outside()
  ok('switch off: a screenshot shows pill, Control Center and live view', every(n), n)
  ok('switch off: no visible window is hidden', (await guarded()).every((x) => x.endsWith('false')), await guarded())

  // The code Guard captures with, on the windows of the running program.
  const bundle = join(t.data, 'capture.cjs')
  const entry = join(t.data, 'capture.ts')
  const from = (f) => JSON.stringify(resolve(f).replaceAll('\\', '/'))
  writeFileSync(entry, `export { Shield } from ${from('src/main/ui/shield.ts')}\nexport { captureScreens } from ${from('src/main/judge/capture.ts')}\nexport { leftOut, redrawn } from ${from('src/main/win32/windows.ts')}\n`)
  await build({ input: entry, platform: 'node', external: ['electron', 'koffi'], output: { file: bundle, format: 'cjs' }, logLevel: 'silent' })
  const shots = await t.app.evaluate(async ({ BrowserWindow }, [file, main]) => {
    const { createRequire } = process.getBuiltinModule('node:module')
    const { readFileSync } = process.getBuiltinModule('node:fs')
    const m = { exports: {} }
    // The program has defined this type already, and its name may exist only once.
    new Function('require', 'module', 'exports', readFileSync(file, 'utf8').replace('EnumProc(', 'EnumProcAgain('))(createRequire(main), m, m.exports)
    const { Shield, captureScreens, leftOut, redrawn } = m.exports
    const shield = new Shield(false, () => false, (w) => leftOut(Number(w.getNativeWindowHandle().readBigInt64LE(0))), redrawn)
    for (const w of BrowserWindow.getAllWindows()) shield.add(w)
    await captureScreens(1024)
    const from = Date.now()
    for (let i = 0; i < 20; i++) await shield.without(() => captureScreens(i % 2 ? 1024 : 320))
    return { ms: (Date.now() - from) / 20, plain: globalThis.seen[0], guarded: globalThis.seen.slice(1) }
  }, [bundle, resolve(process.env.IRIS_OUT ?? 'out', 'main/index.js')])
  ok('switch off: a capture without the protection sees them', Object.keys(COLOURS).every((k) => shots.plain[k] > 0), shots.plain)
  ok(`switch off: Guard's capture sees none of them, 20 times, ${Math.round(shots.ms)} ms each`, shots.guarded.length === 20 && shots.guarded.every(none), shots.guarded.find((x) => !none(x)) ?? shots.guarded[1])
  if (process.argv.includes('--guard')) {
    // The whole way, from a session. Guard makes no capture while a private window is open.
    await t.app.evaluate(() => void (globalThis.seen = [], Math.random = () => 0))
    await t.set('guard.screenChecks', true)
    await t.call('session.start', { goal: 'Check that screenshots work', minutes: 25, mode: 'nudge', places: ['laptop'] })
    const seen = () => t.app.evaluate(() => globalThis.seen)
    for (const end = Date.now() + 50_000; Date.now() < end && !(await seen()).some((x) => x.width > 320); ) await wait(250)
    const all = await seen()
    if (all.length === 0) console.log('--   Guard made no capture. A private window stops it. Model:', (await t.state()).judge.status)
    else ok(`switch off: a session's captures show none of them, ${all.length} captures`, all.every(none), all)
  }
  await wait(500)
  n = outside()
  ok('after that a screenshot shows them again', every(n), n)
  await t.set('general.hideFromCapture', true)
  await wait(300)
  n = outside()
  ok('switch on again: none', none(n), n)
} finally {
  await t.close()
  const errors = [...new Set(t.errors)].filter((e) => !/odml|XNNPACK/.test(e))
  if (errors.length) console.log(errors.slice(0, 5))
}
process.exit(failed ? 1 : 0)
