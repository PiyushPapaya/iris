// Measures how well things in a hand are told from a phone, on public pictures (COCO val2017, people that fill the picture).
// Usage: node scripts/train/things.mjs DATA   with DATA/list.json ([{ file, have: [groups], any: [groups] }]) and DATA/img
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
const GROUPS = {
  phone: ['cell phone'], drink: ['bottle', 'cup', 'wine glass'], book: ['book'], remote: ['remote'], laptop: ['laptop', 'keyboard', 'mouse'],
  food: ['banana', 'apple', 'sandwich', 'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'fork', 'spoon', 'bowl']
}
const { rows, ms } = await page.evaluate(async ([list, GROUPS]) => {
  const { FilesetResolver, HandLandmarker, ObjectDetector } = await import('/mp/vision_bundle.mjs')
  const files = await FilesetResolver.forVisionTasks('/res/wasm')
  const base = (n) => ({ baseOptions: { modelAssetPath: `/res/models/${n}`, delegate: 'GPU' }, runningMode: 'IMAGE' })
  const hands = await HandLandmarker.createFromOptions(files, { ...base('hand_landmarker.task'), numHands: 4, minHandDetectionConfidence: 0.4 })
  const of = Object.fromEntries(Object.entries(GROUPS).flatMap(([g, l]) => l.map((n) => [n, g])))
  const make = (n, o) => ObjectDetector.createFromOptions(files, { ...base(`efficientdet_${n}.tflite`), scoreThreshold: 0.1, ...o })
  const dets = { one: await make('lite0', { maxResults: 3, categoryAllowlist: ['cell phone'] }), all: await make('lite0', { maxResults: 12, categoryAllowlist: Object.keys(of) }), big: await make('lite2', { maxResults: 12, categoryAllowlist: Object.keys(of) }) }
  const crop = new OffscreenCanvas(320, 320)
  const pen = crop.getContext('2d')
  const ms = {}
  const rows = []
  for (const x of list) {
    const img = await createImageBitmap(await (await fetch(`/img/${x.file}`)).blob())
    const found = hands.detect(img).landmarks.map((l) => l.map((p) => [p.x * img.width, p.y * img.height]))
    const row = { ...x, hands: found.length }
    for (const [name, det] of Object.entries(dets)) {
      const all = []
      const take = (src, ox, oy, k) => {
        const t = performance.now()
        const r = det.detect(src)
        ;(ms[name] ??= []).push(performance.now() - t)
        for (const d of r.detections) {
          const b = d.boundingBox
          const [bx, by, w, h] = [ox + b.originX * k, oy + b.originY * k, b.width * k, b.height * k]
          all.push({ g: of[d.categories[0].categoryName], s: d.categories[0].score, held: found.some((h2) => h2.some(([px, py]) => px > bx - w * 0.15 && px < bx + w * 1.15 && py > by - h * 0.15 && py < by + h * 1.15)) })
        }
      }
      take(img, 0, 0, 1)
      for (const l of found) {
        const xs = l.map((p) => p[0]), ys = l.map((p) => p[1])
        const side = Math.min(img.height, img.width, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 3)
        const at = (v, max) => Math.max(0, Math.min(max - side, (Math.min(...v) + Math.max(...v) - side) / 2))
        const [cx, cy] = [at(xs, img.width), at(ys, img.height)]
        pen.drawImage(img, cx, cy, side, side, 0, 0, 320, 320)
        take(crop, cx, cy, side / 320)
      }
      row[name] = all
    }
    rows.push(row)
  }
  return { rows, ms: Object.fromEntries(Object.entries(ms).map(([k, v]) => [k, v.sort((a, b) => a - b)[v.length >> 1]])) }
}, [list, GROUPS])
await browser.close()
server.close()
const pct = (n, of) => `${of ? ((100 * n) / of).toFixed(0) : '-'} %`.padStart(6)
const best = (l, g, held) => Math.max(0, ...l.filter((d) => d.g === g && (!held || d.held)).map((d) => d.s))
console.log(`${rows.length} pictures, ${rows.filter((r) => r.hands).length} with a hand found`, ms)
for (const m of ['all', 'big']) for (const g of Object.keys(GROUPS)) {
  const yes = rows.filter((r) => r.have.includes(g)), no = rows.filter((r) => !r.any.includes(g))
  console.log(m, g.padEnd(7), [0.3, 0.4, 0.5].map((t) => `>${t}: found ${pct(yes.filter((r) => best(r[m], g) > t).length, yes.length)} wrong ${pct(no.filter((r) => best(r[m], g) > t).length, no.length)}`).join('   '))
}
// Something else in the hand that is surer than the phone speaks against it.
const other = (l) => Math.max(...['drink', 'book', 'remote', 'food'].map((g) => best(l, g, true)))
const phones = rows.filter((r) => r.have.includes('phone')), things = rows.filter((r) => !r.any.includes('phone') && r.have.some((g) => ['drink', 'book', 'remote', 'food'].includes(g)))
for (const [name, m, f] of [['phone only', 'one', () => false], ['things, beaten above .4', 'all', (r) => other(r.all) > 0.4 && other(r.all) > best(r.all, 'phone')], ['same, large model', 'big', (r) => other(r.big) > 0.4 && other(r.big) > best(r.big, 'phone')]])
  console.log(name.padEnd(24), [0.25, 0.5].map((t) => { const on = (r) => best(r[m], 'phone') > t && !f(r); return `>${t}: phones found ${pct(phones.filter(on).length, phones.length)}, other things taken for one ${pct(things.filter(on).length, things.length)}` }).join('   '))
console.log(`a phone in the hand explained away by another thing: ${pct(phones.filter((r) => other(r.all) > 0.4 && other(r.all) > best(r.all, 'phone')).length, phones.length)}`)
