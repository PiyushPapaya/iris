import { useState } from 'react'
import type { Device, DeviceKind } from '../../shared/settings'
import { call, set, useUi } from '../store'
import { Segment, Setting, Slider, Switch } from '../ui/controls'
import type { PageProps } from './Control'
import { Desk } from './Desk'
import { Room, RoomRun } from './Room'

const KINDS: [DeviceKind, string][] = [['tablet', 'Tablet'], ['paper', 'Paper'], ['phone', 'Phone']]

/** The desk: every display, everything beside it, and the calibration of each. */
export function Places() {
  const s = useUi()
  const { devices, distractions } = s.settings.gaze
  const all = s.gaze.surfaces
  const [picked, pick] = useState<string | null>(null)
  const p = all.find((x) => x.id === picked) ?? all[0]
  const ready = s.settings.devices.cameraAllowed && s.camera === 'on'
  const open = all.filter((x) => x.errorCm === null)
  const change = (id: string, to: Partial<Device>) => set('gaze.devices', devices.map((d) => (d.id === id ? { ...d, ...to } : d)))
  const add = (kind: DeviceKind, name: string) => {
    const id = `${kind}-${Date.now()}`
    const right = Math.max(...all.map((x) => x.rect.x + x.rect.width))
    const low = Math.max(...all.map((x) => x.rect.y + x.rect.height))
    set('gaze.devices', [...devices, { id, kind, name, x: kind === 'paper' ? all[0]!.rect.x : right + 80, y: kind === 'paper' ? low + 80 : low - 600 }])
    if (kind === 'phone') set('gaze.distractions', [...distractions, id])
    pick(id)
  }
  const start = (ids: string[]) => void call('gaze.calibrate', { kind: 'full', surfaces: ids })
  if (!p) return null
  const off = distractions.includes(p.id)
  return (
    <>
      <Desk surfaces={all} picked={p.id} onPick={pick} onMove={(id, x, y) => change(id, { x, y })} />
      <div className="row" style={{ padding: '12px 0 4px' }}>
        <span className="grow dim">Add what else you look at</span>
        {KINDS.map(([kind, name]) => <button key={kind} className="btn" disabled={devices.length >= 8} onClick={() => add(kind, name)}>{name}</button>)}
      </div>
      <Setting name={p.name} about={p.errorCm === null ? 'Not set up, so Iris never says you look at it, and never that you look away.' : p.kind === 'display' ? `${p.errorCm.toFixed(1)} cm off on average, measured on places it had not seen.` : `Set up. Corners guessed from the other points are ${p.errorCm.toFixed(1)} cm off.`}>
        {p.errorCm !== null && <button className="link" onClick={() => void call('gaze.remove', p.id)}>Forget</button>}
        <button className={p.errorCm === null ? 'btn main' : 'btn'} disabled={!ready} onClick={() => start([p.id])}>{p.errorCm === null ? 'Set up' : 'Set up again'}</button>
      </Setting>
      {p.kind !== 'display' && <Setting name="Name"><button className="link" onClick={() => { set('gaze.devices', devices.filter((d) => d.id !== p.id)); void call('gaze.remove', p.id); pick(null) }}>Remove</button>
        <input key={p.id} className="field" aria-label="Name" maxLength={40} defaultValue={p.name} onBlur={(e) => e.target.value.trim() && change(p.id, { name: e.target.value.trim() })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></Setting>}
      <Setting name="During a session" about="What Guard makes of it when you look there."><Segment label="During a session" value={off ? 'off' : 'work'} options={[['work', 'Work'], ['off', 'Distraction']]} onChange={(v) => set('gaze.distractions', v === 'off' ? [...distractions, p.id] : distractions.filter((x) => x !== p.id))} /></Setting>
      <div className="row" style={{ paddingTop: 16 }}>
        <button className={open.length > 0 ? 'btn tall main' : 'btn tall'} disabled={!ready} onClick={() => start((open.length > 0 ? open : all).map((x) => x.id))}>{open.length === 0 ? 'Set up everything again' : open.length === all.length ? 'Set up everything' : `Set up what is missing, ${open.length}`}</button>
        <small>{ready ? 'About 40 seconds per display. You set the pace; every point waits for you.' : s.settings.devices.cameraAllowed ? 'Waiting for the camera. Turn Gaze on first.' : 'Allow the camera in Settings first.'}</small>
      </div>
    </>
  )
}

export function Gaze(_: PageProps) {
  const s = useUi()
  const g = s.settings.gaze
  if (s.room.run) return <RoomRun run={s.room.run} />
  return (
    <>
      <header><h1>Gaze</h1><p>Iris sees which display you look at and roughly where. Looking alone never clicks, types or closes anything.</p></header>
      <Setting name="Gaze" about="Uses the camera while it is on."><Switch label="Gaze" on={s.settings.features.gaze} onChange={(v) => set('features.gaze', v)} /></Setting>
      <Setting name="Live eye tracker" about="A dot on your displays that follows your eyes. The ring is as wide as the usual error."><Switch label="Live eye tracker" on={g.tracker} onChange={(v) => set('gaze.tracker', v)} /></Setting>
      <section>
        <h2>Your desk</h2>
        <Places />
        {s.gaze.outdated && <p>Iris now reads your line of sight, which stays right when you move or turn your head. Set up every display and device above once more to use it.</p>}
        {s.gaze.calibrated && <Setting name="Touch-up" about={s.gaze.touchUp ? 'Your last clicks were further off than usual. Five dots per display fix that.' : 'Five dots per display, for when it feels a little off.'}><button className={s.gaze.touchUp ? 'btn main' : 'btn'} disabled={s.camera !== 'on'} onClick={() => void call('gaze.calibrate', { kind: 'touchup', surfaces: [] })}>Start</button></Setting>}
      </section>
      <Room />
      <section>
        <h2>Behaviour</h2>
        <Setting name="Focus without a pinch" about="The looked-at window comes forward by itself. Never while you type or drag."><Switch label="Focus without a pinch" on={g.autoFocus} onChange={(v) => set('gaze.autoFocus', v)} /></Setting>
        <Setting name="Look time" about="How long you look before a window is picked."><Slider label="Look time" value={g.dwellMs} min={150} max={2000} step={50} format={(v) => `${(v / 1000).toFixed(2)} s`} onChange={(v) => set('gaze.dwellMs', v)} /></Setting>
        <Setting name="Dim everything else" about="How dark the rest of the screen gets."><Slider label="Dim strength" value={g.dim} min={0} max={0.7} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set('gaze.dim', v)} /></Setting>
        <Setting name="Improve from clicks" about="Your own clicks show where you look. Odd ones are ignored."><Switch label="Improve from clicks" on={g.learnFromClicks} onChange={(v) => set('gaze.learnFromClicks', v)} /></Setting>
        <Setting name="Reading scroll" about="Scrolls slowly while you read at the lower edge."><Switch label="Reading scroll" on={g.readingScroll} onChange={(v) => set('gaze.readingScroll', v)} /></Setting>
      </section>
    </>
  )
}
