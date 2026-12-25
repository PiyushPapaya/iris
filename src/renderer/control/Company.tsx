import { useEffect, useRef, useState } from 'react'
import { MODES, PLACES } from '../../shared/labels'
import type { GuardMode, Place, Room, StudyMode, StudyTime } from '../../shared/settings'
import { call, set, useUi } from '../store'
import { Segment, Select, Setting, Slider, Switch } from '../ui/controls'
import { RoomSound } from '../ui/room'
import { cue } from '../ui/sound'

const pct = (v: number) => `${Math.round(v * 100)} %`
export const ROOM_NAMES: [Room, string][] = [['off', 'Off'], ['library', 'Library'], ['cafe', 'Café'], ['rain', 'Rain']]

/** Check-ins, sounds and the study room. All of it may change in the middle of a session. */
export function Company() {
  const s = useUi()
  const c = s.settings.company
  const [listen, setListen] = useState(false)
  const room = useRef<RoomSound>(null)
  useEffect(() => {
    room.current ??= new RoomSound()
    // During a session the room is already playing.
    room.current.set(listen && !s.session ? c.room : 'off', c.roomVolume)
  }, [listen, c.room, c.roomVolume, s.session === null]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => room.current?.set('off', 0), [])
  return (
    <section>
      <h2>Company</h2>
      <Setting name="Ask how it is going" about="About every 20 to 25 minutes, when your hands rest. One sentence from what Guard measured."><Switch label="Check-ins" on={c.checkIns} onChange={(v) => set('company.checkIns', v)} /></Setting>
      <Setting name="Where to go on" about="Asks for one line when a session ends and shows it before the next one, so starting is easier."><Switch label="Where to go on" on={c.askNext} onChange={(v) => set('company.askNext', v)} /></Setting>
      <Setting name="Sounds" about="Soft with a message, clearer when the screen dims, and once more with a cover. With a phone in your hand it repeats. When Iris is not sure, it asks with one soft sound.">
        <button className="btn" onClick={() => (['nudge', 'dim', 'block'] as const).forEach((n, i) => setTimeout(() => cue(n, c.volume), i * 1300))}>Preview</button>
        <Switch label="Sounds" on={c.sounds} onChange={(v) => set('company.sounds', v)} />
      </Setting>
      {c.sounds && <Setting name="Volume of the sounds"><Slider label="Volume of the sounds" value={c.volume} min={0} max={1} step={0.05} format={pct} onChange={(v) => set('company.volume', v)} /></Setting>}
      <Setting name="Study room" about="A quiet place to listen to during a session. Iris makes the sound itself. Nobody is really there.">
        {c.room !== 'off' && !s.session && <button className="link" onClick={() => setListen(!listen)}>{listen ? 'Stop' : 'Listen'}</button>}
        <Segment label="Study room" value={c.room} options={ROOM_NAMES} onChange={(v) => set('company.room', v)} />
      </Setting>
      {c.room !== 'off' && <Setting name="Volume of the room"><Slider label="Volume of the room" value={c.roomVolume} min={0} max={1} step={0.05} format={pct} onChange={(v) => set('company.roomVolume', v)} /></Setting>}
    </section>
  )
}

