const api = globalThis.browser ?? chrome
const [token, port, output] = ['#token', '#port', 'output'].map((s) => document.querySelector(s))

async function show() {
  output.textContent = (await api.storage.session.get('status')).status ?? ''
}
document.querySelector('form').addEventListener('submit', (e) => {
  e.preventDefault()
  output.textContent = 'Connecting…'
  void api.storage.local.set({ token: token.value.trim(), port: Number(port.value), at: Date.now() })
})
api.storage.session.onChanged.addListener(show)
void api.storage.local.get(['token', 'port']).then((s) => {
  token.value = s.token ?? ''
  port.value = s.port ?? 47811
})
void show()
