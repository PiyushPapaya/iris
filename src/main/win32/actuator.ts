import type { Button } from '../../engine/hand'
import type { Point } from '../../shared/signals'
import { buttonEvent, comboEvents, moveEvent, send, wheelEvent } from './input'
import { cursorPos, focusWindow, launch, minimizeWindow } from './windows'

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
  launch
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
}
