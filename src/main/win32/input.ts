import type { Button } from '../../engine/hand'
import type { Point, Rect } from '../../shared/signals'
import { GetSystemMetrics, SendInput } from './api'

/** Marks events this app injects, so they are never mistaken for the real mouse and keyboard. */
export const SIGNATURE = 0x49524953
const SIZE = 40

export function mouseEvent(flags: number, data = 0, x = 0, y = 0): Buffer {
  const b = Buffer.alloc(SIZE)
  b.writeUInt32LE(0, 0)
  b.writeInt32LE(x, 8)
  b.writeInt32LE(y, 12)
  b.writeInt32LE(data, 16)
  b.writeUInt32LE(flags, 20)
  b.writeUInt32LE(SIGNATURE, 32)
  return b
}

export function keyEvent(vk: number, up: boolean, extended = false): Buffer {
  const b = Buffer.alloc(SIZE)
  b.writeUInt32LE(1, 0)
  b.writeUInt16LE(vk, 8)
  b.writeUInt32LE((extended ? 1 : 0) | (up ? 2 : 0), 12)
  b.writeUInt32LE(SIGNATURE, 24)
  return b
}

export function send(events: Buffer[]): boolean {
  return events.length === 0 || SendInput(events.length, Buffer.concat(events), SIZE) === events.length
}

const BUTTON = { left: [0x02, 0x04], right: [0x08, 0x10], middle: [0x20, 0x40] } as const
export const buttonEvent = (b: Button, down: boolean) => mouseEvent(BUTTON[b][down ? 0 : 1])
export const wheelEvent = (delta: number) => mouseEvent(0x0800, Math.round(delta))

/** Absolute position in physical pixels, mapped to the 0..65535 range of the whole desktop. */
export function toAbsolute(p: Point, desk: Rect): Point {
  return { x: Math.round(((p.x - desk.x) * 65535) / Math.max(1, desk.width - 1)), y: Math.round(((p.y - desk.y) * 65535) / Math.max(1, desk.height - 1)) }
}
export const virtualDesk = (): Rect => ({ x: GetSystemMetrics(76), y: GetSystemMetrics(77), width: GetSystemMetrics(78), height: GetSystemMetrics(79) })
export function moveEvent(p: Point): Buffer {
  const a = toAbsolute(p, virtualDesk())
  return mouseEvent(0x0001 | 0x8000 | 0x4000, 0, a.x, a.y)
}

const KEYS: Record<string, number> = {
  ctrl: 0x11, control: 0x11, shift: 0x10, alt: 0x12, win: 0x5b, tab: 0x09, enter: 0x0d, return: 0x0d, escape: 0x1b, esc: 0x1b, space: 0x20, backspace: 0x08, delete: 0x2e, insert: 0x2d,
  left: 0x25, up: 0x26, right: 0x27, down: 0x28, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22,
  mediaplaypause: 0xb3, medianext: 0xb0, mediaprevious: 0xb1, volumeup: 0xaf, volumedown: 0xae, volumemute: 0xad,
  plus: 0xbb, minus: 0xbd, comma: 0xbc, period: 0xbe, printscreen: 0x2c
}
for (let i = 1; i <= 12; i++) KEYS[`f${i}`] = 0x6f + i
const EXTENDED = new Set([0x5b, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2d, 0x2e, 0xad, 0xae, 0xaf, 0xb0, 0xb1, 0xb3])

/** "ctrl+shift+tab" to virtual key codes, or null when a part is unknown. */
export function parseKeys(combo: string): number[] | null {
  const out: number[] = []
  for (const raw of combo.toLowerCase().split('+')) {
    const k = raw.trim()
    const vk = KEYS[k] ?? (/^[a-z0-9]$/.test(k) ? k.toUpperCase().charCodeAt(0) : undefined)
    if (vk === undefined) return null
    out.push(vk)
  }
  return out
}

export function comboEvents(combo: string): Buffer[] | null {
  const keys = parseKeys(combo)
  if (!keys) return null
  return [...keys.map((k) => keyEvent(k, false, EXTENDED.has(k))), ...[...keys].reverse().map((k) => keyEvent(k, true, EXTENDED.has(k)))]
}
