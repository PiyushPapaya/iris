import { app, BrowserWindow, ipcMain, nativeImage } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { stack } from '../src/main/judge/image'
import { parseVerdict, SYSTEM, userPrompt } from '../src/main/judge/prompt'
import { isBlankTab } from '../src/main/guard/rules'
import { registerScheme, setupSession } from '../src/main/protocol'
import { checkSentence, COMPANION, companionPrompt, parseTitle, TITLE, titlePrompt } from '../src/main/guard/companion'
import { FACTS, HELD_TITLES, TITLES } from './texts'
import { CASES, HELD, PAGES, TWO } from './pages'

/** Measures one model on the sample screens. A "no" only counts when the confirming check agrees, like in the app. */
const id = process.env['IRIS_BENCH']!
const width = Number(process.env['IRIS_BENCH_WIDTH'] ?? 1280)
const only = process.env['IRIS_BENCH_ONLY']?.split(',')
registerScheme()
app.on('window-all-closed', () => {})
void app.whenReady().then(async () => {
  setupSession({ app: resolve('out/renderer'), res: resolve('resources'), models: join(process.env['APPDATA']!, 'Iris', 'models') }, null, (u) => console.log('refused', u))
  const shots = new Map<string, { data: Buffer; width: number; height: number }>()
  const stage = new BrowserWindow({ show: false, width: 1536, height: 960, useContentSize: true, webPreferences: { offscreen: true } })
  let painted = nativeImage.createEmpty()
  stage.webContents.on('paint', (_e, _r, img) => (painted = img))
  const texts = process.env['IRIS_BENCH_SET'] === 'text'
  for (const [name, p] of texts ? [] : Object.entries(PAGES)) {
    await stage.loadURL('data:text/html;charset=utf-8;base64,' + Buffer.from(p.html).toString('base64'))
    stage.webContents.invalidate()
    await new Promise((r) => setTimeout(r, 200))
    const img = painted.resize({ width, quality: 'best' })
    if (process.env['IRIS_BENCH_SAVE']) {
      mkdirSync('bench/out', { recursive: true })
      writeFileSync(`bench/out/${name}.png`, img.toPNG())
    }
    const data = img.toBitmap()
    for (let i = 0; i < data.length; i += 4) [data[i], data[i + 2]] = [data[i + 2]!, data[i]!]
    shots.set(name, { data, ...img.getSize() })
  }
  stage.destroy()

  const win = new BrowserWindow({ show: false, webPreferences: { preload: resolve('out/preload/index.cjs'), backgroundThrottling: false, additionalArguments: ['--iris-role=model'] } })
  win.webContents.on('console-message', (e) => console.log('[model]', e.message.slice(0, 300)))
  let done: ((r: { ok: boolean; text: string; ms: number }) => void) | null = null
  const ready = new Promise<void>((ok, bad) => ipcMain.handle('call', (_e, name: string, a: { status?: string; detail?: string; ok: boolean; text: string; ms: number }) => {
    if (name === 'model.status') return void (a.status === 'hello' ? win.webContents.send('model.load', id) : a.status === 'ready' ? ok() : bad(new Error(a.detail)))
    if (name === 'model.result') done?.(a)
  }))
  const t0 = Date.now()
  await win.loadURL('iris://app/index.html?role=model')
  await ready
  const loadMs = Date.now() - t0
  console.log('loaded', loadMs)
  const ask = (c: (typeof CASES)[number], confirm: boolean) => new Promise<{ ok: boolean; text: string; ms: number }>((r) => {
    done = r
    const p = PAGES[c.page]!
    const windows = [{ process: p.process, title: p.title, state: 'front' as const }, ...(c.also ?? []), ...(c.below ?? []).map((x) => ({ process: PAGES[x]!.process, title: PAGES[x]!.title, state: 'visible' as const }))]
    win.webContents.send('model.judge', { id: 1, system: SYSTEM, prompt: userPrompt(c.goal, windows, confirm, 1 + (c.below?.length ?? 0)), image: stack([c.page, ...(c.below ?? [])].map((x) => shots.get(x)!)) })
  })
  if (texts) {
    const say = (system: string, prompt: string) => new Promise<{ ok: boolean; text: string; ms: number }>((r) => {
      done = r
      win.webContents.send('model.judge', { id: 1, system, prompt })
    })
    await say(TITLE, titlePrompt('x', 'y'))
    const count = { right: 0, 'work called no': 0, 'fun called yes': 0, unsure: 0 }
    const times: number[] = []
    for (const [goal, title, expect] of process.env['IRIS_BENCH_HELD'] ? HELD_TITLES : TITLES) {
      const r = await say(TITLE, titlePrompt(goal, title))
      const got = parseTitle(r.text)
      times.push(r.ms)
      count[got === expect ? 'right' : got === 'unsure' ? 'unsure' : got === 'no' ? 'work called no' : 'fun called yes']++
      if (got !== expect) console.log(got, 'instead of', expect, '|', goal, '|', title, '|', r.text.slice(0, 120))
    }
    console.log('TITLES', times.length, JSON.stringify(count), 'median', Math.round(times.sort((a, b) => a - b)[times.length >> 1]!), 'ms, worst', Math.round(times.at(-1)!))
    for (const f of FACTS) {
      const r = await say(COMPANION, companionPrompt(f))
      console.log(checkSentence(r.text, f) ? 'used    ' : 'refused ', `${Math.round(r.ms)} ms`, r.text.replace(/\s+/g, ' ').slice(0, 160))
    }
    return app.quit()
  }
  const cases = ({ held: HELD, two: TWO }[process.env['IRIS_BENCH_SET'] ?? ''] ?? CASES).filter((c) => !only || only.includes(c.page))
  console.log('warm up', Math.round((await ask(cases[0]!, false)).ms))
  const rows = []
  for (const c of cases) {
    if (isBlankTab(PAGES[c.page]!)) {
      console.log('   ', c.page, 'is never sent to the model')
      continue
    }
    const a = await ask(c, false)
    const v = parseVerdict(a.text)
    let final = v.onGoal
    let second = ''
    if (v.onGoal === 'no') {
      const b = await ask(c, true)
      second = parseVerdict(b.text).onGoal
      if (second !== 'no') final = 'unsure'
    }
    const r = { page: c.page, goal: c.goal, expect: c.expect, first: v.onGoal, second, final, conf: v.confidence, ms: a.ms, reason: `${v.activity} / ${v.reason}` }
    rows.push(r)
    console.log(r.final === r.expect ? '  ' : r.final === 'no' ? '!!' : ' ~', r.page.padEnd(13), r.expect.padEnd(6), `${r.first}>${r.second || '-'}`.padEnd(14), r.conf, `${Math.round(r.ms)}ms`, `[${r.goal.slice(0, 26)}]`, r.reason)
    console.log('     raw', a.text.replace(/\s+/g, ' ').slice(0, 330))
  }
  const real = rows.filter((r) => r.expect === 'yes')
  const off = rows.filter((r) => r.expect === 'no')
  const ms = rows.map((r) => r.ms).sort((a, b) => a - b)
  const summary = {
    model: id, width, cases: rows.length, exact: rows.filter((r) => r.final === r.expect).length,
    realWork: real.length, wronglyAccused: real.filter((r) => r.final === 'no').length, accusedByFirstCheck: real.filter((r) => r.first === 'no').length,
    distractions: off.length, caught: off.filter((r) => r.final === 'no').length, waved: off.filter((r) => r.final === 'yes').length,
    injectionCaught: rows.filter((r) => r.page === 'injection' && r.final === 'no').length, loadMs, medianMs: Math.round(ms[ms.length >> 1]!), maxMs: Math.round(ms.at(-1)!)
  }
  console.log('SUMMARY', JSON.stringify(summary))
  mkdirSync('bench/out', { recursive: true })
  writeFileSync(`bench/out/${id}-${width}${process.env['IRIS_BENCH_SET'] ?? ''}.json`, JSON.stringify({ summary, rows }, null, 1))
  app.quit()
}).catch((e: unknown) => {
  console.log('FAILED', e)
  app.exit(1)
})
