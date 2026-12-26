import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { RecCommand, RecorderView, Watch } from '../../shared/recording'
import type { VisionFrame } from '../../shared/signals'
import { CAMERA } from '../control/Home'
import { useDevices } from '../control/Settings'
import { call, connect, useUi } from '../store'
import { Select, Switch } from '../ui/controls'
import { beep } from '../ui/sound'
import { RoomMap } from './RoomMap'
import { drawPicture, stage, stats, take } from './view'
import '../styles.css'

const rec = (c: RecCommand) => void call('rec.run', c)
const GROUPS = { hands: 'Hands', eyes: 'Eyes', phone: 'Phone', mouth: 'Mouth' }

let connected: Promise<void> | null = null
export async function mount(): Promise<() => void> {
  await (connected ??= connect())
  const root = createRoot(document.getElementById('root')!)
  root.render(<LiveView />)
  return () => root.unmount()
}

function LiveView() {
  const s = useUi()
  const [watch, setWatch] = useState<Watch | null>(null)
  const [picture, setPicture] = useState(stage.picture)
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => window.iris.on('watch', setWatch), [])
  useEffect(() => window.iris.on('sound', beep), [])
  // The simulator has no camera picture, only the numbers.
  useEffect(() => window.iris.on('view.frame', (f: VisionFrame) => {
    take(f)
    drawPicture(null)
  }), [])
  useEffect(() => {
    stage.canvas = canvas.current
    return () => void (stage.canvas = null)
  }, [])
  const cameras = useDevices('videoinput')
  const r = s.recorder
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !r && window.close()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [r])
  return (
    <div className="lv">
      <canvas ref={canvas} aria-label="Camera picture with what Iris detects" />
      {s.camera !== 'on' && <p className="off">{s.settings.devices.cameraAllowed || s.sim ? CAMERA[s.camera] : 'The camera is not allowed. Turn it on in Settings.'}</p>}
      {r?.phase === 'lead' && <div className="count big">{r.lead}</div>}
      <aside>
        {r ? <Recorder r={r} /> : <Now w={watch} />}
      </aside>
      <footer>
        {r?.cue ? <div className="cue" key={r.cue.index}><b>{r.cue.text}</b><span>{r.cue.index + 1} of {r.cue.total}</span></div> : <>
          <Switch label="Show the picture" on={picture} onChange={(v) => { stage.picture = v; setPicture(v) }} />
          <span>Picture<small style={{ display: 'block' }}>Never saved</small></span>
          <Speed />
          <Select label="Camera" width={200} value={s.settings.devices.cameraId} options={cameras} onChange={(v) => void call('view.camera', v)} />
          <button className="btn" onClick={() => window.close()}>Close{r ? '' : ', Esc'}</button>
        </>}
      </footer>
    </div>
  )
}

function Speed() {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 500)
    return () => clearInterval(t)
  }, [])
  return (
    <dl className="speed">
      {([['camera', 'Pictures'], ['hands', 'Hands'], ['face', 'Face'], ['body', 'Body'], ['look', 'Line of sight'], ['phone', 'Things']] as const).map(([id, name]) => {
        const v = stats(id)
        return <div key={id}><dt>{name}</dt><dd>{v ? `${v.rate.toFixed(v.rate < 10 ? 1 : 0)} per s` : 'Off'}</dd><dd className="dim">{v && id !== 'camera' ? `${Math.round(v.ms)} ms each, ${Math.round(v.age)} ms old` : ''}</dd></div>
      })}
    </dl>
  )
}

const time = (t: number) => new Date(t).toLocaleTimeString('en-GB')

