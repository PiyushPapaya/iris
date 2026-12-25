// Design review: opens the simulator beside the visible desktop and photographs every screen,
// over a white and a black desktop, at 100% and 150% scaling. Usage: npm run shots [-- name…]
import { mkdirSync } from 'node:fs'
import { open, wait } from './sim.mjs'

const only = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const scales = process.argv.includes('--fast') ? [1] : [1, 1.5]
mkdirSync('shots', { recursive: true })

async function review(scale) {
  const { errors, page, control, call, set, sim, run, close } = await open({ scale })
  try {
    const pill = await page('pill')
    const shot = async (p, name, clip) => {
      for (const [bg, css] of [['white', '#fff'], ['black', '#000']]) {
        if (bg === 'black' && !clip) continue
        await p.evaluate((c) => (document.documentElement.style.background = c), css)
        await p.screenshot({ path: `shots/${name}-${scale * 100}-${bg}.png`, ...(clip ? { clip } : {}) })
      }
    }
    const strip = (h) => ({ x: 40, y: 0, width: 680, height: h })
    const goal = { goal: 'Analysis 1, sheet 8', minutes: 50, mode: 'adaptive', places: ['laptop', 'paper'] }
    const hover = async () => { await pill.mouse.move(380, 5); await wait(700) }
    const leave = async () => { await pill.mouse.move(380, 540); await wait(700) }
    const steps = {
      idle: async () => { await set('features.gaze', false); await wait(600); await shot(pill, 'pill-idle', strip(60)); await set('features.gaze', true) },
      gaze: async () => { await sim({ gazeX: 0.9, gazeY: 0.3 }); await wait(700); await shot(pill, 'pill-gaze', strip(60)) },
      hand: async () => { await sim({ hand: 'palm' }); await wait(900); await sim({ hand: 'point' }); await wait(300); await shot(pill, 'pill-hand', strip(60)); await sim({ pinch: 'index' }); await wait(500); await shot(pill, 'pill-pinch', strip(60)); await sim({ hand: 'none', pinch: 'none' }); await wait(2600) },
      lips: async () => { await run('lips:scroll-down'); await wait(500); await shot(pill, 'pill-listening', strip(60)); await wait(1700); await shot(pill, 'pill-command', strip(60)); await wait(1800) },
      hover: async () => { await hover(); await shot(pill, 'pill-hover', strip(260)); await leave() },
      start: async () => { await call('session.open'); await wait(700); await shot(pill, 'start-empty', strip(250)); await pill.fill('.goal-input', 'Analysis 1, sheet 8'); await wait(200); await shot(pill, 'start', strip(250)); await pill.keyboard.press('Escape'); await wait(500) },
      session: async () => { await call('session.start', goal); await wait(900); await shot(pill, 'pill-session', strip(60)); await hover(); await shot(pill, 'pill-hover-session', strip(260)); await leave() },
      checking: async () => { await sim({ app: 'browser', verdict: 'yes' }); await wait(4300); await shot(pill, 'pill-checking', strip(60)); await wait(900) },
      nudge: async () => { await sim({ app: 'instagram' }); await wait(5200); await shot(pill, 'pill-nudge', strip(90)) },
      blocker: async () => { await run('skip:20'); await wait(1200); await shot(await page('blocker'), 'blocker', { x: 0, y: 0, width: await (await page('blocker')).evaluate(() => innerWidth), height: await (await page('blocker')).evaluate(() => innerHeight) }); await call('session.backToWork'); await wait(600) },
      report: async () => {
        await sim({ app: 'sheet' }); await wait(1100); await run('skip:900'); await sim({ face: false, idle: true }); await wait(200); await run('skip:200'); await sim({ face: true, idle: false }); await wait(200); await run('skip:600')
        await sim({ app: 'steam' }); await wait(1100); await run('skip:90'); await sim({ app: 'sheet' }); await wait(200); await run('skip:700'); await wait(300)
        await call('session.end', { phrase: '' }); await pill.locator('text=Did you finish').waitFor(); await wait(700); await shot(pill, 'finish', strip(200))
        await call('session.finish', 'partly'); await wait(900); await shot(pill, 'report', strip(470))
        await call('session.closeReport'); await wait(400)
      },
      control: async () => {
        for (const name of ['Home', 'Guard', 'Air', 'Gaze', 'Lips', 'Training', 'Settings']) { await control.click(`nav button:has-text("${name}")`); await wait(500); await shot(control, `cc-${name.toLowerCase()}`) }
        await control.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Open').click()); await wait(400); await shot(control, 'cc-sees')
      },
      practice: async () => { await control.click('nav button:has-text("Air")'); await control.click('button:has-text("Open")'); await wait(700); await shot(control, 'cc-practice'); await control.click('button:has-text("Close")') },
      calibration: async () => { await set('gaze.devices', [{ id: 'tablet-1', kind: 'tablet', name: 'My tablet', x: -1200, y: 300 }])
        const { gaze: { surfaces } } = await call('state.get')
        await call('gaze.calibrate', { kind: 'full', surfaces: [surfaces[0].id, 'tablet-1'] }); await wait(1500)
        const step = async () => (await call('state.get')).calibration.step
        await shot(await page('calibration'), 'calibration-intro')
        for (let i = 0, last = ''; i < 200 && last !== 'done'; i++) {
          const s = await step(); last = s.type
          if (s.type === 'dot' && s.recording) { await wait(100); continue }
          if (s.type === 'dot' && s.index === 1) await shot(await page('calibration'), `calibration-${s.total > 5 ? 'dot' : 'tablet'}`)
          if (s.type !== 'done') { await call('gaze.step', 'next'); await wait(150) }
        }
        await wait(900); await shot(await page('calibration'), 'calibration-done'); await call('gaze.cancel')
        await control.click('nav button:has-text("Gaze")'); await wait(500); await shot(control, 'cc-gaze-desk')
      },
      live: async () => { await call('view.open'); const v = await page('vision'); await v.locator('.lv canvas').waitFor(); await sim({ hand: 'palm' }); await wait(900); await shot(v, 'live'); await v.click('text=Record examples'); await wait(500); await shot(v, 'live-recorder'); await sim({ hand: 'none' }) },
      wheel: async () => { await sim({ hand: 'palm' }); await wait(800); await sim({ hand: 'point' }); await wait(300); await sim({ pinch: 'pinky' }); await wait(400); await sim({ handX: 0.86 }); await wait(400); await shot(await page('overlay'), 'overlay-wheel', { x: 0, y: 0, width: 1200, height: 700 }); await sim({ hand: 'none', pinch: 'none' }); await wait(500) },
      setup: async () => { await control.click('nav button:has-text("Settings")'); await control.locator('.set', { hasText: 'Camera, calibration' }).locator('button').click(); for (let i = 0; i < 6; i++) { await wait(500); await shot(control, `setup-${i}`); if (i < 5) await control.locator('button.tall:has-text("Continue"), button.tall:has-text("Skip")').first().click() } }
    }
    for (const [name, step] of Object.entries(steps)) {
      if (only.length && !only.includes(name)) continue
      try {
        await step()
      } catch (e) {
        errors.push(`${name}: ${e.message.split('\n')[0]}`)
      }
    }
    if (errors.length) console.log(scale, [...new Set(errors)].join('\n'))
    else console.log(scale, 'ok')
  } finally {
    await close()
  }
}
await Promise.all(scales.map(review)).catch((e) => { console.error(e); process.exitCode = 1 })
