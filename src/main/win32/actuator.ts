import { clipboard, ClipboardItem } from 'electron'
import type { Button } from '../../engine/hand'
import type { Point } from '../../shared/signals'
import { buttonEvent, comboEvents, moveEvent, send, wheelEvent } from './input'
import { cursorPos, focusWindow, keyDown, launch, minimizeWindow } from './windows'

/** Everything Iris can do to Windows. The simulator swaps in a recorder, so scripted hands never touch the real desktop. */
export interface Actuator {
  cursor(): Point
  moveTo(p: Point): void
  button(b: Button, down: boolean): void
  wheel(delta: number): void
  zoom(steps: number): void
  keys(combo: string): boolean
  focus(hwnd: number): boolean
  minimize(hwnd: number): boolean
  launch(target: string): boolean
  /** Puts text where the cursor is. Asks `wanted` once more right before it does. */
  type(text: string, wanted: () => boolean): Promise<boolean>
}

export const realActuator: Actuator = {
  cursor: cursorPos,
  moveTo: (p) => void send([moveEvent(p)]),
  button: (b, down) => void send([buttonEvent(b, down)]),
  wheel: (d) => void send([wheelEvent(d)]),
  zoom: (n) => {
    const [down, up] = comboEvents('ctrl')!
    send([down!, wheelEvent(n * 120), up!])
  },
  keys: (c) => {
    const e = comboEvents(c)
    return e !== null && send(e)
  },
  focus: focusWindow,
  minimize: minimizeWindow,
  launch,
  /** Pastes through the clipboard and puts back what was there. */
  type: async (text, wanted) => {
    // The shortcut may still be held down.
    for (let i = 0; i < 40 && [0x11, 0x12, 0x10].some(keyDown); i++) await wait(25)
    const before = await Promise.all((await clipboard.read()).map(copyItem))
    if (!wanted()) return false
    await clipboard.writeText(text)
    const sent = realActuator.keys('ctrl+v')
    await wait(400)
    // Something else was copied in the meantime; leave it alone.
    if ((await clipboard.readText()) !== text) return sent
    if (before.length > 0) await clipboard.write(before)
    else clipboard.clear()
    return sent
  }
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
/** Reads every format now, because the original item is gone once the clipboard changes. */
async function copyItem(item: ClipboardItem): Promise<ClipboardItem> {
  return new ClipboardItem(Object.fromEntries(await Promise.all(item.types.map(async (t) => [t, await item.getType(t)] as const))))
}

export class RecordingActuator implements Actuator {
  log: string[] = []
  pos: Point
  constructor(start: Point) {
    this.pos = start
  }
  private add(s: string): void {
    this.log = [...this.log.slice(-999), s]
  }
  cursor = () => this.pos
  moveTo = (p: Point) => void (this.pos = p)
  button = (b: Button, down: boolean) => this.add(`${b} ${down ? 'down' : 'up'}`)
  wheel = (d: number) => this.add(`scroll ${Math.round(d)}`)
  zoom = (n: number) => this.add(`zoom ${n}`)
  keys = (c: string) => (this.add(`keys ${c}`), comboEvents(c) !== null)
  focus = (h: number) => (this.add(`focus ${h}`), true)
  minimize = (h: number) => (this.add(`minimize ${h}`), true)
  launch = (t: string) => (this.add(`launch ${t}`), true)
  type = (t: string, wanted: () => boolean) => Promise.resolve(wanted() && (this.add(`type ${t}`), true))
}
