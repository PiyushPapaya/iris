import { BrowserWindow, screen, type BrowserWindowConstructorOptions } from 'electron'
import { join } from 'node:path'
import { APP_NAME } from '../../shared/app'
import type { WindowRole } from '../../shared/ipc'

/** The pill window is larger than the pill, so panels can grow out of it. Empty areas let clicks through. */
export const PILL = { width: 760, height: 560 }

export class WindowFactory {
  readonly roles = new Map<number, WindowRole>()

  /** Design reviews run beside the visible desktop, so they never cover it. */
  private readonly aside = process.env['IRIS_ASIDE'] ? 20_000 : 0

  constructor(private readonly devUrl: string | null, private readonly icon: string, /** Hides Iris from screen captures, including its own. */ private readonly shield: boolean) {}

  place(win: BrowserWindow, b: Electron.Rectangle): void {
    win.setBounds({ ...b, x: b.x + this.aside })
  }

  private make(role: WindowRole, o: BrowserWindowConstructorOptions): BrowserWindow {
    const win = new BrowserWindow({
      show: false, title: APP_NAME, icon: this.icon, ...o,
      webPreferences: { preload: join(__dirname, '../preload/index.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, additionalArguments: [`--iris-role=${role}`], ...o.webPreferences }
    })
    if (this.aside && o.x !== undefined) this.place(win, { x: o.x, y: o.y ?? 0, width: o.width!, height: o.height! })
    const id = win.webContents.id
    this.roles.set(id, role)
    win.on('closed', () => this.roles.delete(id))
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    if (this.shield && !['vision', 'model', 'dev'].includes(role)) win.setContentProtection(true)
    void win.loadURL(`${this.devUrl ?? 'iris://app/index.html'}?role=${role}`)
    return win
  }

  /** Transparent, above everything, never focused, never in the taskbar. */
  private layer(role: WindowRole, bounds: Electron.Rectangle, o: BrowserWindowConstructorOptions = {}): BrowserWindow {
    const win = this.make(role, {
      ...bounds, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, resizable: false, movable: false, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, focusable: false, thickFrame: false, roundedCorners: false, ...o, webPreferences: { backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' }
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    return win
  }

  pill(): BrowserWindow {
    const win = this.layer('pill', pillBounds())
    win.setIgnoreMouseEvents(true, { forward: true })
    win.once('ready-to-show', () => win.showInactive())
    return win
  }
  overlay(bounds: Electron.Rectangle): BrowserWindow {
    const win = this.layer('overlay', bounds)
    win.setIgnoreMouseEvents(true)
    win.once('ready-to-show', () => win.showInactive())
    return win
  }
  blocker(bounds: Electron.Rectangle): BrowserWindow {
    return this.layer('blocker', bounds)
  }
  calibration(bounds: Electron.Rectangle): BrowserWindow {
    const win = this.layer('calibration', bounds, { focusable: true, transparent: false, backgroundColor: '#000000' })
    win.once('ready-to-show', () => win.show())
    return win
  }
  control(): BrowserWindow {
    const win = this.make('control', {
      ...(this.aside ? { x: 0, y: 0 } : {}), width: 1040, height: 720, minWidth: 880, minHeight: 600, backgroundMaterial: 'acrylic', backgroundColor: '#00000000', autoHideMenuBar: true,
      titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#ffffff', height: 40 }
    })
    win.once('ready-to-show', () => win.show())
    return win
  }
  dev(): BrowserWindow {
    const win = this.make('dev', { width: 440, height: 860, x: 24, y: 90, backgroundColor: '#0b0b0c', autoHideMenuBar: true })
    win.once('ready-to-show', () => win.showInactive())
    return win
  }
  hidden(role: 'vision' | 'model'): BrowserWindow {
    const look: BrowserWindowConstructorOptions = role === 'vision' ? { backgroundColor: '#000000', titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#ffffff', height: 40 } } : {}
    return this.make(role, { width: 320, height: 240, skipTaskbar: true, ...look, webPreferences: { backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } })
  }
}

export function pillBounds(): Electron.Rectangle {
  const b = screen.getPrimaryDisplay().bounds
  return { x: Math.round(b.x + (b.width - PILL.width) / 2), y: b.y, width: PILL.width, height: PILL.height }
}
