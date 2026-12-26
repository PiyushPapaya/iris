// Reads the journal and what was taught, and says where Iris is weakest. It only reads, nothing is changed.
// Usage: npm run learn                    the last 3 days
//        npm run learn -- --days 14       more of them
//        npm run learn -- --data folder   another app data folder
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runnerImport } from 'vite'

const arg = process.argv.slice(2)
const opt = (name, none) => (arg.includes(name) ? arg[arg.indexOf(name) + 1] : none)
const data = opt('--data', join(process.env.APPDATA, 'Iris'))
const days = Number(opt('--days', 3))
const json = (f, none) => (existsSync(join(data, f)) ? JSON.parse(readFileSync(join(data, f), 'utf8')) : none)
const load = async (f) => (await runnerImport(f, { logLevel: 'error', configFile: false })).module
const dir = join(data, 'journal')
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort().slice(-days) : []
// The last line may be half written while Iris runs.
const rows = files.flatMap((f) => readFileSync(join(dir, f), 'utf8').split('\n').flatMap((l) => { try { return [JSON.parse(l)] } catch { return [] } }))

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)} %` : 'none')
const count = (list) => Object.entries(list.reduce((n, x) => ({ ...n, [x]: (n[x] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1])
const title = (t) => console.log(`\n## ${t}\n`)
const profile = json('gaze.json', []).at(-1)
const nameOf = (id) => (id === null ? 'nothing' : (profile?.surfaces.find((s) => s.id === id)?.name ?? id))

console.log(`Journal: ${files.length} days, ${rows.length} lines${files.length ? `, ${files[0].slice(0, 10)} to ${files.at(-1).slice(0, 10)}` : '. Start Iris and work with it first'}`)

const seconds = rows.filter((r) => r.k === 's' && r.state)
title('Sessions: what Guard knew')
for (const [state, n] of count(seconds.map((r) => r.state))) console.log(`${state.padEnd(10)} ${pct(n, seconds.length).padStart(5)}  ${Math.round(n / 60)} min`)
const unclear = seconds.filter((r) => r.state === 'UNKNOWN')
if (unclear.length) {
  console.log('\nWhy it was not sure:')
  const why = (r) => (r.face === false ? 'face not in the picture' : r.zone === null ? 'eyes not clear' : r.zone === 'laptop' ? `on a display, but nobody knows whether ${r.look ?? r.app ?? 'the app'} is work` : `eyes on ${r.zone === 'none' ? 'nothing known' : nameOf(r.on)}`)
  for (const [w, n] of count(unclear.map(why)).slice(0, 10)) console.log(`${pct(n, unclear.length).padStart(5)}  ${w}`)
}

title('Eyes: real clicks, judged before Iris learned from them')
const clicks = rows.filter((r) => r.k === 'click')
for (const want of new Set(clicks.map((c) => c.want))) {
  const all = clicks.filter((c) => c.want === want)
  const cm = all.map((c) => c.cm).sort((a, b) => a - b)
  console.log(`${nameOf(want)}: right display ${all.filter((c) => c.got === want).length} of ${all.length} (${pct(all.filter((c) => c.got === want).length, all.length)}), middle error ${cm[cm.length >> 1].toFixed(1)} cm`)
  const half = all.length >> 1
  if (half >= 10) console.log(`  first half ${pct(all.slice(0, half).filter((c) => c.got === want).length, half)}, second half ${pct(all.slice(half).filter((c) => c.got === want).length, all.length - half)}`)
  for (const [got, n] of count(all.filter((c) => c.got !== want).map((c) => nameOf(c.got)))) console.log(`  taken for ${got}: ${n}`)
}
if (profile) {
  const { GazeModel } = await load('./src/engine/gaze.ts')
  const measure = (clean, tests) => {
    const m = new GazeModel(clean)
    return tests.filter((t) => m.at(t.f).surface?.id === t.id).length
  }
  const split = profile.surfaces.map((s) => ({ ...s, half: s.clicks.length >> 1 }))
  const long = Math.min(...split.flatMap((s) => s.samples.map((x) => x.f.length)))
  const tests = split.flatMap((s) => s.clicks.slice(s.half).filter((c) => c.f.length >= long).map((c) => ({ f: c.f, id: s.id })))
  if (tests.length >= 10) {
    const none = { ...profile, surfaces: split.map((s) => ({ ...s, clicks: [] })) }
    const with_ = { ...profile, surfaces: split.map((s) => ({ ...s, clicks: s.clicks.slice(0, s.half) })) }
    console.log(`\nStored clicks, newer half: right display ${pct(measure(none, tests), tests.length)} with the calibration alone, ${pct(measure(with_, tests), tests.length)} with the older half learned`)
  }
  for (const s of profile.surfaces) console.log(`${s.name}: ${s.samples.length} examples, ${s.clicks.length} clicks, ${s.errorCm.toFixed(1)} cm off${s.samples.length < 40 ? '. Few: set it up again, with the moving step' : ''}`)
}

