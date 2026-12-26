import { useEffect, useState } from 'react'
import { ROOM_KINDS, type RoomKind } from '../../engine/room'
import type { RoomRunView } from '../../shared/state'
import { call, useLive, useUi } from '../store'
import { Setting } from '../ui/controls'
import { beep } from '../ui/sound'

const NAMES: Record<RoomKind, string> = { window: 'Window', tv: 'TV', sofa: 'Sofa', door: 'Door', shelf: 'Shelf', whiteboard: 'Whiteboard', other: 'Other' }
const SIDE = { middle: 'Sit as you always do.', left: 'Lean to the left, about a hand\'s length, and stay there.', right: 'Now lean to the right in the same way.' }

/** Places beside the desk. What the webcam cannot know is said here and not hidden. */
export function Room() {
  const s = useUi()
  const { places, close, test } = s.room
  const at = useLive((l) => l.room.place ?? '')
  const [naming, name] = useState<string | null>(null)
  const ready = s.settings.devices.cameraAllowed && s.camera === 'on'
  const add = (kind: RoomKind, as: string) => { name(null); void call('room.add', { kind, name: as }) }
  const targets = places.length + s.gaze.surfaces.filter((x) => x.kind === 'display' && x.errorCm !== null).length
  return (
    <section>
      <h2>In the room</h2>
      <p>Iris can also notice that you look at the window or the TV. The camera sees only you, not the room, so all it has is a direction that is some degrees off. 4 degrees are about 17 cm at 2.5 m: enough for a door, not for a word in a book. What lies behind you or far to the side cannot be seen at all. Places never count as work or as a distraction.</p>
      <div className="row" style={{ padding: '12px 0 4px', flexWrap: 'wrap' }}>
        <span className="grow dim">Add a place</span>
        {ROOM_KINDS.map((k) => <button key={k} className="btn" disabled={!ready} onClick={() => (k === 'other' ? name('') : add(k, places.some((p) => p.name === NAMES[k]) ? `${NAMES[k]} ${places.filter((p) => p.kind === k).length + 1}` : NAMES[k]))}>{NAMES[k]}</button>)}
      </div>
      {naming !== null && <Setting name="Its name"><input className="field" autoFocus aria-label="Name of the place" maxLength={40} value={naming} onChange={(e) => name(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && naming.trim() && add('other', naming.trim())} />
        <button className="btn main" disabled={!naming.trim()} onClick={() => add('other', naming.trim())}>Set up</button></Setting>}
      {places.map((p) => <Setting key={p.id} name={p.name + (at === p.id ? ', you look there now' : '')} about={`${p.far === null ? 'Distance not known, so only the direction counts' : `Roughly ${p.far < 100 ? `${Math.round(p.far / 10) * 10} cm` : `${(p.far / 100).toFixed(1)} m`} away`}. About ${p.error.toFixed(0)} degrees off.`}>
        <button className="link" onClick={() => void call('room.remove', p.id)}>Remove</button>
        <button className="btn" disabled={!ready} onClick={() => void call('room.again', p.id)}>Set up again</button>
      </Setting>)}
      {close.map((c) => <Setting key={c.ids.join()} name={`${c.names[0]} and ${c.names[1]} are too close`} about={`They lie ${c.deg} degrees apart from where you sit. Iris cannot tell them apart and will say neither.`}><button className="btn main" onClick={() => void call('room.join', c.ids)}>Join them</button></Setting>)}
      {places.length > 0 && <Setting name="Test" about={`Iris names ten places and displays, you look at them. ${test ? `Last time ${test.right} of ${test.of} right, ${test.unknown} unknown.` : 'Best done on another day than the setup.'}`}><button className="btn" disabled={!ready || targets < 2} onClick={() => void call('room.test')}>Start</button></Setting>}
    </section>
  )
}

export function RoomRun({ run }: { run: RoomRunView }) {
  const s = useUi()
  const t = s.room.test
  const p = s.room.places.find((x) => x.name === run.name)
  useEffect(() => window.iris.on('cue', () => beep('cue')), [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat) return
      if (e.key === 'Escape') void call('room.step', 'stop')
      if (e.key === ' ') {
        e.preventDefault()
        void call('room.step', 'go')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const said = run.over
    ? run.kind === 'test' ? [`${t!.right} of ${t!.of} right`, `${t!.unknown} times Iris did not know. ${t!.wrong.length > 0 ? `${t!.wrong.join('. ')}.` : 'It never named a wrong place.'}`]
      : [`${run.name} is set up`, !p?.far ? 'Its distance is not certain, so only the direction counts.' : `Roughly ${(p.far / 100).toFixed(1)} m away.`]
    : [run.name, run.recording ? 'Look there until you hear the sound.' : s.camera !== 'on' ? 'Waiting for the camera.' : run.problem ?? (run.kind === 'test' ? 'Press Space, then look there until you hear the sound.' : `${SIDE[run.side ?? 'middle']} Press Space, then look at one point of it until you hear the sound.`)]
  return (
    <div style={{ height: '100%', display: 'grid', placeContent: 'center', justifyItems: 'center', textAlign: 'center' }}>
      <h1>{said[0]}</h1>
      <p className="dim" style={{ marginTop: 8, minHeight: 60, maxWidth: 440 }} role="status">{said[1]}</p>
      <div className="row" style={{ marginTop: 24 }}>
        {!run.over && <button className="btn tall" onClick={() => void call('room.step', 'stop')}>Close</button>}
        <button className="btn tall main" disabled={run.recording || (!run.over && s.camera !== 'on')} onClick={(e) => { e.currentTarget.blur(); void call('room.step', 'go') }}>{run.over ? 'Done' : 'Look, Space'}</button>
      </div>
      {!run.over && <small style={{ marginTop: 16 }}>{run.index + 1} of {run.total}</small>}
    </div>
  )
}
