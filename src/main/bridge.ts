import { randomBytes, timingSafeEqual } from 'node:crypto'
import { WebSocketServer, type WebSocket } from 'ws'
import { z } from 'zod'
import type { TabInfo } from './guard/rules'

const message = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), token: z.string().regex(/^[0-9a-f]{32}$/) }),
  z.object({ type: z.literal('tab'), domain: z.string().max(253), path: z.string().max(500) }),
  z.object({ type: z.literal('none') })
])

export const newToken = () => randomBytes(16).toString('hex')
const same = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}

/** Receives the active tab from the optional browser extension. Local connections with the pairing token only. */
export class Bridge {
  private server: WebSocketServer | null = null
  private paired = new Set<WebSocket>()

  constructor(private readonly onTab: (t: TabInfo | null) => void, private readonly onConnected: (on: boolean) => void) {}

  start(port: number, token: string): void {
    this.stop()
    const server = new WebSocketServer({
      host: '127.0.0.1', port, maxPayload: 2048,
      // Web pages can open local sockets too. Only extensions are let in.
      verifyClient: ({ origin }: { origin?: string }) => /^(moz|chrome)-extension:\/\//.test(origin ?? '')
    })
    server.on('error', () => this.onConnected(false))
    server.on('connection', (ws) => {
      const timer = setTimeout(() => ws.close(), 3000)
      ws.on('message', (raw) => {
        let m
        try {
          m = message.parse(JSON.parse(String(raw)))
        } catch {
          return ws.close()
        }
        if (m.type === 'hello') {
          if (!same(m.token, token)) return ws.close()
          clearTimeout(timer)
          this.paired.add(ws)
          ws.send('{"type":"paired"}')
          this.onConnected(true)
        } else if (!this.paired.has(ws)) ws.close()
        else this.onTab(m.type === 'tab' ? { domain: m.domain.toLowerCase(), path: m.path } : null)
      })
      ws.on('close', () => {
        clearTimeout(timer)
        if (this.paired.delete(ws) && this.paired.size === 0) {
          this.onTab(null)
          this.onConnected(false)
        }
      })
      ws.on('error', () => ws.close())
    })
    this.server = server
  }

  stop(): void {
    for (const c of this.server?.clients ?? []) c.terminate()
    this.server?.close()
    this.server = null
    this.paired.clear()
  }
}
