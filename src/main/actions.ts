import type { Action } from '../shared/settings'
import type { Core } from './core'
import { isElevated } from './win32/windows'

export type IrisFn = Extract<Action, { type: 'iris' }>['fn']

/** Runs a configured action, on a given window or on the one in use. */
export function runAction(core: Core, a: Action, iris: (fn: IrisFn, target: number | null) => void, target: number | null = null): void {
  switch (a.type) {
    case 'hotkey':
      if (target !== null && target !== core.front?.hwnd) core.actuator.focus(target)
      warnIfAdmin(core, target ?? core.front?.hwnd ?? null)
      if (!core.actuator.keys(a.keys)) core.hint(`Unknown key: ${a.keys}`)
      return
    case 'app': {
      const name = a.target.toLowerCase().replace(/^.*[\\/]/, '').replace(/\.exe$/, '')
      const open = name ? core.windows.find((w) => w.process === `${name}.exe`) : undefined
      if (open) core.actuator.focus(open.hwnd)
      else if (!core.actuator.launch(a.target)) core.hint(`Could not open ${a.target}`)
      return
    }
    case 'url':
      core.actuator.launch(a.url)
      return
    case 'iris':
      iris(a.fn, target)
  }
}

/** Windows running as administrator ignore injected input. Say so instead of failing silently. */
export function warnIfAdmin(core: Core, hwnd: number | null): boolean {
  if (core.state.sim || hwnd === null || !isElevated(hwnd)) return false
  core.hint('This window runs as administrator. Use the mouse')
  return true
}