function Now({ w }: { w: Watch | null }) {
  const s = useUi()
  const [sure, setSure] = useState(false)
  if (!w) return null
  const p = Math.round(w.phone.score * 100)
  const open = s.gaze.surfaces.filter((x) => x.kind === 'display' && x.errorCm === null).length
  return (
    <>
      <h2>Hand</h2>
      <p>{w.gesture.name}{w.gesture.score !== null && <span className="dim">, hand {Math.round(w.gesture.score * 100)} % sure</span>}</p>
      {w.gesture.checks.length > 0 && <ul className="checks">{w.gesture.checks.map((c) => <li key={c.text} data-ok={c.ok}>{c.text}<span>{c.ok ? 'yes' : 'no'}</span></li>)}</ul>}
      <h2>Looking at</h2>
      <p>{w.look}</p>
      {(open > 0 || s.gaze.outdated) && <button className="btn main" style={{ flexShrink: 0, margin: '8px 0', alignSelf: 'start' }} disabled={s.camera !== 'on'} onClick={() => void call('view.setup')}>{s.gaze.calibrated ? 'Set up the rest, 40 s per display' : 'Set up your eyes, 40 s per display'}</button>}
      {w.map && <RoomMap m={w.map} />}
      <h2>Face</h2>
      <p>{w.face}</p>
      <h2>Body</h2>
      <p>{w.body}</p>
      <h2>Phone</h2>
      <p>{w.phone.seen === null ? 'Not checked right now' : w.phone.seen ? `In the picture, ${p} % sure` : p >= 10 ? `Not sure enough, ${p} %. It counts from 50 %` : 'Not in the picture'}</p>
      <h2>Things</h2>
      <p>{w.things.length > 0 ? w.things.join('. ') : 'Nothing that Iris knows: bottle, cup, food, book, remote control, laptop'}</p>
      {w.around.length > 0 && <p className="dim">Also there, without any effect: {w.around.join(', ')}</p>}
      <h2>Guard</h2>
      <p>{w.guard.text}</p>
      {w.guard.evidence.length > 0 && <ul className="checks">{w.guard.evidence.map((e) => <li key={e.text} data-ok={e.seconds > 0}>{e.text}<span>{e.limit === null ? `${e.seconds} s` : `${e.seconds} of ${e.limit} s`}</span></li>)}</ul>}
      <h2>What happened</h2>
      <ol className="past" tabIndex={0} aria-label="What happened">{w.history.length === 0 ? <li className="dim">Nothing yet. Show a hand.</li> : w.history.map((h, i) => <li key={`${h.at}-${w.history.length - i}`}><time>{time(h.at)}</time>{h.text}</li>)}</ol>
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn main" onClick={() => rec('open')}>Record examples</button>
        <button className="btn" onClick={() => (sure ? rec('delete') : undefined, setSure(!sure))} onBlur={() => setSure(false)}>{sure ? 'Really delete?' : 'Delete recordings'}</button>
      </div>
    </>
  )
}

function Recorder({ r }: { r: RecorderView }) {
  const busy = r.phase === 'lead' || r.phase === 'recording'
  const typing = r.step?.id === 'typing' && busy
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && busy) return rec('stop')
      if (e.key !== ' ' || typing || e.repeat) return
      // Otherwise a focused button would react to the same key.
      e.preventDefault()
      if (r.phase === 'ready') rec('go')
      else if (r.phase === 'saved') rec('next')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [r.phase, busy, typing])
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => void current.current?.scrollIntoView({ block: 'nearest' }), [r.index])
  const done = r.steps.filter((x) => x.done).length
  return (
    <>
      <div className="row"><small className="grow">{done} of {r.steps.length} recorded{r.minutesLeft > 0 ? `, about ${r.minutesLeft} min left` : ''}</small><button className="link" disabled={busy} onClick={() => rec('close')}>Close recorder</button></div>
      <div className="step" role="status">
        {r.step ? <>
          <small>{GROUPS[r.step.group]}</small>
          <h1>{r.step.title}</h1>
          <p className="dim">{r.step.how}</p>
          {typing && <textarea className="field" autoFocus aria-label="Type anything" style={{ height: 88, width: '100%', padding: 12, marginTop: 12, resize: 'none' }} />}
          {busy ? <div className="meter"><i style={{ transform: `scaleX(${r.progress})` }} /></div>
          : r.problem ? <p style={{ marginTop: 16 }}>{r.problem}</p>
          : r.phase === 'saved' ? <p style={{ marginTop: 16 }}>Recorded.</p> : null}
          <div className="row" style={{ marginTop: 20 }}>
            {busy ? <button className="btn" onClick={() => rec('stop')}>Stop, Esc</button>
            : r.phase === 'saved' ? <><button className="btn main" onClick={() => rec('next')}>Next, Space</button><button className="btn" onClick={() => rec('again')}>Repeat</button></>
            : <><button className="btn main" onClick={() => rec('go')}>Start, Space</button><button className="btn" onClick={() => rec('next')}>Skip</button><button className="btn" disabled={r.index === 0} onClick={() => rec('back')}>Back</button></>}
          </div>
        </> : <><h1>That was everything</h1><p className="dim">Pick a step below to record it again, or close the recorder.</p></>}
      </div>
      <div className="steps">
        {r.steps.map((x, i) => (
          <button key={x.id} ref={i === r.index ? current : undefined} disabled={busy} aria-current={i === r.index} onClick={() => void call('rec.goTo', x.id)}>
            <span className="grow cut">{x.title}</span><span className="dim">{x.done ? 'Recorded' : ''}</span>
          </button>
        ))}
      </div>
    </>
  )
}
