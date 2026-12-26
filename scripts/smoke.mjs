// Runs every feature once in the simulator and checks what it did. Usage: npm run smoke [-- air|face|fist|teach|own|teachPause|posture|lap|scroll|room|gaze|displays|lips|dictation|voice|guard|company|record|keys]
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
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
    await t.set('air.unsure', ['swipeLeft'])
    ok('a gesture that failed its measurement does nothing', !has(await play('swipe', 3000), 'alt+'))
    await t.set('air.unsure', [])
    const swipe = await play('swipe', 3000)
    ok('a swipe changes the app', has(swipe, 'alt+'), swipe)
    const up = await play('swipeUp', 3000)
    ok('a swipe up turns the page', has(up, 'scroll'), up)
    const wheel = await play('wheel', 3600)
    ok('the quick wheel runs an action', wheel.some((l) => !l.startsWith('move')), wheel)
    const zoom = await play('zoom', 3000)
    ok('two hands zoom', has(zoom, 'zoom'), zoom)
    await wait(2300)
    const thumbs = async () => { const n = (await t.log()).log.length; await t.sim({ hand: 'thumbUp', handX: 0.8, handY: 0.6 }); await wait(1500); await t.sim({ hand: 'none' }); return (await t.log()).log.slice(n) }
    ok('a thumb up does nothing until it has an action', (await thumbs()).every((l) => l.startsWith('move')))
    await t.set('air.signs.thumbUp', { type: 'hotkey', keys: 'ctrl+shift+t' })
    await wait(1200)
    const thumb = await thumbs()
    ok('and then does it once', thumb.filter((l) => l.includes('ctrl+shift+t')).length === 1, thumb)
    await wait(2300)
    await t.run('drag')
    await wait(1500)
    await t.call('pause.toggle')
    await wait(200)
    const log = (await t.log()).log
    ok('pausing in a drag lets go', log.lastIndexOf('left up') > log.lastIndexOf('left down'), log.slice(-6))
    await t.call('pause.toggle')
  },
  async face(t) {
    const did = async (name) => { const n = (await t.log()).log.length; await t.run(name); await wait(2400); return (await t.log()).log.slice(n).filter((l) => l.includes('ctrl+shift+')) }
    const none = [...await did('browsUp'), ...await did('mouthOpen')]
    ok('a face sign does nothing until it has an action', none.length === 0, none)
    await t.set('face.signs.browsUp', { type: 'hotkey', keys: 'ctrl+shift+b' })
    const up = await did('browsUp')
    ok('and then does it once', up.length === 1 && up[0].includes('ctrl+shift+b'), up)
    const other = await did('mouthOpen')
    ok('another sign stays quiet', other.length === 0, other)
    await t.control.evaluate(() => window.iris.call('air.teach', 'face'))
    ok('the training opens', (await t.state()).teach?.lesson === 'face')
    if (process.env.SHOT) await t.control.screenshot({ path: join(process.env.SHOT, 'face.png') })
    await t.call('air.teach', 'close')
  },
  async room(t) {
    const lies = { Window: '-150,40,120', TV: '60,50,250' }
    const room = async () => (await t.state()).room
    const space = () => t.call('room.step', 'go')
    const recorded = async (n) => until(async () => { const r = (await room()).run; return r === null || r.over || r.index > n || r.problem !== null }, 8000)
    // Beside every display.
    await t.sim({ gazeX: 5, gazeY: 3 })
    for (const [name, kind] of [['Window', 'window'], ['TV', 'tv']]) {
      await t.call('room.add', { kind, name })
      await t.sim({ aim: lies[name] })
      for (const [i, headX] of [0, -20, 20].entries()) {
        await t.sim({ headX })
        if (name === 'TV' && i === 0) { await t.sim({ aim: '' }); await space(); ok('without eyes it asks again', await until(async () => (await room()).run.problem !== null, 8000)); await t.sim({ aim: lies[name] }) }
        await space()
        await recorded(i)
      }
      ok(`${name} is learned from three head positions`, (await room()).run?.over === true && (await room()).places.some((p) => p.name === name), await room())
      await space()
    }
    await t.sim({ headX: 6 })
    const named = async () => { const id = await t.control.evaluate(() => new Promise((r) => { const off = window.iris.on('live', (l) => { off(); r(l.room.place) }) })); return (await room()).places.find((p) => p.id === id)?.name ?? null }
    await wait(1200)
    ok('a look at the TV is named', await until(async () => (await named()) === 'TV', 3000), await named())
    await t.sim({ aim: '20,-60,10' })
    await wait(1200)
    ok('a look at nothing known is not', (await named()) === null, await named())
    await t.sim({ aim: lies.TV })
    await t.control.click('text=Gaze')
    await wait(500)
    if (process.env.SHOT) { await t.control.screenshot({ path: join(process.env.SHOT, 'room.png'), fullPage: true }); await t.control.locator('text=In the room').scrollIntoViewIfNeeded(); await t.control.screenshot({ path: join(process.env.SHOT, 'room2.png') }) }
    const shown = (await t.state()).gaze.surfaces.filter((s) => s.kind === 'display')
    const middle = ({ rect: r }) => ({ gazeX: (r.x + r.width / 2 - shown[0].rect.x) / shown[0].rect.width, gazeY: (r.y + r.height / 2 - shown[0].rect.y) / shown[0].rect.height })
    await t.call('room.test')
    for (let i = 0; i < 10; i++) {
      const { run } = await room()
      await t.sim(!lies[run.name] ? { ...middle(shown.find((s) => s.name === run.name)), aim: '0,-10,0' } : { gazeX: 5, gazeY: 3, aim: lies[run.name] })
      await space()
      if (i === 0 && process.env.SHOT) await t.control.screenshot({ path: join(process.env.SHOT, 'roomrun.png') })
      await recorded(i)
    }
    ok('ten named places are measured', (await room()).test?.right >= 9, (await room()).test)
    ok('and saved', existsSync(join(t.data, 'room.json')))
  },
  async gaze(t) {
    await t.sim({ app: 'sheet', beside: 'notes' })
    await wait(600)
    await t.run('lookAside')
    const overlays = t.app.windows().filter((w) => w.url().endsWith('role=overlay'))
    ok('the looked-at window gets a frame', await until(async () => (await Promise.all(overlays.map((w) => w.evaluate(() => document.querySelector('.frame') !== null)))).includes(true)))
    ok('looking alone changes nothing', !(await t.log()).log.some((l) => l.startsWith('focus')))
    await t.sim({ gazeX: 0.78, gazeY: 0.5, hand: 'point' })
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
  async fist(t) {
    await t.set('features.gaze', false)
    await t.sim({ hand: 'palm' })
    await until(async () => (await t.state()).air.engaged)
    // The wheel opens on the display with the cursor, whichever that is.
    const wheel = async () => (await Promise.all(t.app.windows().filter((w) => w.url().endsWith('role=overlay')).map((w) => w.evaluate(() => document.body.innerText.includes('Next tab'))))).includes(true)
    await t.sim({ hand: 'fist' })
    ok('a fist opens the quick wheel', await until(wheel, 3000))
    const n = (await t.log()).log.length
    for (let i = 1; i <= 10; i++) {
      await t.sim({ handY: 0.6 - i * 0.012 })
      await wait(40)
    }
    await t.sim({ hand: 'palm' })
    ok('opening the hand runs the action', await until(async () => (await t.log()).log.slice(n).some((l) => l.includes('ctrl+tab')), 3000), (await t.log()).log.slice(n))
    ok('and closes the wheel', await until(async () => !(await wheel())))
  },
  async teach(t) {
    await t.sim({ hand: 'palm' })
    await t.control.click('nav button:has-text("Air")')
    await t.control.locator('.set', { hasText: 'Teach my hand' }).locator('button', { hasText: 'Start' }).click()
    await t.control.locator('h1', { hasText: 'Relaxed hand' }).waitFor()
    ok('hand control rests while teaching', await until(async () => !(await t.state()).air.engaged))
    if (process.env.SHOT) await t.control.screenshot({ path: join(process.env.SHOT, 'teach.png') })
    const signs = ['none', 'palm', 'fist', 'two', 'point', 'index', 'middle', 'pinky']
    await t.sim({ hand: 'none' })
    await t.control.keyboard.press('Space')
    ok('a missing hand is noticed', await until(async () => (await t.state()).teach?.problem, 9000))
    for (let i = 0; i < 16; i++) {
      const sign = signs[i % 8]
      // The simulator has no relaxed hand; a low moving palm has to do.
      await t.sim(i % 8 < 5 ? { hand: sign === 'none' ? 'palm' : sign, pinch: 'none' } : { hand: 'point', pinch: sign })
      await t.control.keyboard.press('Space')
      await until(async () => { const x = (await t.state()).teach; return x.phase === 'done' || (x.step === i + 1 && x.phase === 'ready') }, 9000)
    }
    const end = (await t.state()).teach
    ok('two rounds end with a measured result', end?.phase === 'done' && end.result.length === 8, end)
    await t.control.locator('button', { hasText: 'Done' }).waitFor()
    if (process.env.SHOT) await t.control.screenshot({ path: join(process.env.SHOT, 'teach-done.png') })
    await t.control.click('text=Done')
    ok('and the page returns', await until(async () => (await t.state()).teach === null))
  },
  async own(t) {
    const teach = async () => (await t.state()).teach
    await t.sim({ hand: 'point', handY: 0.5 })
    await t.control.click('nav button:has-text("Air")')
    await t.control.locator('button', { hasText: 'New gesture' }).click()
    await t.control.fill('input[aria-label="Name"]', 'Fist down')
    await t.control.fill('input[aria-label="Action"]', 'ctrl+shift+t')
    if (process.env.SHOT) await t.control.screenshot({ path: join(process.env.SHOT, 'own-form.png') })
    await t.control.locator('button', { hasText: 'Teach' }).last().click()
    await t.control.locator('h1', { hasText: 'Fist down' }).waitFor()
    // A fist that moves down after every sound, and back up.
    const down = async () => {
      for (let i = 0; i <= 8; i++) { await t.sim({ hand: 'fist', handY: 0.5 + i * 0.03 }); await wait(45) }
      await wait(250)
      await t.sim({ hand: 'point', handY: 0.5 })
    }
    const five = async (step) => {
      await t.control.keyboard.press('Space')
      for (let n = 1; n <= 5; n++) {
        await until(async () => (await teach())?.cue === n, 4000)
        if (n === 2 && process.env.SHOT) await t.control.screenshot({ path: join(process.env.SHOT, 'own-cue.png') })
        await wait(250)
        await down()
      }
      await until(async () => { const x = await teach(); return x.phase !== 'recording' && (x.step === step || x.problem) }, 5000)
    }
    await five(1)
    ok('five examples are taken', (await teach()).step === 1, await teach())
    await t.control.keyboard.press('Space')
    for (let i = 0; i < 100 && (await teach()).step === 1; i++) { await t.sim({ hand: i % 3 ? 'palm' : 'two', handX: 0.8 + Math.sin(i / 3) * 0.05 }); await wait(200) }
    await t.sim({ hand: 'point', handX: 0.8, handY: 0.5 })
    await five(3)
    ok('the gesture is measured and kept', await until(async () => (await teach())?.phase === 'done' && (await teach()).kept, 15_000), await teach())
    if (process.env.SHOT) await t.control.screenshot({ path: join(process.env.SHOT, 'own-done.png') })
    await t.control.click('text=Done')
    await wait(500)
    const before = (await t.log()).log.length
    await down()
    ok('and runs its action', await until(async () => (await t.log()).log.slice(before).some((l) => l.includes('ctrl+shift+t')), 3000), (await t.log()).log.slice(before))
  },
  async teachPause(t) {
    await t.call('air.teach', 'signs')
    ok('teaching opens', (await t.state()).teach !== null)
    await t.call('pause.toggle')
    ok('pausing ends the teaching', (await t.state()).teach === null)
    await t.call('air.teach', 'signs')
    ok('and it cannot start while paused', (await t.state()).teach === null)
  },
  async posture(t) {
    await t.call('session.start', { goal: 'Analysis 1, sheet 8', minutes: 50, mode: 'adaptive', places: ['laptop'] })
    const session = async () => (await t.state()).session
    await until(async () => (await session())?.state === 'FOCUSED')
    await t.sim({ gazeY: 2.2, idle: true })
    await wait(400)
    await t.run('skip:14')
    ok('a short look down is fine', (await session()).reason?.text.startsWith('Head down') !== true, await session())
    await t.run('skip:10')
    ok('a long one is noticed', (await session()).reason?.text.startsWith('Head down'), await session())
    await t.sim({ gazeY: 0.5, idle: false })
    ok('and forgiven when the head comes up', await until(async () => (await session()).state === 'FOCUSED'), [await session(), (await t.state()).air])
  },
  async scroll(t) {
    const session = async () => (await t.state()).session
    await t.call('session.start', { goal: 'Analysis 1, sheet 8', minutes: 50, mode: 'nudge', places: ['laptop'] })
    await until(async () => (await session())?.state === 'FOCUSED')
    await t.sim({ phone: true, hand: 'fist', idle: true })
    await wait(2500)
    await t.sim({ phone: false })
    await wait(4500)
    ok('a short look at the phone is let go', (await session()).step === 'none', await session())
    await t.sim({ phone: true, scroll: true })
    ok('a thumb that scrolls is named', await until(async () => (await session()).reason?.text === 'Scrolling on your phone', 25_000), await session())
    await t.sim({ phone: false, scroll: false, hand: 'none', idle: false })
    ok('and forgotten when the work goes on', await until(async () => (await session()).state === 'FOCUSED'), await session())
  },
  async lap(t) {
    // The lap lies further down than the tablet, and the simulated tablet is far to the left.
    const place = { screen: [0.5, 0.4], keys: [0.5, 1.1], tablet: [-0.8, 0.9], think: [0.9, -0.5], lap: [0.4, 2.2], aside: [1.7, 0.9] }
    const look = (h, idle = true) => t.sim({ gazeX: place[h][0], gazeY: place[h][1], idle })
    const session = async () => (await t.state()).session
    const start = () => t.call('session.start', { goal: 'Analysis 1, sheet 8', minutes: 50, mode: 'escalate', places: ['laptop', 'tablet'] })
    await start()
    await until(async () => (await session())?.state === 'FOCUSED')
    await look('lap')
    await wait(800)
    await t.run('skip:27')
    ok('a tablet in the session is no excuse for looking into the lap', await until(async () => (await session()).reason?.text.startsWith('Head down')), await session())
    await t.call('session.end', { phrase: '' })
    await t.call('session.finish', 'no')
    await t.call('session.closeReport')
    await start()
    await t.sim({ held: 'drink', hand: 'none' })
    await wait(1500)
    await t.run('skip:40')
    // Eyes that stay away from the work are still noticed.
    ok('a cup in the hand is not a phone', !/phone/i.test((await session()).reason?.text ?? '') && (await session()).question === null, await session())
    await t.sim({ held: 'none' })
    await t.call('session.end', { phrase: '' })
    await t.call('session.finish', 'no')
    await t.call('session.closeReport')
    await t.control.click('nav button:has-text("Training")')
    await look('screen', false)
    await t.control.locator('.set', { hasText: 'Head and phone' }).locator('button:has-text("Start")').click()
    const teach = async () => (await t.state()).teach
    await until(async () => (await teach()) !== null)
    const order = Object.keys(place)
    for (let n = 0; n < 12; n++) {
      if (!await until(async () => { const s = await teach(); return s.phase === 'ready' && s.step === n }, 20_000)) break
      await look(order[n % 6])
      await t.call('air.teach', 'record')
      // The start and the end of each step are only time. In between there are enough faces to learn from.
      await t.run('skip:3')
      await wait(4500)
      await t.run('skip:7')
    }
    await until(async () => (await teach()).phase === 'done', 20_000)
    const done = await teach()
    ok('the head training tells the lap from the tablet', done.kept === true, done)
    await t.call('air.teach', 'close')
    ok('and the page shows how well', await until(async () => /Last time \d+ % right/.test(await t.control.locator('.set', { hasText: 'Head and phone' }).innerText())))
  },
  async displays(t) {
    const s = await t.state()
    ok('two displays are calibrated', s.gaze.surfaces.length === 2 && s.gaze.surfaces.every((x) => x.errorCm !== null), s.gaze)
    const spot = () => t.control.evaluate(() => new Promise((r) => { const off = window.iris.on('live', (l) => { off(); r(l.spot) }) }))
    const [one, two] = s.gaze.surfaces
    await t.set('features.gaze', true)
    // The displays of this computer, so the eyes go where the second one really is.
    const look = (d, x, y) => t.sim({ gazeX: (d.rect.x + x * d.rect.width) / one.rect.width, gazeY: (d.rect.y + y * d.rect.height) / one.rect.height })
    await look(two, 0.6, 0.4)
    ok('the second display is recognized', await until(async () => (await spot())?.id === two.id), await spot())
    const framed = () => Promise.all(t.app.windows().filter((w) => w.url().endsWith('role=overlay')).map((w) => w.evaluate(() => { const r = document.querySelector('.frame')?.getBoundingClientRect(); return r ? r.x >= 2 && r.y >= 2 && r.right <= innerWidth - 2 && r.bottom <= innerHeight - 2 : null })))
    await t.sim({ app: 'sheet', beside: 'notes' })
    await look(one, 0.3, 0.4)
    ok('the window in use gets a frame too, all of it on its display', await until(async () => (await framed()).filter((x) => x === true).length === 1 && !(await framed()).includes(false)), await framed())
    await look(two, 0.6, 0.4)
    await t.set('gaze.tracker', true)
    const seen = (w) => w.evaluate(() => Number(getComputedStyle(document.querySelector('.tracker')).opacity) > 0.5)
    const overlays = t.app.windows().filter((w) => w.url().endsWith('role=overlay'))
    ok('the eye tracker shows on that display only', overlays.length === 2 && await until(async () => (await Promise.all(overlays.map(seen))).filter(Boolean).length === 1), [overlays.length, await Promise.all(overlays.map(seen))])
    await look(one, 0.4, 0.4)
    ok('and moves over with the eyes', await until(async () => (await spot())?.id === one.id), await spot())
    await t.set('gaze.devices', [{ id: 'tablet-1', kind: 'tablet', name: 'My tablet', x: -1200, y: 300 }])
    await t.call('gaze.calibrate', { kind: 'full', surfaces: [two.id, 'tablet-1'] })
    const step = async () => (await t.state()).calibration?.step
    await wait(1200)
    ok('calibration waits for the person', (await step())?.type === 'intro')
    const done = await until(async () => {
      const x = await step()
      if (x?.type === 'done') return true
      if (x && !(x.type === 'dot' && x.recording)) {
        // Whoever measures looks there first and presses the key then.
        await wait(250)
        await (await t.page('calibration')).keyboard.press('Space')
      }
      return false
    }, 60_000)
    const end = await step()
    ok('display and tablet get a measured error', done && end.results.length === 2 && end.results[0].errorCm < 4 && end.results[1].errorCm > 0 && end.right > 0.9, end)
    // The key closes the page it is pressed on.
    await (await t.page('calibration')).keyboard.press('Space').catch(() => {})
    ok('and it closes', await until(async () => (await t.state()).calibration === null))
    // From here on the eyes are known to be on the tablet, but not what lies there.
    const session = async () => (await t.state()).session
    await t.call('session.start', { goal: 'Analysis 1, sheet 8', minutes: 50, mode: 'hardcore', places: ['laptop', 'tablet'] })
    await t.sim({ gazeX: -0.8, gazeY: 0.9, idle: true })
    await wait(1500)
    await t.run('skip:27')
    ok('a long look at the tablet is asked about', await until(async () => (await session()).question?.text === 'Tablet or phone?'), await session())
    await t.run('skip:16')
    ok('no answer counts as a phone', await until(async () => (await session()).reason?.text === 'Looking down, no answer'), await session())
    const lines = readdirSync(join(t.data, 'journal')).flatMap((f) => readFileSync(join(t.data, 'journal', f), 'utf8').trim().split('\n').map((l) => JSON.parse(l)))
    ok('the journal wrote down the session', lines.some((l) => l.k === 'start') && lines.some((l) => l.k === 's' && l.on === 'tablet-1' && l.g?.length === 28), lines.slice(0, 3))
  },
  async dictation(t) {
    await t.set('features.lips', true)
    await t.call('lips.dictate', true)
    ok('without the model it says so', await until(async () => (await t.state()).lips.text.includes('Download')))
  },
  async voice(t) {
    await t.set('features.lips', true)
    await t.set('company.modes', [{ id: 'm1', name: 'Mathe', goal: 'Analysis 1, sheet 8', minutes: 50, mode: 'nudge', places: ['laptop'], apps: [{ name: 'Notepad', id: 'notepad' }], work: ['youtube.com'] }])
    const before = (await t.log()).log.length
    const got = async () => (await t.log()).log.slice(before)
    const say = async (text) => {
      await t.run(`voice:${text}`)
      const shown = (await t.state()).lips.text
      await wait(1500)
      return shown
    }
    ok('words without a command do nothing', (await say('Der Strom fließt durch den Widerstand')).startsWith('No command') && (await got()).length === 0, await got())
    ok('a command is shown', (await say('Nächster Tab')) === 'Next tab')
    ok('and then done', (await got()).length > 0, await got())
    ok('a thought is parked', (await say('Merke dir Widerstände bestellen')).startsWith('Park') && (await t.state()).thoughts[0]?.text === 'Widerstände bestellen')
    await say('Starte Mathe')
    ok('a study mode starts by voice', (await t.state()).session?.goal === 'Analysis 1, sheet 8')
    ok('and opens its app', (await got()).some((l) => /notepad/i.test(l)), await got())
    await t.call('thought.remove', 'all')
    ok('and thoughts can be deleted', (await t.state()).thoughts.length === 0)
    await t.call('session.end', { phrase: '' })
    await t.call('study.next', 'Exercise 8.3')
    await t.call('session.finish', 'yes')
    ok('where to go on is kept', (await t.state()).settings.company.next?.text === 'Exercise 8.3')
    await t.call('speech.test', 'quiet')
    await t.set('features.lips', false)
    ok('switching speech off ends the reading test', (await t.state()).speechTest === null)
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
  async company(t) {
    const session = async () => (await t.state()).session
    const day = new Date()
    // The clock of the test runs ahead, so the reminder is a minute away.
    const soon = new Date(day.getTime() + 60_000)
    if (soon.getDate() === day.getDate()) {
      await t.set('company.times', [{ id: 'a', days: [soon.getDay()], time: soon.toTimeString().slice(0, 5), goal: 'Analysis 1, sheet 8', minutes: 50 }])
      // Just past it: the reminder only stays for a minute.
      await t.run(`skip:${Math.ceil((soon.setSeconds(0, 0) - Date.now()) / 1000) + 2}`)
      const pill = await t.page('pill')
      ok('a study time reminds', await until(() => pill.evaluate(() => document.querySelector('.pill').dataset.view === 'remind')))
      ok('and starts nothing by itself', (await session()) === null)
      await t.call('study.answer', 'start')
    } else await t.call('session.start', { goal: 'Analysis 1, sheet 8', minutes: 50, mode: 'escalate', places: ['laptop'] })
    ok('one click starts it', await until(async () => (await session())?.goal === 'Analysis 1, sheet 8'))
    await t.set('company.room', 'library')
    ok('the study room can be switched on in a session', (await t.state()).settings.company.room === 'library')
    await t.run('skip:1300')
    ok('it asks how it is going', await until(async () => (await session()).question?.kind === 'checkin', 15_000), await session())
    ok('the invented number of the model is not shown', (await session()).question.text.startsWith('2') && !(await session()).question.text.includes('999'), (await session()).question)
    await t.call('session.answer', 'Need a break')
    ok('and an answer does something', (await session()).phase === 'break')
  },
  async record(t) {
    await t.call('view.open')
    const view = await t.page('vision')
    await view.locator('.lv canvas').waitFor()
    await t.set('features.air', false)
    await t.sim({ hand: 'palm' })
    ok('the live view explains the hand', await until(() => view.evaluate(() => document.querySelector('.past')?.textContent.includes('Hand recognized'))))
    ok('and how the body is held', await until(() => view.evaluate(() => /Iris learns it while you type|Sitting as usual/.test(document.querySelector('.lv aside').textContent))))
    ok('watching does not take over the cursor', !(await t.state()).air.engaged)
    await t.set('features.air', true)
    await view.click('text=Record examples')
    await until(async () => (await t.state()).recorder)
    const before = (await t.log()).log.length
    await t.sim({ pinch: 'index' })
    await view.keyboard.press('Space')
    ok('a step starts with the space bar', await until(async () => (await t.state()).recorder.phase === 'recording'))
    await wait(600)
    await t.sim({ hand: 'palm', pinch: 'none' })
    ok('and ends by itself', await until(async () => (await t.state()).recorder.phase === 'saved', 20_000))
    ok('nothing on the desktop reacts meanwhile', (await t.log()).log.length === before, (await t.log()).log.slice(before))
    const step = (await t.state()).recorder.steps.find((s) => s.title.startsWith('Dots'))
    await view.evaluate((id) => window.iris.call('rec.goTo', id), step.id)
    // The page has to show the new step before it gets the key.
    await view.locator('.step h1', { hasText: step.title }).waitFor()
    await view.keyboard.press('Space')
    const dots = await t.page('calibration')
    await dots.locator('text=press Space').waitFor()
    for (let i = 0; i < 13; i++) {
      await until(async () => { const d = (await t.state()).recorder.dot; return d && !d.recording })
      await dots.keyboard.press('Space')
      await wait(200)
    }
    ok('dots move on with the space bar', await until(async () => (await t.state()).recorder.phase === 'saved'))
    ok('two steps are on disk', readdirSync(join(t.data, 'recordings')).filter((f) => f.endsWith('.json')).length === 2)
    const out = spawnSync(process.execPath, ['scripts/replay.mjs', '--data', t.data], { encoding: 'utf8' })
    ok('the replay tool reads them', out.status === 0 && out.stdout.includes('Open palm') && out.stdout.includes('mean error'), out.stdout + out.stderr)
    await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('role=vision')).close())
    ok('closing the window closes the recorder', await until(async () => (await t.state()).recorder === null))
  },
  async keys(t) {
    const { press } = await import('./keys.mjs')
    const s = await t.state()
    const free = (k) => !s.hotkeyProblems.includes(k)
    if (free('Ctrl+Alt+Space')) {
      press([0x11, 0x12, 0x20])
      ok('Ctrl+Alt+Space pauses', await until(async () => (await t.state()).paused, 2000))
    } else console.log('skip Ctrl+Alt+Space: another program owns it here, the fallback reads the keys instead')
    // The keys are real and reach every program. The Iris that somebody uses here would quit as well.
    if (!free('Ctrl+Alt+Shift+Q')) return console.log('skip Ctrl+Alt+Shift+Q: another program owns it here, probably an Iris in use')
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
  const t = await open({ env: { displays: { IRIS_SIM_DISPLAYS: '2' }, dictation: { IRIS_MODELS: 'no-models-here' } }[name] })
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
// Six at a time: with more, this laptop drops simulated hand frames and gestures fail for no other reason.
const alone = ['own', 'keys', 'fallback']
const waiting = names.filter((n) => !alone.includes(n))
await Promise.all(Array.from({ length: 6 }, async () => { while (waiting.length) await part(waiting.shift()) }))
// `own` moves the hand step by step from here, and on a busy computer the movement gets too slow to be the same one.
for (const n of alone) if (names.includes(n)) await part(n)
process.exitCode = failed ? 1 : 0
