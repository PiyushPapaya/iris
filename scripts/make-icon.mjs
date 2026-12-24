// Draws the app icon and tray icon: the dot eye. Pure Node, so the files can be rebuilt anywhere.
import { writeFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'

const EYE = ['.....#####.....', '...##.....##...', '.##.........##.', '#.............#', '.##.........##.', '...##.....##...', '.....#####.....']
const dots = EYE.flatMap((r, y) => [...r].flatMap((c, x) => (c === '#' ? [[x - 7, y - 3]] : [])))
for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) dots.push([x, y])
// At tray size single dots blur, so the small version has fewer and larger ones.
const SMALL = [[-3, 0], [-2, -1], [-1, -2], [0, -2], [1, -2], [2, -1], [3, 0], [2, 1], [1, 2], [0, 2], [-1, 2], [-2, 1], [0, 0]]

function draw(size, tile) {
  const small = size <= 32
  const pts = small ? SMALL : dots
  const pitch = small ? size / 7.6 : (size * 0.76) / 15
  const radius = pitch * (small ? 0.42 : 0.4)
  const corner = size * 0.24
  const px = Buffer.alloc(size * size * 4)
  const S = 4
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let bg = 0
    let fg = 0
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const u = x + (i + 0.5) / S
      const v = y + (j + 0.5) / S
      const dx = Math.max(corner - u, u - (size - corner), 0)
      const dy = Math.max(corner - v, v - (size - corner), 0)
      if (Math.hypot(dx, dy) <= corner) bg++
      if (pts.some(([a, b]) => Math.hypot(u - size / 2 - a * pitch, v - size / 2 - b * pitch) <= radius)) fg++
    }
    const f = fg / (S * S)
    const o = (y * size + x) * 4
    const alpha = tile ? Math.max(bg / (S * S), f) : f
    px.fill(Math.round(255 * (tile ? f : 1)), o, o + 3)
    px[o + 3] = Math.round(alpha * 255)
  }
  return png(px, size)
}

function png(px, size) {
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body) >>> 0, body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(size, 0)
  head.writeUInt32BE(size, 4)
  head.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

const sizes = [16, 24, 32, 48, 64, 128, 256]
const images = sizes.map((s) => draw(s, true))
const dir = Buffer.alloc(6 + sizes.length * 16)
dir.writeUInt16LE(1, 2)
dir.writeUInt16LE(sizes.length, 4)
let at = dir.length
sizes.forEach((s, i) => {
  const e = 6 + i * 16
  dir[e] = dir[e + 1] = s % 256
  dir.writeUInt16LE(1, e + 4)
  dir.writeUInt16LE(32, e + 6)
  dir.writeUInt32LE(images[i].length, e + 8)
  dir.writeUInt32LE(at, e + 12)
  at += images[i].length
})
writeFileSync('build/icon.ico', Buffer.concat([dir, ...images]))
writeFileSync('build/icon.png', images.at(-1))
writeFileSync('build/tray.png', draw(16, true))
writeFileSync('build/tray@2x.png', draw(32, true))
for (const s of [48, 128]) writeFileSync(`extension/icon-${s}.png`, draw(s, true))
