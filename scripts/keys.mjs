// Presses a real key combination, to test the emergency shortcuts from outside the app.
import koffi from 'koffi'
const user32 = koffi.load('user32.dll')
const event = user32.func('void __stdcall keybd_event(uint8 vk, uint8 scan, uint32 flags, uintptr extra)')
export function press(keys) {
  for (const k of keys) event(k, 0, 0, 0)
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 90)
  for (const k of [...keys].reverse()) event(k, 0, 2, 0)
}

const take = user32.func('int __stdcall RegisterHotKey(void *hwnd, int id, uint32 mods, uint32 vk)')
const drop = user32.func('int __stdcall UnregisterHotKey(void *hwnd, int id)')
/** Plays another program that already owns Ctrl+Alt+Shift+Q. */
export const steal = () => take(null, 1, 1 | 2 | 4 | 0x4000, 0x51) !== 0
export const giveBack = () => void drop(null, 1)
