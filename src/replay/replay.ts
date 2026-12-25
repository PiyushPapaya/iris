import { buildSurface, GazeModel, type Surface } from '../engine/gaze'
import { AirEngine, type AirConfig, type AirEvent } from '../engine/hand'
import { LipRecognizer, type LipTemplate } from '../engine/lips'
import { DOT_MS } from '../engine/script'
import { PHONE_LIKE, PITCH, Posture } from '../engine/posture'
import { synthHand } from '../engine/synth'
import { GuardEngine, type Facts, type GuardConfig } from '../main/guard/engine'
import type { Recording } from '../shared/recording'

/**
 * Runs recordings through the same engines the app uses. Every recording is split: one part for tuning,
 * one part kept aside. Nothing may ever be adjusted by looking at the kept part.
 */
export type Part = 'tune' | 'held'
export interface Row {
  area: 'Hands' | 'Eyes' | 'Phone' | 'Mouth'
  name: string
  hits: number | null
  of: number
  /** Things that fired although nothing should have. */
  wrong: number | null
  minutes: number
  delayMs: number | null
  note: string
}
export interface ReplayInput { recordings: Recording[]; part: Part; air: AirConfig; guard: GuardConfig; templates: LipTemplate[] }

type Frame = Recording['frames'][number]
/** Three of ten tries are kept aside, and the last 30 % of everything continuous. */
export const heldCue = (i: number) => i % 3 === 2 && i < 9
const HELD_FROM = 0.7

const median = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]! : null)
const row = (area: Row['area'], name: string, o: Partial<Row>): Row => ({ area, name, hits: null, of: 0, wrong: null, minutes: 0, delayMs: null, note: '', ...o })

interface Window { index: number; label: string; from: number; to: number; frames: Frame[] }
function windows(r: Recording, part: Part): Window[] {
  return r.marks.map((m, i) => {
    const to = r.marks[i + 1]?.t ?? r.endedAt
    return { index: m.index, label: m.label, from: m.t, to, frames: r.frames.filter((f) => f.t >= m.t && f.t < to) }
  }).filter((w) => heldCue(w.index) === (part === 'held'))
}
function stretch(r: Recording, from: number, to: number): { frames: Frame[]; from: number; to: number } {
  const at = (u: number) => r.startedAt + (r.endedAt - r.startedAt) * u
  return { frames: r.frames.filter((f) => f.t >= at(from) && f.t <= at(to)), from: at(from), to: at(to) }
}
const partOf = (r: Recording, part: Part) => (part === 'held' ? stretch(r, HELD_FROM, 1) : stretch(r, 0, HELD_FROM))

type Timed = { t: number; what: string }
/** `on` keeps hand control switched on, so a gesture is judged by itself and not by the palm before it. */
function runAir(frames: Frame[], cfg: AirConfig, on: boolean): Timed[] {
  const air = new AirEngine(cfg)
  const out: Timed[] = []
  const add = (t: number, events: AirEvent[]) => {
    for (const e of events) if (e.type === 'gesture') out.push({ t, what: e.id })
      else if (e.type === 'engage') out.push({ t, what: 'engage' })
  }
  let frozen = false
  let last = 0
  for (const f of frames) {
    if (last) for (let t = last + 8; t < f.t; t += 8) add(t, air.tick(t))
    last = f.t
    const p = f.hands?.[0]?.points[9]
    if (on && !air.state.engaged && p) {
      const palm = synthHand({ pose: 'palm', x: p[0], y: p[1] })
      // It is gone long enough before the first real hand not to look like a movement.
      for (let t = f.t - cfg.engageMs - 200; t < f.t - 60; t += 30) air.frame({ t, latency: 0, fps: 30, light: 0.5, hands: [{ score: 1, right: true, points: palm }] }, t)
    }
    add(f.t, air.frame(f, f.t))
    if (air.state.frozen && !frozen) out.push({ t: f.t, what: 'fist' })
    frozen = air.state.frozen
  }
  return out
}

