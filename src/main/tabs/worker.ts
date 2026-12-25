import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { parentPort } from 'node:worker_threads'
import { openTabs } from './session'

/** Reads on request, away from the main loop, because a session file can be many megabytes. Null means "nothing new". */
let seen = ''
const quiet = <T>(read: () => T[]): T[] => {
  try {
    return read()
  } catch {
    return []
  }
}
parentPort!.on('message', (roots: string[]) => {
  try {
    const newest = roots.flatMap((root) => quiet(() => readdirSync(root)).flatMap((profile) => {
      const file = join(root, profile, 'sessionstore-backups', 'recovery.jsonlz4')
      return quiet(() => [{ file, at: statSync(file).mtimeMs }])
    })).sort((a, b) => b.at - a.at)[0]
    if (!newest) return parentPort!.postMessage([])
    const key = `${newest.file}|${newest.at}`
    if (key === seen) return parentPort!.postMessage(null)
    const tabs = openTabs(readFileSync(newest.file))
    seen = key
    parentPort!.postMessage(tabs)
  } catch {
    // The browser may be writing right now. The next look is a few seconds away.
    parentPort!.postMessage(null)
  }
})