title('Questions and corrections')
for (const [q, n] of count(rows.filter((r) => r.k === 'asked').map((r) => `${r.about}: ${r.answer}`))) console.log(`${String(n).padStart(4)}  ${q}`)
for (const [w, n] of count(rows.filter((r) => r.k === 'wrong').map((r) => r.why))) console.log(`${String(n).padStart(4)}  "That was wrong" about ${w}`)

title('Gestures: used, and undone with the mouse or keyboard right after')
const air = rows.filter((r) => r.k === 'air')
for (const [id, n] of count(air.map((r) => r.id))) {
  const undone = air.filter((r) => r.id === id && r.undone).length
  console.log(`${id.padEnd(12)} ${String(n).padStart(4)}  undone ${undone} (${pct(undone, n)})`)
}

const lost = rows.filter((r) => r.k === 'lost')
title('Hands that were lost although they were there')
if (lost.length === 0) console.log('none')
for (const [why, n] of count(lost.map((r) => r.why))) {
  const mine = lost.filter((r) => r.why === why)
  const mid = (k) => mine.map((r) => r[k]).sort((a, b) => a - b)[mine.length >> 1].toFixed(2)
  console.log(`${why.padEnd(8)} ${String(n).padStart(4)}  middle: ${mid('ms').split('.')[0]} ms, ${mid('speed')} hands per second, light ${mid('light')}, size ${mid('size')}`)
}

const hands = json('hands.json', [])
const runs = []
for (const h of hands) (runs.at(-1)?.sign === h.sign ? runs.at(-1).rows : runs[runs.push({ sign: h.sign, rows: [] }) - 1].rows).push(h)
// A lesson stores its first round and then its second one, each with the signs in the same order.
const signs = new Set(runs.map((r) => r.sign)).size
if (signs > 1 && runs.length >= signs * 2) {
  const { compare } = await load('./src/main/air/teach.ts')
  const { netPose } = await load('./src/engine/nets.ts')
  const net = (list) => list.flatMap((r) => r.rows).map((s) => ({ ...s, net: netPose(Array.from({ length: 21 }, (_, i) => [s.x[i * 3], s.x[i * 3 + 1], 0]), 1) }))
  const [a, b] = [net(runs.slice(0, signs)), net(runs.slice(signs, signs * 2))]
  const [x, y] = [compare(a, b), compare(b, a)]
  title('Hand signs: one round taught, the other measured, both ways')
  x.map((r, i) => ({ name: r.name, before: (r.before + y[i].before) / 2, after: (r.after + y[i].after) / 2 })).sort((p, q) => p.after - q.after)
    .forEach((r) => console.log(`${r.name.padEnd(26)} ${pct(r.after, 1).padStart(5)}  without your examples ${pct(r.before, 1)}`))
}
const trained = json('trainings.json', [])
title('Trainings')
for (const kind of ['signs', 'motion', 'habits', 'face', 'speech']) {
  const t = trained.filter((x) => x.kind === kind).at(-1)
  console.log(`${kind.padEnd(8)} ${t ? `${new Date(t.at).toLocaleDateString('en-GB')}, ${pct(t.score, 1)} right${t.kept ? '' : ', not kept: do it again'}` : 'never done'}`)
}
