import type { Rect } from '../../shared/signals'
import type { WindowInfo } from '../guard/rules'
import * as w from './api'
import { mouseEvent, send } from './input'

const text = Buffer.alloc(1024)
const long = Buffer.alloc(65536)
const small = Buffer.alloc(16)
const rectBuf = Buffer.alloc(16)

const str = (fn: (h: number, b: Buffer, n: number) => number, hwnd: number) => text.toString('utf16le', 0, fn(hwnd, text, 512) * 2)
export const titleOf = (hwnd: number) => str(w.GetWindowTextW, hwnd)

const paths = new Map<number, { path: string; at: number }>()
function processPath(pid: number): string {
  const hit = paths.get(pid)
  // Process ids are reused, so entries expire.
  if (hit && Date.now() - hit.at < 60_000) return hit.path
  let path = ''
  const h = w.OpenProcess(0x1000, false, pid)
  if (h) {
    small.writeUInt32LE(32767, 0)
    if (w.QueryFullProcessImageNameW(h, 0, long, small)) path = long.toString('utf16le', 0, small.readUInt32LE(0) * 2)
    w.CloseHandle(h)
  }
  if (paths.size > 500) paths.clear()
  paths.set(pid, { path, at: Date.now() })
  return path
}

export function pidOf(hwnd: number): number {
  w.GetWindowThreadProcessId(hwnd, small)
  return small.readUInt32LE(0)
}

/** The visible frame without the invisible resize border, in physical pixels. */
export function frameOf(hwnd: number): Rect | null {
  if (w.DwmGetWindowAttribute(hwnd, 9, rectBuf, 16) !== 0 && !w.GetWindowRect(hwnd, rectBuf)) return null
  const [l, t, r, b] = [0, 4, 8, 12].map((o) => rectBuf.readInt32LE(o)) as [number, number, number, number]
  return { x: l, y: t, width: r - l, height: b - t }
}

function isCloaked(hwnd: number): boolean {
  return w.DwmGetWindowAttribute(hwnd, 14, small, 4) === 0 && small.readUInt32LE(0) !== 0
}

const SHELL = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'NotifyIconOverflowWindow', 'TopLevelWindowForOverflowXamlIsland', 'XamlExplorerHostIslandWindow'])

const contains = (r: Rect, x: number, y: number) => x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height

/** Share of `r` that is on a display and not under any of `above`, measured on a grid. */
export function visibleShare(r: Rect, above: Rect[], displays: Rect[]): number {
  let seen = 0
  for (let i = 0; i < 12; i++)
    for (let j = 0; j < 8; j++) {
      const x = r.x + ((i + 0.5) / 12) * r.width
      const y = r.y + ((j + 0.5) / 8) * r.height
      if (displays.some((d) => contains(d, x, y)) && !above.some((a) => contains(a, x, y))) seen++
    }
  return seen / 96
}

/** Real app windows, topmost first, without cloaked, tool, shell and our own windows. */
export function listWindows(displays: Rect[], ownPids: Set<number>): WindowInfo[] {
  const handles: number[] = []
  w.EnumWindows((h: number) => {
    handles.push(Number(h))
    return true
  }, 0)
  const front = w.GetForegroundWindow()
  const above: Rect[] = []
  const out: WindowInfo[] = []
  for (const hwnd of handles) {
    if (!w.IsWindowVisible(hwnd)) continue
    const ex = w.GetWindowLongW(hwnd, -20)
    if ((ex & 0x80) !== 0 && (ex & 0x40000) === 0) continue
    if (isCloaked(hwnd)) continue
    const title = titleOf(hwnd)
    if (!title || SHELL.has(str(w.GetClassNameW, hwnd))) continue
    let pid = pidOf(hwnd)
    if (ownPids.has(pid)) continue
    // Store apps all live in a frame of Windows. The app itself is the window inside.
    if (processPath(pid).toLowerCase().endsWith('\\applicationframehost.exe')) pid = pidOf(Number(w.FindWindowExW(hwnd, 0, 'Windows.UI.Core.CoreWindow', null)) || hwnd)
    const rect = frameOf(hwnd)
    if (!rect || rect.width < 40 || rect.height < 40) continue
    const minimized = w.IsIconic(hwnd)
    const path = processPath(pid)
    const visible = minimized ? 0 : visibleShare(rect, above, displays)
    out.push({
      hwnd, pid, path, title, rect, visible,
      process: path.slice(path.lastIndexOf('\\') + 1).toLowerCase(),
      state: hwnd === front ? 'front' : minimized ? 'minimized' : visible > 0.2 ? 'visible' : 'covered',
      maximized: w.IsZoomed(hwnd)
    })
    // Layered windows may be see-through, so they are not counted as hiding anything.
    if (!minimized && (ex & 0x80000) === 0) above.push(rect)
  }
  return out
}

