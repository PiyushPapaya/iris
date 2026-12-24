// Loads the browser extension into Chromium and checks what reaches Iris. Usage: node scripts/extension.mjs
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer } from 'node:http'
import { chromium } from 'playwright-core'
import { WebSocketServer } from 'ws'
import { createHmac } from 'node:crypto'

const token = 'a'.repeat(32)
const dir = mkdtempSync(join(tmpdir(), 'iris-ext-'))
const seen = []
const server = new WebSocketServer({ host: '127.0.0.1', port: 47812 })
let honest = false
server.on('connection', (ws, req) => {
  const nonce = 'b'.repeat(32)
  let theirs = ''
  const proof = (side) => createHmac('sha256', honest ? token : 'guess').update(`${side}:${theirs}:${nonce}`).digest('hex')
  ws.on('message', (m) => {
    const x = JSON.parse(String(m))
    seen.push({ ...x, origin: req.headers.origin, valid: x.type === 'proof' && x.proof === proof('tab') })
    if (x.type !== 'hello') return x.type === 'proof' && ws.send('{"type":"paired"}')
    theirs = x.nonce
    ws.send(JSON.stringify({ type: 'challenge', nonce, proof: proof('iris') }))
    if (!honest) ws.send('{"type":"paired"}')
  })
})
const page = createServer((_q, r) => r.end('<title>hi</title>')).listen(47813, '127.0.0.1')
const ext = resolve('extension')
const browser = await chromium.launchPersistentContext(dir, { ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chromium' }), headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] })
let bad = 0
const ok = (name, v) => { console.log(v ? 'ok  ' : 'FAIL', name); if (!v) bad++ }
const until = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise((r) => setTimeout(r, 100)); return !!f() }
try {
  const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker', { timeout: 10_000 })
  const options = await browser.newPage()
  await options.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`)
  await options.fill('#token', token)
  await options.fill('#port', '47812')
  await options.click('button')
  await until(() => seen.length > 0)
  await new Promise((r) => setTimeout(r, 500))
  ok('tells an impostor on the port nothing', seen.length === 1 && seen[0].type === 'hello' && !JSON.stringify(seen).includes(token))
  honest = true
  await options.click('button')
  ok('pairs with the code', await until(() => seen.some((m) => m.valid && m.origin.startsWith('chrome-extension://'))))
  await options.waitForFunction(() => document.querySelector('output').textContent === 'Connected to Iris.', null, { timeout: 5000 }).then(() => ok('says that it is connected', true), () => ok('says that it is connected', false))
  if (process.env.SHOT) await options.screenshot({ path: process.env.SHOT })
  const tab = await browser.newPage()
  await tab.goto('http://127.0.0.1:47813/shorts/abc?secret=1#frag')
  ok('sends domain and path', await until(() => seen.some((m) => m.domain === '127.0.0.1' && m.path === '/shorts/abc')))
  ok('never sends query, fragment or title', !/secret|frag|"hi"/.test(JSON.stringify(seen)))
  await options.bringToFront()
  ok('sends nothing about its own pages', await until(() => seen.at(-1).type === 'none'))
} finally {
  await browser.close()
  server.close()
  page.close()
  rmSync(dir, { recursive: true, force: true })
}
process.exit(bad ? 1 : 0)
