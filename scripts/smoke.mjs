// Runs every feature once in the simulator and checks what it did. Usage: npm run smoke [-- air|gaze|lips|guard|keys]
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { open, wait } from './sim.mjs'

let failed = 0
const only = process.argv.slice(2)
const ok = (name, pass, detail = '') => {
  if (!pass) failed++
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${pass || !detail ? '' : `: ${JSON.stringify(detail)}`}`)
}
const until = async (fn, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(50)) if (await fn()) return true
  return false
}

const parts = {
  async air(t) {
    // Gaze off, so a pinch clicks instead of focusing the looked-at window.
    await t.set('features.gaze', false)
    const play = async (name, ms) => {
      await wait(2300)
      const before = (await t.log()).log.length
      await t.run(name)
      await wait(ms)
      const got = (await t.log()).log.slice(before)
      await t.sim({ hand: 'none', pinch: 'none', second: false })
      return got
    }
    const has = (got, ...want) => want.every((w) => got.some((l) => l.includes(w)))
    const click = await play('click', 2600)
    ok('pinch clicks', has(click, 'left down', 'left up'), click)
    const double = await play('doubleClick', 2200)
    ok('two pinches click twice', double.filter((l) => l.includes('left down')).length === 2, double)
    const right = await play('rightClick', 2000)
    ok('middle pinch right clicks', has(right, 'right down', 'right up'), right)
    const drop = await play('dropHand', 2600)
    ok('a lost hand lets go of the button', has(drop, 'left down', 'left up'), drop)
    const scroll = await play('scroll', 3200)
    ok('two fingers scroll', has(scroll, 'scroll'), scroll)
    const swipe = await play('swipe', 3000)
    ok('a swipe changes the app', has(swipe, 'alt+'), swipe)
    const wheel = await play('wheel', 3600)
    ok('the quick wheel runs an action', wheel.some((l) => !l.startsWith('move')), wheel)
    const zoom = await play('zoom', 3000)
    ok('two hands zoom', has(zoom, 'zoom'), zoom)
    await wait(2300)
    await t.run('drag')
    await wait(1500)
    await t.call('pause.toggle')
    await wait(200)
    const log = (await t.log()).log
    ok('pausing in a drag lets go', log.lastIndexOf('left up') > log.lastIndexOf('left down'), log.slice(-6))
    await t.call('pause.toggle')
  },
  async gaze(t) {
    await t.sim({ app: 'sheet', beside: 'notes' })
    await wait(600)
    await t.run('lookAside')
    const overlay = await t.page('overlay')
    ok('the looked-at window gets a frame', await until(() => overlay.evaluate(() => document.querySelector('.frame') !== null)))
    ok('looking alone changes nothing', !(await t.log()).log.some((l) => l.startsWith('focus')))
    await t.sim({ gazeX: 0.78, gazeY: 0.5, hand: 'palm' })
    await wait(900)
    await t.sim({ hand: 'point' })
    await wait(500)
    await t.sim({ pinch: 'index' })
    await wait(400)
    await t.sim({ pinch: 'none' })
    const log = (await t.log()).log
    ok('a pinch brings it forward without clicking', log.some((l) => l.startsWith('focus')) && !log.includes('left down'), log)
    await t.sim({ hand: 'none', gazeX: 0.3 })
    await t.set('gaze.autoFocus', true)
    await t.sim({ app: 'sheet', beside: 'notes' })
    await wait(900)
    const n = (await t.log()).log.length
    await t.sim({ gazeX: 0.78 })
    ok('auto focus works without a pinch', await until(async () => (await t.log()).log.slice(n).some((l) => l.startsWith('focus')), 3000))
  },
  async lips(t) {
    const heard = async (word) => {
      await t.run(`lips:${word}`)
      let seen = ''
      await until(async () => {
        const l = (await t.state()).lips
        if (l.phase === 'result') seen = l.text
        return seen !== ''
      }, 4000)
      await until(async () => (await t.state()).lips.phase === 'idle', 4000)
      return seen
    }
    const { commands } = (await t.state()).settings.lips
    let right = 0
    const wrong = []
    for (const c of commands.slice(0, 7)) {
      const got = await heard(c.id)
      if (got === c.label) right++
      else wrong.push([c.label, got])
    }
    ok('mouthed commands are recognized', right === 7, wrong)
    const other = await heard('completely different sentence')
    ok('unknown movements are rejected', other === "Didn't catch that", other)
  },
  async guard(t) {
    const session = async () => (await t.state()).session
    await t.call('session.start', { goal: 'Analysis 1, sheet 8', minutes: 50, mode: 'adaptive', places: ['laptop', 'paper'] })
    ok('work counts as focused', await until(async () => (await session())?.state === 'FOCUSED'))
    await t.sim({ app: 'instagram' })
    ok('a distraction gets a nudge', await until(async () => (await session()).step === 'nudge'))
    await t.run('skip:11')
    ok('then the screen dims', (await session()).step === 'dim', await session())
    await t.run('skip:12')
    ok('then a cover appears', await until(async () => (await session()).step === 'block' && t.app.windows().some((w) => w.url().endsWith('role=blocker'))))
    await t.call('session.backToWork')
    ok('back to work minimizes it and returns', await until(async () => (await t.log()).log.some((l) => l.startsWith('minimize')) && (await session()).step === 'none'))
    await t.sim({ app: 'instagram' })
    ok('the same distraction is covered at once, with a locked button', await until(async () => { const s = await session(); return s.step === 'block' && s.block.unlockAt > Date.now() }))
    await t.run('skip:40')
    await t.call('session.backToWork')
    await t.sim({ app: 'code', verdict: 'no' })
    ok('a confirmed "no" counts as off goal', await until(async () => (await session()).reason?.text.startsWith('Off goal'), 25_000), await session())
    ok('two checks were needed', (await t.state()).judge.log.filter((v) => v.verdict.onGoal === 'no').length >= 2)
    await t.call('session.wrong')
    ok('"That was wrong" becomes a rule', (await t.state()).settings.guard.rules.some((r) => r.source === 'correction'))
    await t.sim({ app: 'sheet', verdict: 'yes', face: false, idle: true })
    await wait(300)
    await t.run('skip:40')
    const away = await session()
    ok('no face pauses the timer without a strike', away.state === 'AWAY', away)
    await t.sim({ face: true, idle: false })
    await wait(300)
    ok('modes only get stricter', (await t.call('session.setMode', 'nudge'), (await session()).mode !== 'nudge'))
    await t.call('session.setMode', 'hardcore')
    ok('hardcore cannot be left with a click', (await t.call('session.end', { phrase: '' })) === false)
    await t.run('skip:4000')
    ok('the end asks how it went', (await session())?.phase === 'asking' || (await session())?.question !== null, await session())
  },
  async keys(t) {
    const { press } = await import('./keys.mjs')
    const s = await t.state()
    const free = (k) => !s.hotkeyProblems.includes(k)
    if (free('Ctrl+Alt+Space')) {
      press([0x11, 0x12, 0x20])
      ok('Ctrl+Alt+Space pauses', await until(async () => (await t.state()).paused, 2000))
    } else console.log('skip Ctrl+Alt+Space: another program owns it here, the fallback reads the keys instead')
    await t.call('session.start', { goal: 'Test', minutes: 50, mode: 'hardcore', places: ['laptop'] })
    await t.sim({ app: 'instagram' })
    await until(async () => (await t.state()).session?.step === 'block')
    const gone = new Promise((r) => t.proc.once('exit', () => r(true)))
    press([0x11, 0x12, 0x10, 0x51])
    ok('Ctrl+Alt+Shift+Q quits in hardcore, cover included', await Promise.race([gone, wait(4000).then(() => false)]))
  },
  async fallback(t) {
    const { press, giveBack } = await import('./keys.mjs')
    ok('a taken shortcut is reported', (await t.state()).hotkeyProblems.includes('Ctrl+Alt+Shift+Q'))
    const gone = new Promise((r) => t.proc.once('exit', () => r(true)))
    press([0x11, 0x12, 0x10, 0x51])
    ok('Ctrl+Alt+Shift+Q quits even if another program owns it', await Promise.race([gone, wait(4000).then(() => false)]))
    giveBack()
  }
}

async function part(name) {
  if (name === 'fallback') (await import('./keys.mjs')).steal()
  const t = await open()
  try {
    await parts[name](t)
    // Nothing but plain JSON may reach the disk, and no picture or sound ever.
    const files = existsSync(t.data) ? readdirSync(t.data, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()) : []
    const media = files.filter((f) => /\.(png|jpe?g|webp|bmp|gif|webm|mp4|wav|ogg)$/i.test(f.name) || /^(\x89PNG|\xff\xd8\xff|RIFF|\x1aE\xdf\xa3)/.test(head(join(f.parentPath, f.name))))
    ok(`${name}: no media file on disk`, media.length === 0, media.map((f) => f.name))
    ok(`${name}: no page errors`, t.errors.length === 0, t.errors)
  } finally {
    await t.close()
  }
}
const head = (file) => { try { return readFileSync(file).subarray(0, 8).toString('latin1') } catch { return '' } }

// Only one instance can own the global shortcuts, so that part runs alone.
const names = only.length ? only : Object.keys(parts)
await Promise.all(names.filter((n) => n !== 'keys' && n !== 'fallback').map(part))
for (const n of ['keys', 'fallback']) if (names.includes(n)) await part(n)
process.exitCode = failed ? 1 : 0
