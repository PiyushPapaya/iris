import { protocol, session } from 'electron'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { Readable } from 'node:stream'

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }

/** Must run before the app is ready. Pages, models and WASM all come from this local scheme. */
export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: 'iris', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }])
}

export interface Roots { app: string; res: string; models: string }

export function resolveAsset(url: string, roots: Roots): string | null {
  const u = new URL(url)
  if (u.host !== 'app') return null
  const path = decodeURIComponent(u.pathname)
  const [root, rest] = path.startsWith('/res/') ? [roots.res, path.slice(5)] : path.startsWith('/models/') ? [roots.models, path.slice(8)] : [roots.app, path.slice(1)]
  const file = normalize(join(root, rest))
  return file.startsWith(normalize(root) + sep) ? file : null
}

/** Serves local files, and refuses every other network request from every window. */
export function setupSession(roots: Roots, devOrigin: string | null, onRefused?: (url: string) => void): void {
  protocol.handle('iris', async (req) => {
    const file = resolveAsset(req.url, roots)
    const info = file ? await stat(file).catch(() => null) : null
    if (!file || !info?.isFile()) return new Response(null, { status: 404 })
    return new Response(Readable.toWeb(createReadStream(file, { highWaterMark: 1 << 20 })) as ReadableStream, {
      headers: { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Length': String(info.size), 'Access-Control-Allow-Origin': '*' }
    })
  })
  const devHost = devOrigin ? new URL(devOrigin).host : null
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => {
    const u = new URL(d.url)
    const ok = ['iris:', 'blob:', 'data:', 'devtools:', 'file:', 'chrome-extension:'].includes(u.protocol) || (devHost !== null && u.host === devHost)
    if (!ok) onRefused?.(d.url)
    cb({ cancel: !ok })
  })
}
