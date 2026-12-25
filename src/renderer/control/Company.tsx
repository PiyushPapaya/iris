import { useEffect, useRef, useState } from 'react'
import type { Room, StudyTime } from '../../shared/settings'
import { set, useUi } from '../store'
import { Segment, Setting, Slider, Switch } from '../ui/controls'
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
      <Setting name="Sounds" about="Soft with a message, clearer when the screen dims, and once more with a cover. With a phone in your hand it repeats. Never when Iris is unsure.">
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
