import { useEffect, useMemo, useRef } from 'react'
import { call, useUi } from '../store'
import { DotField, type Figure } from '../ui/DotField'
import { eye, focus } from '../ui/shapes'
import { beep } from '../ui/sound'
import { Tracker } from '../overlay/Tracker'

/** The dots of the recorder. They wait for the space bar instead of moving on by themselves. */
function Target({ x, y, recording }: { x: number; y: number; recording: boolean }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const c = ({ ' ': 'dot', Backspace: 'undo', Escape: 'stop' } as const)[e.key]
      if (c && !e.repeat) void call('rec.run', c)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const px = (x - 0.5) * innerWidth
  const py = (y - 0.5) * innerHeight
  const figure = useMemo<Figure>(() => ({ key: 'gaze', live: false, points: () => focus(recording ? 1 : 0).map((p) => ({ ...p, x: px + p.x * 4, y: py + p.y * 4, r: 1.8 })) }), [px, py, recording])
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000', cursor: 'none' }}>
      <DotField figure={figure} width={innerWidth} height={innerHeight} pitch={1} radius={1} style={{ position: 'absolute', inset: 0 }} />
      <p className="dim" style={{ position: 'absolute', left: 0, right: 0, bottom: y > 0.8 ? '45%' : 64, textAlign: 'center' }}>Look at the dot and press Space. Backspace goes back, Esc stops.</p>
    </div>
  )
}

export function Calibration() {
  const dot = useUi().recorder?.dot
  return dot ? <Target {...dot} /> : <Run />
}

const WHERE = [['top left corner', 0, 0], ['top right corner', 1, 0], ['middle', 0.5, 0.5], ['bottom right corner', 1, 1], ['bottom left corner', 0, 1]] as const
const SHAPE = { display: [0, 0], tablet: [320, 230], paper: [210, 300], phone: [130, 280] }
const step = (c: 'next' | 'back' | 'stop') => void call('gaze.step', c)

/** One dot after another. Each waits for the space bar or a click, then draws together while the eyes are recorded. */
function Run() {
  const c = useUi().calibration
  const s = c?.step
  const recording = s?.type === 'dot' && s.recording
  const over = s?.type === 'done' || s?.type === 'failed'
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat) return
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); step('next') }
      else if (e.key === 'Backspace') step('back')
      else if (e.key === 'Escape') step('stop')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const was = useRef(false)
  useEffect(() => {
    // A device is looked at away from the display, so the sound is the only sign.
    if (recording !== was.current) beep(recording ? 'start' : 'end')
    was.current = recording
  }, [recording])
  const device = c && c.surface !== 'display'
  const dot = s?.type === 'dot' && !device
  const x = dot ? (s.at.x - 0.5) * innerWidth : 0
  const y = dot ? (s.at.y - 0.5) * innerHeight : -150
  const progress = c?.progress ?? 0
  const figure = useMemo<Figure>(() => ({
    key: dot ? 'gaze' : 'eye', live: false,
    points: () => (dot ? focus(progress) : eye().map((p) => ({ ...p, x: p.x * 0.5, y: p.y * 0.5 }))).map((p) => ({ ...p, x: x + p.x * 4, y: y + p.y * 4, r: 1.8 }))
  }), [x, y, progress, dot])
  if (!c || !s) return null
  const [w, h] = SHAPE[c.surface] as [number, number]
  const move = s.type === 'dot' && s.move
  const spot = s.type === 'dot' ? WHERE.find(([, a, b]) => a === s.at.x && b === s.at.y) : undefined
  return (
    <div className="cal" style={{ cursor: dot ? 'none' : 'default' }} onClick={() => step('next')}>
      {(dot || s.type === 'intro') && <DotField figure={figure} width={innerWidth} height={innerHeight} pitch={1} radius={1} style={{ position: 'absolute', inset: 0 }} />}
      {over && <Tracker />}
      {s.type === 'intro' && <div className="mid"><h1>{c.name}</h1><p className="dim">{device ? `Put it where it usually lies. You will look at its corners and its middle; a sound tells you when to start and when you may look back here.` : 'Sit as you usually do. Look at each dot and press Space or click while you look at it. Hold your gaze until the sound.'}</p>
        <small>{s.total > 1 ? `${s.index + 1} of ${s.total}` : ''}</small></div>}
      {s.type === 'dot' && device && <div className="mid">
        <div className="thing" style={{ width: w, height: h }}><i data-on={recording} style={{ left: `${s.at.x * 100}%`, top: `${s.at.y * 100}%` }} /></div>
        <h1>{move ? `${c.name}: now move` : recording ? 'Hold on' : `${c.name}: ${spot?.[0] ?? 'middle'}`}</h1><p className="dim">{move ? 'Press Space, then keep looking at its middle for 8 seconds. Lean back, lean forward, turn the chair, until the sound.' : recording ? 'Until the sound.' : 'Look at the real one, not at this picture. Then press Space.'}</p></div>}
      {dot && move && <p className="dim" style={{ position: 'absolute', left: 0, right: 0, top: '62%', textAlign: 'center' }}>{recording ? 'Keep looking at the dot and move.' : 'Press Space, then keep looking at the dot for 8 seconds. Lean back, lean forward, turn the chair, until the sound.'}</p>}
      {s.type === 'done' && <div className="mid"><h1>{c.kind === 'touchup' ? 'Touched up' : s.results.map((r) => `${r.name}: ${r.errorCm.toFixed(1)} cm`).join(', ')}</h1>
        <p className="dim">{c.kind === 'touchup' ? '' : 'That is how far off it is on average. '}{s.right !== null ? `The right place was picked in ${Math.round(s.right * 100)} % of the pictures. ` : ''}Now look around on all displays: the dot shows where Iris thinks you look.</p></div>}
      {s.type === 'failed' && <div className="mid"><h1>That did not work</h1><p className="dim">{s.message}</p></div>}
      {c.problem && <p className="problem" role="alert" style={{ top: dot && s.at.y < 0.5 ? '62%' : '38%' }}>{c.problem}</p>}
      <div className="keys" style={{ opacity: dot && s.at.y > 0.8 ? 0 : 1 }} onClick={(e) => e.stopPropagation()}>
        {over ? <button className="btn tall main" onClick={() => step('next')}>Done</button> : dot ? <p className="dim">{s.index + 1} of {s.total}. Space: record. Backspace: back. Esc: finish.</p>
        : <><button className="btn tall" onClick={() => step('back')}>Back</button><button className="btn tall main" disabled={recording} onClick={() => step('next')}>{s.type === 'intro' ? 'Start, Space' : 'Record, Space'}</button><button className="btn tall" onClick={() => step('stop')}>Finish, Esc</button></>}
      </div>
    </div>
  )
}