function hands(i: ReplayInput, by: Map<string, Recording>): Row[] {
  const out: Row[] = []
  for (const r of i.recordings.filter((x) => x.step.id.startsWith('palm-'))) {
    const ws = windows(r, i.part)
    const delays: number[] = []
    let seen = 0
    for (const w of ws) {
      const first = w.frames.find((f) => f.hands?.length)
      if (first) seen++
      const hit = runAir(w.frames, i.air, false).find((e) => e.what === 'engage')
      if (hit && first) delays.push(hit.t - first.t)
    }
    out.push(row('Hands', r.step.title, { hits: delays.length, of: ws.length, delayMs: median(delays), note: `${delays.filter((d) => d <= 500).length} within 500 ms; hand found in ${seen} of ${ws.length}` }))
  }
  for (const r of i.recordings.filter((x) => x.step.group === 'hands' && x.step.kind === 'cues' && !x.step.id.startsWith('palm-'))) {
    const ws = windows(r, i.part)
    const events = runAir(r.frames, i.air, true)
    const delays: number[] = []
    const others = new Map<string, number>()
    for (const w of ws) {
      const mine = events.filter((e) => e.t >= w.from && e.t < w.to && e.what !== 'engage')
      const hit = mine.find((e) => e.what === w.label)
      if (hit) delays.push(hit.t - w.from)
      for (const e of mine) if (e.what !== w.label) others.set(e.what, (others.get(e.what) ?? 0) + 1)
    }
    out.push(row('Hands', r.step.title, { hits: delays.length, of: ws.length, wrong: [...others.values()].reduce((a, b) => a + b, 0), delayMs: median(delays), note: [...others].map(([k, n]) => `${k} ${n}x instead or as well`).join(', ') }))
  }
  for (const id of ['typing', 'mouse', 'face', 'drinking', 'chin']) {
    const r = by.get(id)
    if (!r) continue
    const p = partOf(r, i.part)
    const events = runAir(p.frames, i.air, false)
    out.push(row('Hands', `${r.step.title}, nothing should happen`, { wrong: events.length, minutes: (p.to - p.from) / 60_000, note: [...new Set(events.map((e) => e.what))].join(', ') }))
  }
  return out
}

const usable = (f: Frame) => f.face !== undefined && f.face !== null && f.face.confidence > 0.5 && f.face.blink <= 0.5
const PLACES = ['tablet', 'paper', 'phone-desk'] as const

/** All displays and devices together, as in the app. */
function eyes(i: ReplayInput, by: Map<string, Recording>): Row[] {
  const out: Row[] = []
  const dots = i.recordings.filter((r) => r.step.kind === 'dots')
  const read = (r: Recording) => {
    const { dip } = r.step.display!
    return r.marks.map((m) => ({
      index: m.index, target: { x: dip.x + r.step.dots[m.index]![0] * dip.width, y: dip.y + r.step.dots[m.index]![1] * dip.height },
      rows: r.frames.filter((f) => f.t >= m.t && f.t <= m.t + DOT_MS + 50 && usable(f)).map((f) => f.face!.gaze)
    }))
  }
  const surfaces: Surface[] = []
  for (const r of dots) {
    const d = r.step.display!
    try {
      surfaces.push(buildSurface({ id: r.step.id, kind: 'display', name: r.step.title, rect: d.dip, pxPerCm: d.pxPerCm ?? 50 }, read(r).filter((x) => x.index < 9), []))
    } catch (e) {
      out.push(row('Eyes', r.step.title, { hits: 0, of: 0, note: `Calibration failed: ${e instanceof Error ? e.message : String(e)}` }))
    }
  }
  if (surfaces.length === 0) return out
  for (const id of PLACES) {
    // Nobody knows where exactly the eyes were, only which device it was.
    const rows = by.has(`look-${id}`) ? stretch(by.get(`look-${id}`)!, 0, 0.4).frames.filter(usable).map((f) => f.face!.gaze) : []
    if (rows.length > 0) surfaces.push({ id: `look-${id}`, kind: id === 'phone-desk' ? 'phone' : id, name: id, rect: { x: 0, y: 0, width: 20, height: 20 }, pxPerCm: 1, clicks: [], errorCm: 0, samples: rows.filter((_, k) => k % 5 === 0).map((f) => ({ f, target: { x: 10, y: 10 } })) })
  }
  const model = new GazeModel({ id: 'r', name: 'r', createdAt: 0, displays: '', surfaces })
  const place = (name: string, rows: number[][], want: string | null) => {
    const others = new Map<string, number>()
    for (const f of rows) {
      const got = model.at(f).surface
      if ((got?.id ?? null) !== want) others.set(got?.name ?? 'elsewhere', (others.get(got?.name ?? 'elsewhere') ?? 0) + 1)
    }
    out.push(row('Eyes', name, { hits: rows.length - [...others.values()].reduce((a, b) => a + b, 0), of: rows.length, note: [...others].map(([k, n]) => `${k} ${Math.round((n / rows.length) * 100)} %`).join(', ') }))
  }
  for (const r of dots.filter((x) => surfaces.some((s) => s.id === x.step.id))) {
    const s = surfaces.find((x) => x.id === r.step.id)!
    const only = new GazeModel({ id: 'r', name: 'r', createdAt: 0, displays: '', surfaces: [s] })
    const spots = read(r).filter((d) => (i.part === 'held' ? d.index >= 11 : d.index === 9 || d.index === 10))
    const errs = spots.flatMap((d) => d.rows.map((f) => {
      const p = only.at(f).point
      return Math.hypot(p.x - d.target.x, p.y - d.target.y)
    }))
    const px = errs.reduce((a, b) => a + b, 0) / errs.length
    out.push(row('Eyes', `${r.step.title}, mean error`, { of: errs.length, note: errs.length === 0 ? 'eyes not visible' : `${(px / s.pxPerCm).toFixed(1)} cm, ${Math.round((px / s.rect.width) * 100)} % of the width, over ${errs.length} pictures` }))
    place(`Place: ${r.step.title.toLowerCase()}`, spots.flatMap((d) => d.rows), s.id)
  }
  for (const [id, want] of [['tablet', 'look-tablet'], ['paper', 'look-paper'], ['phone-desk', 'look-phone-desk'], ['room', null]] as const) {
    const r = by.get(`look-${id}`)
    if (r) place(`Place: ${r.step.title.toLowerCase()}`, (i.part === 'held' ? stretch(r, HELD_FROM, 1) : stretch(r, 0.4, HELD_FROM)).frames.filter(usable).map((f) => f.face!.gaze), want)
  }
  return out
}

