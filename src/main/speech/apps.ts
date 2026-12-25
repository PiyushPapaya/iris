import { execFile } from 'node:child_process'
import { plain } from '../../engine/words'

export interface InstalledApp { name: string; id: string }

/** Asks Windows once for everything in the Start menu. The command is fixed; nothing spoken ever gets here. */
const ASK = '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ConvertTo-Json -Compress'
export function installedApps(): Promise<InstalledApp[]> {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ASK], { windowsHide: true, timeout: 20_000, maxBuffer: 4e6 }, (error, out) => {
      try {
        resolve(error ? [] : usable(JSON.parse(out) as { Name: string; AppID: string }[]))
      } catch {
        resolve([])
      }
    })
  })
}
/** Links, manuals and uninstallers are in the Start menu too, but nobody means them. */
export const usable = (all: { Name: string; AppID: string }[]): InstalledApp[] =>
  all.filter((a) => a.Name && a.AppID && !/^(\w[\w-]+:|\\\\)/.test(a.AppID) && !/\.(chm|pdf|html?|txt|url)$/i.test(a.AppID) && !/uninstall|deinstall/i.test(a.Name)).map((a) => ({ name: a.Name, id: a.AppID }))
/** Only ever an entry of the Start menu, never a file or an address. */
export const launchTarget = (id: string): string => `shell:AppsFolder\\${id}`

/** The window of an app that is already open. */
export function openWindow<W extends { process: string }>(windows: W[], a: InstalledApp): W | undefined {
  const words = plain(a.name).split(/[^a-z0-9]+/).filter(Boolean)
  return windows.find((w) => {
    const base = plain(w.process.replace(/\.exe$/, ''))
    return base.length >= 3 && (words.includes(base) || words.join('') === base || a.id.toLowerCase().endsWith(`\\${w.process}`))
  })
}
