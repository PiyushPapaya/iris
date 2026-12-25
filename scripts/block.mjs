// Covers real windows: opens harmless test windows, lets the real Guard cover them, and asks Windows what lies on top.
// The camera, hand control and screen checks stay off, and nothing but the test windows is minimized or closed.
// Browsers run with an empty profile of their own. Usage: node scripts/block.mjs [case…]
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import koffi from 'koffi'
import { open, wait } from './sim.mjs'

const u = koffi.load('user32.dll')
const POINT = koffi.struct('POINT', { x: 'long', y: 'long' })
const RECT = koffi.struct('RECT', { l: 'long', t: 'long', r: 'long', b: 'long' })
const at = u.func('intptr __stdcall WindowFromPoint(POINT p)')
const root = u.func('intptr __stdcall GetAncestor(intptr h, uint32 f)')
const pidOf = u.func('uint32 __stdcall GetWindowThreadProcessId(intptr h, _Out_ uint32 *pid)')
const rectOf = u.func('bool __stdcall GetWindowRect(intptr h, _Out_ RECT *r)')
const iconic = u.func('bool __stdcall IsIconic(intptr h)')
const title = u.func('int __stdcall GetWindowTextW(intptr h, _Out_ uint16 *b, int n)')
const shown = u.func('bool __stdcall IsWindowVisible(intptr h)')
const front = u.func('bool __stdcall SetForegroundWindow(intptr h)')
const active = u.func('intptr __stdcall GetForegroundWindow()')
const place = u.func('bool __stdcall SetWindowPos(intptr h, intptr after, int x, int y, int w, int hh, uint32 f)')
const show = u.func('bool __stdcall ShowWindow(intptr h, int c)')
const key = u.func('void __stdcall keybd_event(uint8 vk, uint8 scan, uint32 flags, uintptr extra)')
const aware = u.func('intptr __stdcall SetThreadDpiAwarenessContext(intptr c)')
aware(-4)
const Proc = koffi.proto('bool __stdcall EnumProc(intptr h, intptr l)')
const each = u.func('bool __stdcall EnumWindows(EnumProc *f, intptr l)')

const name = (h) => { const b = new Uint16Array(300); return String.fromCharCode(...b.subarray(0, title(h, b, 300))) }
const pid = (h) => { const p = [0]; pidOf(h, p); return p[0] }
const rect = (h) => { const r = {}; rectOf(h, r); return r }
const until = async (fn, ms = 20_000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const r = await fn(); if (r) return r } return null }
/** Windows gives the foreground only to who made the last input; F15 is a key no keyboard has. */
const bring = async (h) => { for (let i = 0; i < 5 && Number(active()) !== h; i++) { key(0x7e, 0, 0, 0); key(0x7e, 0, 2, 0); front(h); await wait(150) } return Number(active()) === h }

const tmp = mkdtempSync(join(tmpdir(), 'iris-block-'))
/** Every process of this test names the test folder in its command line. Nothing else is ever touched. */
const mine = () => new Set(spawnSync('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${basename(tmp)}*' -and $_.ProcessId -ne $PID } | ForEach-Object ProcessId`], { encoding: 'utf8' }).stdout.split(/\s+/).filter(Boolean).map(Number))
const find = (text) => { const ours = mine(); const out = []; each((h) => { if (shown(h) && name(h).includes(text) && ours.has(pid(h))) out.push(Number(h)); return true }, 0); return out }
const cleanUp = () => { for (const p of mine()) spawnSync('taskkill', ['/PID', String(p), '/F'], { stdio: 'ignore' }) }

const run = (exe, args) => void spawn(exe, args, { stdio: 'ignore', detached: true }).unref()
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)
const page = (n) => { const f = join(tmp, `${n}.html`); writeFileSync(f, '<!doctype html><meta charset="utf-8"><title>Instagram</title><body style="background:#222;color:#eee;font:24px sans-serif">Iris test page'); return pathToFileURL(f).href }
const zenWindow = () => run('C:/Program Files/Zen Browser/zen.exe', ['-no-remote', '-profile', join(tmp, 'zen'), '-new-window', page('zen')])
const chromeWindow = (n) => run(chrome, [`--user-data-dir=${join(tmp, 'chrome')}`, '--no-first-run', '--no-default-browser-check', '--new-window', page(n)])
/** An app of its own that is no browser. PowerShell cannot open one here, Smart App Control restricts it. */
const form = (options = '{}') => {
  const f = join(tmp, 'game.js')
  writeFileSync(f, `const { app, BrowserWindow } = require('electron')\napp.setPath('userData', ${JSON.stringify(join(tmp, 'game'))})\napp.whenReady().then(() => new BrowserWindow({ title: 'Iris test game', backgroundColor: '#223344', ...${options} }))`)
  run('node_modules/electron/dist/electron.exe', [f])
}

let failed = 0
const ok = (what, pass, detail = '') => { if (!pass) failed++; console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}${pass || detail === '' ? '' : `: ${JSON.stringify(detail)}`}`) }