/** Runs Guard over the frames, once per second as in the app, and says when it blamed the phone. */
function runGuard(frames: Frame[], from: number, to: number, cfg: GuardConfig): number | null {
  const guard = new GuardEngine(cfg)
  guard.start({ goal: 'Replay', minutes: 60, mode: 'nudge', places: ['laptop'] }, from)
  let phone: boolean | null = null
  let face: boolean | null = null
  let headDown: boolean | null = null
  let phoneLike = 0
  const posture = new Posture()
  let k = 0
  for (let t = from + 1000; t <= to; t += 1000) {
    let idleMs = 60_000
    for (; k < frames.length && frames[k]!.t <= t; k++) {
      const f = frames[k]!
      if (f.phone) {
        phone = f.phone.visible
        phoneLike = f.phone.confidence
      }
      if (f.face !== undefined) {
        face = f.face !== null
        headDown = f.face && f.face.confidence > 0.5 ? posture.down(f.face.gaze[PITCH]!, phoneLike > PHONE_LIKE) : null
        if (f.face && f.idle < 500) posture.learn(f.face.gaze[PITCH]!, f.t)
      }
      idleMs = f.idle
    }
    const facts: Facts = { front: null, beside: [], sensitive: null, offGoal: null, onGoal: true, eyes: null, face, phone, headDown, tabs: [], camera: 'ok', idleMs, screenStillMs: null }
    guard.tick(t, facts)
    if (guard.view(t)?.reason?.text.toLowerCase().includes('phone')) return t
  }
  return null
}

function phone(i: ReplayInput): Row[] {
  const out: Row[] = []
  const share = (frames: Frame[]) => {
    const ran = frames.filter((f) => f.phone)
    return ran.length ? `detector sure in ${Math.round((ran.filter((f) => f.phone!.visible).length / ran.length) * 100)} % of ${ran.length} looks` : 'detector did not run'
  }
  for (const r of i.recordings.filter((x) => x.step.id.startsWith('phone-'))) {
    const ws = windows(r, i.part).filter((w) => w.label === 'phone')
    const delays = ws.flatMap((w) => {
      const t = runGuard(w.frames, w.from, w.to, i.guard)
      return t === null ? [] : [t - w.from]
    })
    out.push(row('Phone', r.step.title, { hits: delays.filter((d) => d <= 5000).length, of: ws.length, delayMs: median(delays), note: share(ws.flatMap((w) => w.frames)) }))
  }
  for (const r of i.recordings.filter((x) => x.step.label === 'none' && x.step.rates.phone > 0)) {
    const p = partOf(r, i.part)
    const seen = p.frames.filter((f) => f.phone?.visible).length
    out.push(row('Phone', `${r.step.title}, not a phone`, { wrong: runGuard(p.frames, p.from, p.to, i.guard) === null ? 0 : 1, minutes: (p.to - p.from) / 60_000, note: seen ? `detector wrongly sure ${seen}x` : '' }))
  }
  return out
}

