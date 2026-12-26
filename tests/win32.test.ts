import { describe, expect, it } from 'vitest'
import { displayAt, rectToDip, toDip, toPhysical, type DisplayMap } from '../src/main/win32/coords'
import { comboEvents, keyEvent, mouseEvent, parseKeys, SIGNATURE, toAbsolute } from '../src/main/win32/input'
import { parseRaw } from '../src/main/win32/physical'
import { listWindows, visibleShare } from '../src/main/win32/windows'

const one = (scale: number): DisplayMap[] => [{ id: 1, scale, physical: { x: 0, y: 0, width: 1920, height: 1200 }, dip: { x: 0, y: 0, width: 1920 / scale, height: 1200 / scale } }]

describe('coordinates', () => {
  it.each([1, 1.25, 1.5, 2])('round trips at %d scaling', (s) => {
    for (const p of [{ x: 0, y: 0 }, { x: 1919, y: 1199 }, { x: 733, y: 401 }]) expect(toPhysical(one(s), toDip(one(s), p))).toEqual(p)
    expect(toDip(one(s), { x: 960, y: 600 })).toEqual({ x: 960 / s, y: 600 / s })
  })
  // Laptop at 150 %, external 4K display at 200 % on its left.
  const two: DisplayMap[] = [
    { id: 1, scale: 1.5, physical: { x: 0, y: 0, width: 1920, height: 1200 }, dip: { x: 0, y: 0, width: 1280, height: 800 } },
    { id: 2, scale: 2, physical: { x: -3840, y: 0, width: 3840, height: 2160 }, dip: { x: -1920, y: 0, width: 1920, height: 1080 } }
  ]
  it('uses the scale of the right display', () => {
    expect(toDip(two, { x: -1920, y: 1080 })).toEqual({ x: -960, y: 540 })
    expect(toDip(two, { x: 960, y: 600 })).toEqual({ x: 640, y: 400 })
    expect(toPhysical(two, { x: -960, y: 540 })).toEqual({ x: -1920, y: 1080 })
    expect(rectToDip(two, { x: -2000, y: 100, width: 1000, height: 800 })).toEqual({ x: -1000, y: 50, width: 500, height: 400 })
  })
  it('snaps points in a gap to the nearest display', () => {
    expect(displayAt(two, { x: 1500, y: 2000 }, 'physical').id).toBe(1)
    expect(displayAt(two, { x: -500, y: 2100 }, 'physical').id).toBe(2)
  })
  it('maps absolute mouse positions to the corners of the desktop', () => {
    const desk = { x: -3840, y: 0, width: 5760, height: 2160 }
    expect(toAbsolute({ x: -3840, y: 0 }, desk)).toEqual({ x: 0, y: 0 })
    expect(toAbsolute({ x: 1919, y: 2159 }, desk)).toEqual({ x: 65535, y: 65535 })
  })
})

describe('input', () => {
  it('builds INPUT structures of the right size and signature', () => {
    expect(mouseEvent(2)).toHaveLength(40)
    expect(mouseEvent(2).readUInt32LE(32)).toBe(SIGNATURE)
    expect(keyEvent(0x41, true).readUInt32LE(24)).toBe(SIGNATURE)
  })
  it('presses and releases combinations in mirrored order', () => {
    expect(parseKeys('Ctrl+Shift+Tab')).toEqual([0x11, 0x10, 0x09])
    expect(parseKeys('ctrl+nonsense')).toBeNull()
    expect(comboEvents('ctrl+tab')!.map((b) => [b.readUInt16LE(8), (b.readUInt32LE(12) & 2) !== 0])).toEqual([[0x11, false], [0x09, false], [0x09, true], [0x11, true]])
  })
  const raw = (type: number, extra: number, flags = 0, dx = 1) => {
    const b = Buffer.alloc(64)
    b.writeUInt32LE(type, 0)
    if (type === 0) {
      b.writeUInt16LE(flags, 28)
      b.writeInt32LE(dx, 36)
      b.writeUInt32LE(extra, 44)
    } else b.writeUInt32LE(extra, 36)
    return b
  }
  it('tells real input from its own', () => {
    expect(parseRaw(raw(0, SIGNATURE))).toBeNull()
    expect(parseRaw(raw(1, SIGNATURE))).toBeNull()
    expect(parseRaw(raw(0, 0))).toEqual({ kind: 'mouse', down: null })
    expect(parseRaw(raw(0, 0, 1))).toEqual({ kind: 'mouse', down: 'left' })
    expect(parseRaw(raw(0, 0, 0x400, 0))).toEqual({ kind: 'mouse', down: null, wheel: true })
    expect(parseRaw(raw(0, SIGNATURE, 0x400, 0))).toBeNull()
    expect(parseRaw(raw(1, 0))).toEqual({ kind: 'key' })
  })
})

describe('window list', () => {
  const screen = [{ x: 0, y: 0, width: 1000, height: 1000 }]
  it('measures how much of a window can be seen', () => {
    const r = { x: 0, y: 0, width: 1000, height: 1000 }
    expect(visibleShare(r, [], screen)).toBe(1)
    expect(visibleShare(r, [{ x: 0, y: 0, width: 500, height: 1000 }], screen)).toBe(0.5)
    expect(visibleShare(r, [r], screen)).toBe(0)
  })
  it('reads the real desktop without crashing', () => {
    const list = listWindows([{ x: 0, y: 0, width: 1920, height: 1200 }], new Set())
    expect(Array.isArray(list)).toBe(true)
    for (const x of list) expect(x.title.length).toBeGreaterThan(0)
  })
})