async function iris(use) {
  const t = await open({ sim: false, scale: 0, env: { IRIS_ASIDE: '' } })
  try {
    await t.set('general.setupDone', true)
    await t.call('rules.add', { field: 'title', pattern: 'iris test game', cls: 'distracting' })
    const pill = t.app.windows().find((w) => w.url().endsWith('role=pill'))
    await t.control.close()
    const call = (n, a) => pill.evaluate(([x, y]) => window.iris.call(x, y), [n, a])
    const session = async () => (await call('state.get')).session
    const displays = await t.app.evaluate(({ screen }) => screen.getAllDisplays().map((d) => { const o = screen.dipToScreenPoint({ x: d.bounds.x, y: d.bounds.y }); return { x: o.x, y: o.y, w: Math.round(d.bounds.width * d.scaleFactor), h: Math.round(d.bounds.height * d.scaleFactor) } }))
    const main = displays.find((d) => d.x === 0 && d.y === 0)
    /** Share of the window that Iris does not lie on. The outer edge is an invisible border. */
    const bare = async (h) => {
      const ours = new Set(await t.app.evaluate(({ app }) => [process.pid, ...app.getAppMetrics().map((m) => m.pid)]))
      const r = rect(h)
      let n = 0
      for (let i = 0; i < 12; i++) for (let k = 0; k < 8; k++) {
        const p = { x: Math.round(r.l + 14 + ((i + 0.5) / 12) * (r.r - r.l - 28)), y: Math.round(r.t + 14 + ((k + 0.5) / 8) * (r.b - r.t - 28)) }
        if (!ours.has(pid(root(at(p), 2)))) n++
      }
      return n / 96
    }
    await use({
      call, session, main, other: displays.find((d) => d !== main), bare,
      start: () => call('session.start', { goal: 'Check the covers', minutes: 25, mode: 'hardcore', places: ['laptop'] }),
      covered: async (h) => (await until(async () => (await bare(h)) === 0, 6000)) === true
    })
  } finally {
    await t.close()
  }
}

/** One window: covered, minimized by the button, covered again when it comes back. */
const one = (make, text, where) => () => iris(async (i) => {
  const spot = where(i)
  if (!spot) return console.log('     skipped: no second display')
  make()
  const h = await until(() => find(text)[0], 40_000)
  if (!h) return ok('test window opened', false)
  // A browser with a fresh profile is busy with itself at first.
  if (text === 'Instagram') await wait(6000)
  if (spot === 'max') show(h, 3)
  else place(h, 0, spot.x, spot.y, spot.w, spot.h, 0x4)
  await wait(500)
  ok('test window is in front', await bring(h))
  await i.start()
  ok('covered completely', await i.covered(h), { bare: await i.bare(h), step: (await i.session())?.step, front: Number(active()) === h })
  await i.call('session.backToWork')
  ok('"Back to work" minimizes it', Boolean(await until(() => iconic(h), 5000)))
  ok('and the cover goes away', Boolean(await until(async () => (await i.session()).step === 'none', 5000)), (await i.session())?.step)
  await wait(1500)
  show(h, 9)
  await bring(h)
  ok('covered again when it comes back', await i.covered(h), await i.bare(h))
})
const box = (i) => ({ x: i.main.x + 200, y: i.main.y + 160, w: 1000, h: 700 })
const cases = {
  app: one(() => form(), 'Iris test game', box),
  maximized: one(() => form(), 'Iris test game', () => 'max'),
  fullscreen: one(() => form('{ frame: false }'), 'Iris test game', (i) => i.main),
  second: one(() => form(), 'Iris test game', (i) => i.other && { x: i.other.x + 150, y: i.other.y + 120, w: 1100, h: 700 }),
  zen: one(zenWindow, 'Instagram', box),
  chrome: one(() => chromeWindow('a'), 'Instagram', box),
  pair: () => iris(async (i) => {
    chromeWindow('a')
    await until(() => find('Instagram').length === 1, 40_000)
    chromeWindow('b')
    const both = await until(() => { const l = find('Instagram'); return l.length === 2 && l }, 40_000)
    if (!both) return ok('two test windows opened', false)
    both.forEach((h, k) => place(h, 0, i.main.x + 40 + k * 930, i.main.y + 160, 900, 700, 0x4))
    await bring(both[0])
    await i.start()
    ok('the window in front is covered', await i.covered(both[0]), await i.bare(both[0]))
    ok('the one beside it as well', await i.covered(both[1]), { bare: await i.bare(both[1]), session: await i.session().then((s) => [s.step, s.block, s.reason, s.activity]), front: both.indexOf(Number(active())), rects: both.map(rect) })
    await i.call('session.backToWork')
    ok('"Back to work" minimizes both', Boolean(await until(() => both.every((h) => iconic(h)), 5000)), both.map((h) => iconic(h)))
  })
}
const only = process.argv.slice(2)
try {
  for (const [n, f] of Object.entries(cases)) {
    if (only.length && !only.includes(n)) continue
    console.log(n)
    await f().catch((e) => ok(n, false, String(e).slice(0, 300)))
    cleanUp()
    await wait(800)
  }
} finally {
  cleanUp()
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 }) } catch { /* a temp folder */ }
}
process.exitCode = failed ? 1 : 0
