// Runs your recordings through the engines and prints how well they work.
// Usage: npm run replay                   the part used for tuning
//        npm run replay -- --held         the part kept aside. Only to report results, never to adjust anything
//        npm run replay -- --data folder  another app data folder
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runnerImport } from 'vite'

const arg = process.argv.slice(2)
const data = arg.includes('--data') ? arg[arg.indexOf('--data') + 1] : join(process.env.APPDATA, 'Iris')
const dir = join(data, 'recordings')
const json = (f, none) => (existsSync(join(data, f)) ? JSON.parse(readFileSync(join(data, f), 'utf8')) : none)
const recordings = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))) : []
if (recordings.length === 0) {
  console.log('No recordings yet. In Iris: Live view, Record examples.')
  process.exit(1)
}
const load = async (f) => (await runnerImport(f, { logLevel: 'error', configFile: false })).module
const { replay, speed } = await load('./src/replay/replay.ts')
const { migrateSettings } = await load('./src/shared/settings.ts')
const settings = migrateSettings(json('settings.json', {}))
const { REC_FORMAT } = await load('./src/shared/recording.ts')
const newer = recordings.filter((r) => (r.format ?? 1) > REC_FORMAT)
if (newer.length > 0) {
  console.log(`${newer.length} recordings were made by a newer Iris. Update this one first.`)
  process.exit(1)
}
const part = arg.includes('--held') ? 'held' : 'tune'
const rows = replay({ recordings, part, air: settings.air, guard: settings.guard, templates: json('lips.json', []) })

console.log(part === 'held' ? 'Kept aside: report only, do not tune on this.\n' : 'Tuning part.\n')
const old = recordings.filter((r) => (r.format ?? 1) < 2).length
if (old > 0) console.log(`${old} of ${recordings.length} recordings are from before format 2 and lack body, joints of each network, sight and things. Record them again to see those parts.`)
console.log(`Camera: ${recordings[0].camera || 'unknown'}`)
for (const s of speed(recordings)) console.log(`${s.name}: ${s.rate.toFixed(1)} per second, ${Math.round(s.ms)} ms each, ${Math.round(s.total)} ms from picture to result`)
console.log('\n| Area | What | Detected | False triggers | Median delay | Notes |\n| --- | --- | --- | --- | --- | --- |')
for (const r of rows) {
  const rate = r.hits === null ? '' : r.of === 0 ? 'none' : `${r.hits} of ${r.of} (${Math.round((r.hits / r.of) * 100)} %)`
  const wrong = r.wrong === null ? '' : r.minutes ? `${r.wrong} in ${r.minutes.toFixed(1)} min (${(r.wrong / r.minutes).toFixed(1)} per min)` : `${r.wrong}`
  console.log(`| ${r.area} | ${r.name} | ${rate} | ${wrong} | ${r.delayMs === null ? '' : `${Math.round(r.delayMs)} ms`} | ${r.note} |`)
}
console.log('\nDelays of gestures and of the phone start at the prompt, so they include your own reaction. Palm delays start when the hand is first seen.')