/** The same rule as SpeechController.trigger: over the limit for more than 400 ms, then back to rest. */
function triggers(frames: Frame[], kind: string): number {
  let since: number | null = null
  let armed = false
  let n = 0
  for (const f of frames) {
    if (!f.face) continue
    const on = kind === 'openMouth' ? f.face.jawOpen > 0.55 : f.face.browRaise > 0.6
    if (!on) {
      if (armed) n++
      armed = false
      since = null
    } else {
      since ??= f.t
      if (f.t - since > 400) armed = true
    }
  }
  return n
}

function mouth(i: ReplayInput, by: Map<string, Recording>): Row[] {
  const out: Row[] = []
  const known = new LipRecognizer(i.templates)
  const lips = (frames: Frame[]) => frames.flatMap((f) => (f.face ? [f.face.lips] : []))
  for (const r of i.recordings.filter((x) => x.step.id.startsWith('lips-'))) {
    const ws = windows(r, i.part).filter((w) => known.commands.includes(w.label))
    const got = ws.map((w) => known.recognize(lips(w.frames))?.command ?? null)
    const wrong = got.filter((g, k) => g !== null && g !== ws[k]!.label).length
    out.push(row('Mouth', r.step.title, { hits: got.filter((g, k) => g === ws[k]!.label).length, of: ws.length, wrong, note: ws.length ? `${got.filter((g) => g === null).length} not caught` : 'commands are not trained' }))
  }
  const talk = by.get('talking')
  if (talk) {
    const p = partOf(talk, i.part)
    let wrong = 0
    let n = 0
    for (let t = p.from; t + 2200 <= p.to; t += 2200, n++) if (known.recognize(lips(p.frames.filter((f) => f.t >= t && f.t < t + 2200)))) wrong++
    out.push(row('Mouth', 'Normal talking, taken for a command', { wrong, minutes: (p.to - p.from) / 60_000, note: `${n} pieces of 2.2 s, as if listening all the time` }))
    for (const kind of ['openMouth', 'browRaise']) out.push(row('Mouth', `Normal talking, ${kind === 'openMouth' ? 'mouth' : 'eyebrow'} trigger`, { wrong: triggers(p.frames, kind), minutes: (p.to - p.from) / 60_000 }))
  }
  for (const kind of ['openMouth', 'browRaise']) {
    const r = by.get(kind)
    if (!r) continue
    const ws = windows(r, i.part)
    const peak = ws.map((w) => Math.max(0, ...w.frames.map((f) => (f.face ? (kind === 'openMouth' ? f.face.jawOpen : f.face.browRaise) : 0))))
    out.push(row('Mouth', r.step.title, { hits: ws.filter((w) => triggers(w.frames, kind) > 0).length, of: ws.length, note: `median peak ${median(peak)?.toFixed(2) ?? '-'}, limit ${kind === 'openMouth' ? 0.55 : 0.6} for 400 ms` }))
  }
  return out
}

export function replay(i: ReplayInput): Row[] {
  const by = new Map(i.recordings.map((r) => [r.step.id, r]))
  return [...hands(i, by), ...eyes(i, by), ...phone(i), ...mouth(i, by)]
}

/** How fast the models really ran while recording. */
export function speed(recordings: Recording[]): { name: string; rate: number; ms: number; total: number }[] {
  return (['hands', 'face', 'phone'] as const).flatMap((m) => {
    const all = recordings.filter((r) => r.step.rates[m] > 0 && r.step.kind !== 'dots').map((r) => ({ r, f: r.frames.filter((f) => f.ms[m] !== undefined) }))
    const n = all.reduce((k, x) => k + x.f.length, 0)
    const secs = all.reduce((k, x) => k + (x.r.endedAt - x.r.startedAt) / 1000, 0)
    if (n === 0) return []
    return [{ name: m, rate: n / secs, ms: median(all.flatMap((x) => x.f.map((f) => f.ms[m]!)))!, total: median(all.flatMap((x) => x.f.map((f) => f.t - f.at)))! }]
  })
}
