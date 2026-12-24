// Sends the domain and path of the active tab to Iris on 127.0.0.1. No queries, no titles, no page content,
// and nothing at all about private windows.
const api = globalThis.browser ?? chrome
const DEFAULT_PORT = 47811
let socket = null
let paired = false
let focused = true

const status = (text) => api.storage.session.set({ status: text })

const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
async function proofOf(token, side, ours, theirs) {
  const text = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', text.encode(token), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', key, text.encode(`${side}:${ours}:${theirs}`)))
}

async function connect() {
  if (socket) return
  const { token, port = DEFAULT_PORT } = await api.storage.local.get(['token', 'port'])
  if (!token || socket) return token ? undefined : status('Not paired yet.')
  const ws = new WebSocket(`ws://127.0.0.1:${port}`)
  socket = ws
  // Iris has to prove that it knows the code before it learns anything. The code itself is never sent.
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)))
  let proved = false
  ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', nonce }))
  ws.onmessage = async ({ data }) => {
    try {
      const m = JSON.parse(data)
      if (m.type === 'challenge' && !proved && m.proof === await proofOf(token, 'iris', nonce, m.nonce)) {
        proved = true
        ws.send(JSON.stringify({ type: 'proof', proof: await proofOf(token, 'tab', nonce, m.nonce) }))
      } else if (m.type === 'paired' && proved && socket === ws) {
        paired = true
        void status('Connected to Iris.')
        void report()
      } else ws.close()
    } catch {
      ws.close()
    }
  }
  ws.onclose = () => {
    if (socket !== ws) return
    void status(paired ? 'Iris is not running.' : 'No connection. Is Iris running, and is the code right?')
    socket = null
    paired = false
  }
}

async function report() {
  if (!paired || socket?.readyState !== WebSocket.OPEN) return
  const [tab] = focused ? await api.tabs.query({ active: true, lastFocusedWindow: true }) : []
  let message = { type: 'none' }
  if (tab?.url && !tab.incognito && /^https?:/.test(tab.url)) {
    const u = new URL(tab.url)
    message = { type: 'tab', domain: u.hostname.slice(0, 253), path: u.pathname.slice(0, 500) }
  }
  socket.send(JSON.stringify(message))
}

api.tabs.onActivated.addListener(report)
api.tabs.onUpdated.addListener((_id, change) => void (change.url && report()))
api.windows.onFocusChanged.addListener((id) => {
  focused = id !== api.windows.WINDOW_ID_NONE
  void report()
})
api.storage.onChanged.addListener((_c, area) => {
  if (area !== 'local') return
  const old = socket
  socket = null
  paired = false
  old?.close()
  void connect()
})
// Traffic every 20 seconds keeps the worker alive while connected; the alarm wakes it to reconnect.
setInterval(report, 20_000)
api.alarms.create('connect', { periodInMinutes: 0.5 })
api.alarms.onAlarm.addListener(connect)
api.runtime.onInstalled.addListener(({ reason }) => void (reason === 'install' && api.runtime.openOptionsPage()))
void connect()
