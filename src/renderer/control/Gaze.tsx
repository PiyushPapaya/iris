import { useState } from 'react'
import { call, set, useUi } from '../store'
import { Setting, Slider, Switch } from '../ui/controls'
import type { PageProps } from './Control'

type Zone = 'tablet' | 'paper' | 'phone'
const ZONES: [Zone, string][] = [['tablet', 'Tablet'], ['paper', 'Paper'], ['phone', 'Phone']]

/** Name and places for a new calibration. */
export function Calibrate({ first }: { first?: string }) {
  const s = useUi()
  const [name, setName] = useState(first ?? 'Desk')
  const [zones, setZones] = useState<Zone[]>(['paper', 'phone'])
  const ready = s.settings.devices.cameraAllowed && s.camera === 'on'
  return (
    <>
      <Setting name="Seat" about="Each seat or dock keeps its own calibration."><input className="field" aria-label="Seat" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></Setting>
      <Setting name="Other places" about="Guard then knows that looking there is fine, or not.">
        <div className="seg" role="group" aria-label="Other places">{ZONES.map(([id, n]) => <button key={id} aria-pressed={zones.includes(id)} onClick={() => setZones(zones.includes(id) ? zones.filter((z) => z !== id) : [...zones, id])}>{n}</button>)}</div>
      </Setting>
      <div className="row" style={{ paddingTop: 16 }}>
        <button className="btn tall main" disabled={!ready || !name.trim()} onClick={() => void call('gaze.calibrate', { kind: 'full', zones, name })}>Calibrate</button>
        <small>{ready ? 'Takes about 30 seconds. Sit as you usually do.' : s.settings.devices.cameraAllowed ? 'Waiting for the camera.' : 'Allow the camera in Settings first.'}</small>
      </div>
    </>
  )
}

export function Gaze(_: PageProps) {
  const s = useUi()
  const g = s.settings.gaze
  const [fresh, setFresh] = useState(false)
  const active = s.gaze.profiles.find((p) => p.id === g.profile) ?? s.gaze.profiles.at(-1)
  return (
    <>
      <header><h1>Gaze</h1><p>Look at a window to pick it, pinch to bring it forward. Looking alone never clicks, types or closes anything.</p></header>
      <Setting name="Gaze" about="Uses the camera while it is on."><Switch label="Gaze" on={s.settings.features.gaze} onChange={(v) => set('features.gaze', v)} /></Setting>
      <section>
        <h2>Calibration</h2>
        {s.gaze.profiles.map((p) => (
          <Setting key={p.id} name={p.name} about={`${p.errorCm.toFixed(1)} cm off on average`}>
            <button className="link" onClick={() => void call('gaze.removeProfile', p.id)}>Remove</button>
            <button className={p.id === active?.id ? 'btn main' : 'btn'} aria-pressed={p.id === active?.id} onClick={() => void call('gaze.useProfile', p.id)}>{p.id === active?.id ? 'In use' : 'Use'}</button>
          </Setting>
        ))}
        {active && <Setting name="Touch-up" about={s.gaze.touchUp ? 'Your last clicks were further off than usual. This takes 5 seconds.' : 'Four dots, 5 seconds. For when it feels a little off.'}><button className={s.gaze.touchUp ? 'btn main' : 'btn'} disabled={s.camera !== 'on'} onClick={() => void call('gaze.calibrate', { kind: 'touchup', zones: [], name: active.name })}>Start</button></Setting>}
        {active && !fresh ? <Setting name="New calibration" about="For another seat, or from scratch."><button className="btn" onClick={() => setFresh(true)}>Set up</button></Setting> : <Calibrate first={active?.name} />}
      </section>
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
