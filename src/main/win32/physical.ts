import type { BrowserWindow } from 'electron'
import type { Button } from '../../engine/hand'
import { GetRawInputData, RegisterRawInputDevices } from './api'
import { SIGNATURE } from './input'

export type PhysicalInput = { kind: 'mouse'; down: Button | null; wheel?: true } | { kind: 'key' }

const HEADER = 24
/**
 * Decides whether a raw input packet came from a real device. Injected events carry our signature.
 * Precision touchpads report no device handle, so the handle alone cannot be used.
 * Only the fact that a key was pressed is read, never which one.
 */
export function parseRaw(b: Buffer): PhysicalInput | null {
  const type = b.readUInt32LE(0)
  if (type === 0) {
    if (b.readUInt32LE(HEADER + 20) === SIGNATURE) return null
    const flags = b.readUInt16LE(HEADER + 4)
    const moved = b.readInt32LE(HEADER + 12) !== 0 || b.readInt32LE(HEADER + 16) !== 0
    if (!moved && flags === 0) return null
    return { kind: 'mouse', down: flags & 1 ? 'left' : flags & 4 ? 'right' : flags & 0x10 ? 'middle' : null, ...(flags & 0x400 ? { wheel: true as const } : {}) }
  }
  if (type === 1) return b.readUInt32LE(HEADER + 12) === SIGNATURE ? null : { kind: 'key' }
  return null
}

/** Reports real mouse and keyboard activity through raw input. */
export function watchPhysical(win: BrowserWindow, on: (e: PhysicalInput) => void): boolean {
  const hwnd = win.getNativeWindowHandle().readBigInt64LE(0)
  const devices = Buffer.alloc(32)
  for (const [i, usage] of [0x02, 0x06].entries()) {
    devices.writeUInt16LE(1, i * 16)
    devices.writeUInt16LE(usage, i * 16 + 2)
    devices.writeUInt32LE(0x100, i * 16 + 4) // RIDEV_INPUTSINK
    devices.writeBigInt64LE(hwnd, i * 16 + 8)
  }
  const data = Buffer.alloc(256)
  const size = Buffer.alloc(4)
  win.hookWindowMessage(0x00ff, (_w: Buffer, l: Buffer) => {
    size.writeUInt32LE(data.length, 0)
    const n = GetRawInputData(l.readBigInt64LE(0), 0x10000003, data, size, HEADER)
    if (n === 0 || n > data.length) return
    const e = parseRaw(data)
    if (e) on(e)
  })
  return RegisterRawInputDevices(devices, 2, 16)
}
