import { useEffect, useMemo } from 'react'
import { call, useUi } from '../store'
import { DotField, type Figure } from '../ui/DotField'
import { eye, focus, ring } from '../ui/shapes'
import { mix } from '../ui/dots'

const ZONE = {
  tablet: ['Look at your tablet', 'Let your eyes move across it.'],
  paper: ['Look at your paper', 'Let your eyes move across it.'],
  phone: ['Look at where your phone lies', 'Just the spot. The phone does not have to be there.']
}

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

/** One dot draws together while it is looked at, then flows to the next place. */
function Run() {
  const c = useUi().calibration
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && void call('gaze.cancel')
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  const step = c?.step
  const x = step?.type === 'dot' ? step.at.x - innerWidth / 2 : 0
  const y = step?.type === 'dot' ? step.at.y - innerHeight / 2 : -90
  const progress = c?.progress ?? 0
  const kind = step?.type
  const figure = useMemo<Figure>(() => ({
    key: kind === 'done' || kind === 'failed' ? 'eye' : 'gaze', live: kind === 'zone',
    points: (t) => (kind === 'done' || kind === 'failed' ? eye().map((p) => ({ ...p, x: p.x * 2, y: p.y * 2 })) : kind === 'zone' ? ring(t, 29, mix(9, 5, progress)) : focus(progress)).map((p) => ({ ...p, x: x + p.x * 4, y: y + p.y * 4, r: 1.8 }))
  }), [x, y, progress, kind])
  if (!step) return null
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000', cursor: step.type === 'dot' ? 'none' : 'default' }}>
      <DotField figure={figure} width={innerWidth} height={innerHeight} pitch={1} radius={1} style={{ position: 'absolute', inset: 0 }} />
      {step.type !== 'dot' && (
        <div style={{ position: 'absolute', left: 0, right: 0, top: '50%', textAlign: 'center' }}>
          {step.type === 'zone' ? <><h1>{ZONE[step.zone][0]}</h1><p className="dim" style={{ marginTop: 8 }}>{step.phase === 'ready' ? ZONE[step.zone][1] : 'Hold on'}</p></>
          : step.type === 'done' ? <><h1>{step.errorCm.toFixed(1)} cm off on average</h1><p className="dim" style={{ marginTop: 8 }}>{step.errorCm <= 3.5 ? 'Good enough to tell your windows apart.' : 'Better light and a steady seat help. You can try again at any time.'}</p></>
          : <><h1>That did not work</h1><p className="dim" style={{ marginTop: 8 }}>{step.message}</p></>}
          {(step.type === 'done' || step.type === 'failed') && <button className="btn tall main" autoFocus style={{ marginTop: 32 }} onClick={() => void call('gaze.cancel')}>Done</button>}
        </div>
      )}
      {step.type === 'dot' && step.index === 0 && <p className="dim" style={{ position: 'absolute', left: 0, right: 0, bottom: 64, textAlign: 'center' }}>Follow the dot with your eyes. Esc stops.</p>}
    </div>
  )
}
