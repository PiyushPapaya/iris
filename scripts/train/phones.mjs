// Compares ways to look for a phone on public pictures (COCO val2017, people that fill the picture).
// Usage: node scripts/train/phones.mjs DATA   with DATA/list.json ([{ file, phones: [[x, y, w, h]] }]) and DATA/img
import { createReadStream, existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { chromium } from 'playwright-core'

const DATA = process.argv[2]
const list = JSON.parse(await readFile(join(DATA, 'list.json'), 'utf8'))
const roots = { '/res/': 'resources/', '/mp/': 'node_modules/@mediapipe/tasks-vision/', '/img/': join(DATA, 'img') + '/' }
const types = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm', '.jpg': 'image/jpeg' }
const server = createServer((q, r) => {
  const root = Object.keys(roots).find((k) => q.url.startsWith(k))
  const file = root && join(roots[root], q.url.slice(root.length))
  if (q.url === '/') return void r.setHeader('content-type', 'text/html').end('<!doctype html>')
  if (!file || !existsSync(file)) return void r.writeHead(404).end()
  r.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream')
  createReadStream(file).pipe(r)
}).listen(0, '127.0.0.1')
await new Promise((r) => server.on('listening', r))
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
await page.goto(`http://127.0.0.1:${server.address().port}/`)
const out = await page.evaluate(async (list) => {
  const { FilesetResolver, HandLandmarker, ObjectDetector } = await import('/mp/vision_bundle.mjs')
  const files = await FilesetResolver.forVisionTasks('/res/wasm')
  const base = (n) => ({ baseOptions: { modelAssetPath: `/res/models/${n}`, delegate: 'GPU' }, runningMode: 'IMAGE' })
  const hands = await HandLandmarker.createFromOptions(files, { ...base('hand_landmarker.task'), numHands: 4, minHandDetectionConfidence: 0.4 })
  const det = {}
  for (const n of ['lite0', 'lite2']) det[n] = await ObjectDetector.createFromOptions(files, { ...base(`efficientdet_${n}.tflite`), scoreThreshold: 0.05, maxResults: 3, categoryAllowlist: ['cell phone'] })
  const crop = new OffscreenCanvas(320, 320)
  const pen = crop.getContext('2d')
  const best = (r) => r.detections[0]?.categories[0]?.score ?? 0
  const rows = []
  const ms = {}
  const timed = (k, f) => { const t = performance.now(); const v = f(); (ms[k] ??= []).push(performance.now() - t); return v }
  for (const x of list) {
    const img = await createImageBitmap(await (await fetch(`/img/${x.file}`)).blob())
    const found = hands.detect(img).landmarks
    const row = { file: x.file, phone: x.phones.length > 0, hands: found.length, lite0: timed('lite0', () => best(det.lite0.detect(img))), lite2: timed('lite2', () => best(det.lite2.detect(img))) }
    for (const k of [1.8, 2.2, 3]) {
      let a = 0, b = 0
      for (const l of found) {
        const xs = l.map((p) => p.x * img.width), ys = l.map((p) => p.y * img.height)
        const side = Math.min(img.height, img.width, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * k)
        const at = (v, max) => Math.max(0, Math.min(max - side, (Math.min(...v) + Math.max(...v) - side) / 2))
        pen.drawImage(img, at(xs, img.width), at(ys, img.height), side, side, 0, 0, 320, 320)
        a = Math.max(a, best(det.lite0.detect(crop)))
        b = Math.max(b, best(det.lite2.detect(crop)))
      }
      row[`hand0x${k}`] = a
      row[`hand2x${k}`] = b
    }
    rows.push(row)
  }
  return { rows, ms: Object.fromEntries(Object.entries(ms).map(([k, v]) => [k, v.sort((a, b) => a - b)[v.length >> 1]])) }
}, list)
await browser.close()
server.close()
const pct = (v) => `${(v * 100).toFixed(0)} %`.padStart(6)
const yes = out.rows.filter((r) => r.phone)
const no = out.rows.filter((r) => !r.phone)
console.log(`${yes.length} with a phone (${yes.filter((r) => r.hands).length} with a hand found), ${no.length} without (${no.filter((r) => r.hands).length})`, out.ms)
const ways = Object.keys(out.rows[0]).filter((k) => /lite|hand\d/.test(k)).map((k) => [k, (r) => r[k]])
ways.push(['lite0 or hand0x2.2', (r) => Math.max(r.lite0, r['hand0x2.2'])], ['lite2 or hand2x2.2', (r) => Math.max(r.lite2, r['hand2x2.2'])])
for (const [name, f] of ways) console.log(name.padEnd(20), [0.25, 0.4, 0.5, 0.6].map((t) => `>${t}: found ${pct(yes.filter((r) => f(r) > t).length / yes.length)} wrong ${pct(no.filter((r) => f(r) > t).length / no.length)}`).join('   '))
const inHand = yes.filter((r) => r.hands)
const handNo = no.filter((r) => r.hands)
console.log('only pictures with a hand')
for (const [name, f] of ways) console.log(name.padEnd(20), [0.25, 0.4, 0.5, 0.6].map((t) => `>${t}: found ${pct(inHand.filter((r) => f(r) > t).length / inHand.length)} wrong ${pct(handNo.filter((r) => f(r) > t).length / handNo.length)}`).join('   '))