const PROTECTED = new Set(['taskmgr.exe', 'explorer.exe', 'dwm.exe', 'csrss.exe', 'winlogon.exe', 'lockapp.exe', 'logonui.exe', 'consent.exe', 'systemsettings.exe', 'searchhost.exe', 'startmenuexperiencehost.exe', 'shellexperiencehost.exe', 'applicationframehost.exe', 'securityhealthsystray.exe', 'sechealthui.exe', 'textinputhost.exe', 'narrator.exe', 'magnify.exe', 'osk.exe', 'voiceaccess.exe', 'livecaptions.exe', 'utilman.exe', 'nvda.exe', 'jfw.exe'])
/** Windows itself, Task Manager and accessibility tools are never covered or judged. */
export const isProtected = (process: string) => PROTECTED.has(process)

export function focusWindow(hwnd: number): boolean {
  if (!w.IsWindow(hwnd)) return false
  if (w.IsIconic(hwnd)) w.ShowWindowAsync(hwnd, 9)
  // Windows only lets the process that made the last input change the foreground; an empty mouse move counts.
  send([mouseEvent(0x0001)])
  w.SetForegroundWindow(hwnd)
  return w.GetForegroundWindow() === hwnd
}
/** SW_SHOWMINNOACTIVE: out of the way, nothing closed, nothing lost. */
export const minimizeWindow = (hwnd: number): boolean => w.IsWindow(hwnd) && (w.ShowWindowAsync(hwnd, 7), true)

const elevated = new Map<number, boolean>()
/** Admin windows ignore injected input, so the user gets a hint instead of silence. */
export function isElevated(hwnd: number): boolean {
  const pid = pidOf(hwnd)
  const hit = elevated.get(pid)
  if (hit !== undefined) return hit
  if (elevated.size > 200) elevated.clear()
  let result = false
  const p = w.OpenProcess(0x1000, false, pid)
  if (p) {
    const token = Buffer.alloc(8)
    if (w.OpenProcessToken(p, 0x0008, token)) {
      const h = Number(token.readBigInt64LE(0))
      const info = Buffer.alloc(4)
      if (w.GetTokenInformation(h, 20, info, 4, small)) result = info.readUInt32LE(0) !== 0
      w.CloseHandle(h)
    } else result = true // Reading the token of a higher-integrity process is refused.
    w.CloseHandle(p)
  }
  elevated.set(pid, result)
  return result
}

export function exclusiveFullscreen(): boolean {
  return w.SHQueryUserNotificationState(small) === 0 && small.readInt32LE(0) === 3
}

export function idleMs(): number {
  const b = Buffer.alloc(8)
  b.writeUInt32LE(8, 0)
  if (!w.GetLastInputInfo(b)) return 0
  return (w.GetTickCount() - b.readUInt32LE(4)) >>> 0
}

export function cursorPos(): { x: number; y: number } {
  w.GetCursorPos(small)
  return { x: small.readInt32LE(0), y: small.readInt32LE(4) }
}
/** Whether Windows leaves this window of our own out of every capture (WDA_EXCLUDEFROMCAPTURE). */
export const leftOut = (hwnd: number): boolean => w.GetWindowDisplayAffinity(hwnd, small) && small.readUInt32LE(0) === 0x11
/** Waits until Windows has put the screen together twice, so a change made before is on it. Does not block. */
export async function redrawn(): Promise<void> {
  for (let i = 0; i < 2; i++) await new Promise<void>((done) => w.DwmFlush.async(() => done()))
}
export const keyDown = (vk: number) => (w.GetAsyncKeyState(vk) & 0x8000) !== 0

/** Physical pixels per centimetre of the primary display. */
export function pixelsPerCm(at: { x: number; y: number }): number {
  const x = Buffer.alloc(4)
  const y = Buffer.alloc(4)
  const monitor = w.MonitorFromPoint((BigInt(Math.round(at.y)) << 32n) | BigInt.asUintN(32, BigInt(Math.round(at.x))), 2)
  // 2 asks for the true density, which follows from the size the display reports.
  const dpi = w.GetDpiForMonitor(monitor, 2, x, y) === 0 ? x.readUInt32LE() : 0
  return dpi > 40 && dpi < 800 ? dpi / 2.54 : 64
}

export const launch = (target: string): boolean => Number(w.ShellExecuteW(0, 'open', target, null, null, 1)) > 32