/** Everything for one subject: opens its apps, starts the session and knows what belongs to it. */
export function StudyModes() {
  const s = useUi()
  const { modes } = s.settings.company
  const [all, setAll] = useState<StudyMode['apps'] | null>(null)
  const [m, setM] = useState<Omit<StudyMode, 'id' | 'work'> & { work: string }>({ name: '', goal: '', minutes: 50, mode: s.settings.guard.mode, places: ['laptop'], apps: [], work: '' })
  const change = (c: Partial<typeof m>) => setM((x) => ({ ...x, ...c }))
  const ready = m.name.trim() !== '' && m.goal.trim() !== '' && m.minutes >= 1 && m.minutes <= 480
  const add = () => {
    set('company.modes', [...modes, { ...m, id: `m${Date.now()}`, name: m.name.trim(), goal: m.goal.trim(), work: m.work.split(',').map((w) => w.trim()).filter((w) => w.length >= 2).slice(0, 20) }])
    setAll(null)
    change({ name: '', goal: '', apps: [], work: '' })
  }
  return (
    <section>
      <h2>Study modes</h2>
      <p className="dim">One click, or its name after {s.settings.hotkeys.command}, opens the apps and starts the session.</p>
      {modes.map((x) => (
        <div className="set" key={x.id}>
          <div className="cut">{x.name}<small className="cut" style={{ display: 'block' }}>{x.goal}, {x.minutes} min{x.apps.length > 0 && `. Opens ${x.apps.map((a) => a.name).join(', ')}`}{x.work.length > 0 && `. Belongs to it: ${x.work.join(', ')}`}</small></div>
          <button className="link" onClick={() => set('company.modes', modes.filter((y) => y.id !== x.id))}>Remove</button>
          <button className="btn" disabled={s.session !== null || !s.settings.features.guard} onClick={() => void call('study.mode', x.id)}>Start</button>
        </div>
      ))}
      {all === null ? <button className="btn" style={{ marginTop: 16 }} disabled={modes.length >= 8} onClick={() => void call('apps.list').then((a) => setAll(a as StudyMode['apps']))}>Add study mode</button>
      : <form style={{ paddingTop: 12, display: 'grid', gap: 12 }} onSubmit={(e) => { e.preventDefault(); if (ready) add() }}>
        <div className="row">
          <input className="field" aria-label="Name" placeholder="Name, for example Maths" maxLength={40} value={m.name} style={{ width: 200 }} onChange={(e) => change({ name: e.target.value })} />
          <input className="field grow" aria-label="Goal of the mode" placeholder="What will you work on?" maxLength={200} value={m.goal} onChange={(e) => change({ goal: e.target.value })} />
          <input className="field" type="number" aria-label="Minutes of the mode" min={1} max={480} value={m.minutes} style={{ width: 70 }} onChange={(e) => change({ minutes: Math.round(Number(e.target.value)) })} /><span className="dim">min</span>
        </div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="seg" role="group" aria-label="Places of the mode">{PLACES.map(([id, n]) => <button key={id} type="button" aria-pressed={m.places.includes(id)} onClick={() => { const p: Place[] = m.places.includes(id) ? m.places.filter((y) => y !== id) : [...m.places, id]; if (p.length > 0) change({ places: p }) }}>{n}</button>)}</div>
          <Select<GuardMode> label="Strictness of the mode" value={m.mode} options={MODES.map(([id, n]) => [id, n])} onChange={(v) => change({ mode: v })} />
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <Select label="Open an app" width={220} value="" options={[['', 'Open an app with it'], ...all.filter((a) => !m.apps.some((x) => x.id === a.id)).map((a): [string, string] => [a.id, a.name])]} onChange={(id) => { const a = all.find((x) => x.id === id); if (a && m.apps.length < 8) change({ apps: [...m.apps, a] }) }} />
          {m.apps.map((a) => <button key={a.id} type="button" className="link" title="Remove" onClick={() => change({ apps: m.apps.filter((x) => x.id !== a.id) })}>{a.name} ×</button>)}
        </div>
        <input className="field" aria-label="What belongs to it" placeholder="Pages or words that belong to it, for example youtube.com, GeoGebra" value={m.work} onChange={(e) => change({ work: e.target.value })} />
        <div className="row" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={() => setAll(null)}>Cancel</button><button className="btn main" disabled={!ready}>Save</button></div>
      </form>}
    </section>
  )
}

const DAYS: [number, string][] = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']]

export function StudyTimes() {
  const { times } = useUi().settings.company
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5])
  const [time, setTime] = useState('16:00')
  const [goal, setGoal] = useState('')
  const [minutes, setMinutes] = useState(50)
  const ready = goal.trim() !== '' && days.length > 0 && /^\d\d:\d\d$/.test(time) && minutes >= 1 && minutes <= 480
  const add = () => {
    const t: StudyTime = { id: `t${Date.now()}`, days: [...days].sort(), time, goal: goal.trim(), minutes }
    set('company.times', [...times, t])
    setGoal('')
  }
  return (
    <section>
      <h2>Study times</h2>
      <p className="dim">Iris reminds you in the pill, and again ten minutes later. It never starts a session or the camera by itself.</p>
      {times.map((t) => (
        <div className="set" key={t.id}>
          <div className="cut">{t.goal}<small>{t.days.length === 7 ? 'Every day' : DAYS.filter(([d]) => t.days.includes(d)).map(([, n]) => n).join(', ')}, {t.time}, {t.minutes} min</small></div>
          <button className="link" onClick={() => set('company.times', times.filter((x) => x.id !== t.id))}>Remove</button>
        </div>
      ))}
      <form style={{ paddingTop: 12, display: 'grid', gap: 12 }} onSubmit={(e) => { e.preventDefault(); if (ready) add() }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="seg" role="group" aria-label="Days">{DAYS.map(([d, n]) => <button key={d} type="button" aria-pressed={days.includes(d)} onClick={() => setDays((x) => (x.includes(d) ? x.filter((y) => y !== d) : [...x, d]))}>{n}</button>)}</div>
          <input className="field" type="time" aria-label="Time" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <div className="row">
          <input className="field grow" aria-label="Goal" placeholder="What will you work on?" maxLength={200} value={goal} onChange={(e) => setGoal(e.target.value)} />
          <input className="field" type="number" aria-label="Minutes" min={1} max={480} value={minutes} style={{ width: 70 }} onChange={(e) => setMinutes(Math.round(Number(e.target.value)))} /><span className="dim">min</span>
          <button className="btn" disabled={!ready}>Add</button>
        </div>
      </form>
    </section>
  )
}
