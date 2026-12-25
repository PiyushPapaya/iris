import { useEffect, useState, type ReactNode } from 'react'
import type { SimInput } from '../../main/sim/sim'
import { call, live, useLive, useUi } from '../store'

interface Log { log: string[]; input: SimInput; pill: string; pos: { x: number; y: number } }
const sim = (key: keyof SimInput, value: string | number | boolean) => void call('sim.set', { key, value })
const run = (name: string) => void call('sim.run', name)

/** Drives every signal by hand. Only exists in the simulator. */
export function Dev() {
  const s = useUi()
  const [d, setD] = useState<Log | null>(null)
  useEffect(() => window.iris.on('dev.log', setD), [])
  const fps = useLive((l) => Math.round(l.fps))
  const latency = useLive((l) => Math.round(l.latency))
  const gaze = useLive((l) => (l.gaze ? `${Math.round(l.gaze.x)}, ${Math.round(l.gaze.y)}` : 'none'))
  const zone = useLive((l) => l.zone ?? 'none')
  if (!d) return null
  const i = d.input
  const pick = (key: keyof SimInput, options: string[]) => (
    <select className="field" aria-label={key} value={String(i[key])} onChange={(e) => sim(key, e.target.value)}>{options.map((o) => <option key={o}>{o}</option>)}</select>
  )
  const slide = (key: keyof SimInput, min: number, max: number) => (
    <Line name={key}><input type="range" aria-label={key} min={min} max={max} step={0.01} value={Number(i[key])} style={{ '--at': `${((Number(i[key]) - min) / (max - min)) * 100}%` } as React.CSSProperties} onChange={(e) => sim(key, Number(e.target.value))} /></Line>
  )
  const check = (key: keyof SimInput) => <label className="row"><input type="checkbox" checked={Boolean(i[key])} onChange={(e) => sim(key, e.target.checked)} />{key}</label>
  return (
    <div className="page" style={{ height: '100%', padding: 20, background: 'var(--raised)' }}>
      <small>Simulator. {fps} fps, {latency} ms, gaze {gaze}, zone {zone}, pill {d.pill}, cursor {Math.round(d.pos.x)}, {Math.round(d.pos.y)}</small>
      <Group name="Guard">
        <Line name="front">{pick('app', ['sheet', 'notes', 'browser', 'lecture', 'instagram', 'code', 'steam', 'private'])}</Line>
        <Line name="beside">{pick('beside', ['none', 'sheet', 'notes', 'instagram', 'lecture', 'steam'])}</Line>
        <Line name="verdict">{pick('verdict', ['yes', 'no', 'unsure'])}</Line>
        <Line name="camera">{pick('camera', ['on', 'off', 'covered', 'busy', 'denied', 'missing'])}</Line>
        <div className="row" style={{ gap: 16 }}>{check('face')}{check('phone')}{check('idle')}</div>
        <Buttons names={['phone', 'paper', 'reset']} />
        <div className="row">{[10, 60, 600].map((n) => <button key={n} className="btn" onClick={() => run(`skip:${n}`)}>Skip {n} s</button>)}</div>
      </Group>
      <Group name="Air">
        <Line name="hand">{pick('hand', ['none', 'palm', 'point', 'two', 'fist'])}</Line>
        <Line name="pinch">{pick('pinch', ['none', 'index', 'middle', 'pinky'])}</Line>
        {slide('handX', 0.2, 1.4)}{slide('handY', 0.2, 1)}
        <Buttons names={['click', 'doubleClick', 'drag', 'rightClick', 'scroll', 'swipe', 'wheel', 'zoom', 'dropHand']} />
      </Group>
      <Group name="Gaze">
        {slide('gazeX', -0.5, 2)}{slide('gazeY', -0.5, 2)}{slide('light', 0, 1)}
        <Buttons names={['lookAside']} />
      </Group>
      <Group name="Lips">
        <div className="row" style={{ flexWrap: 'wrap' }}>{s.settings.lips.commands.slice(0, 14).map((c) => <button key={c.id} className="btn" onClick={() => run(`lips:${c.id}`)}>{c.label}</button>)}<button className="btn" onClick={() => run('lips:nonsense words')}>Unknown</button></div>
      </Group>
      <Group name="Actions"><pre style={{ fontSize: 12, lineHeight: '16px', color: 'var(--dim)' }}>{d.log.slice(-12).reverse().join('\n') || 'Nothing yet'}</pre></Group>
      <small>Signal confidence: face {live().signalConfidence.face.toFixed(2)}, hands {live().signalConfidence.hands.toFixed(2)}, phone {live().signalConfidence.phone.toFixed(2)}</small>
    </div>
  )
}
const Group = ({ name, children }: { name: string; children: ReactNode }) => <section style={{ marginTop: 20, display: 'grid', gap: 8 }}><h2>{name}</h2>{children}</section>
const Line = ({ name, children }: { name: string; children: ReactNode }) => <div className="row"><span className="grow dim">{name}</span>{children}</div>
const Buttons = ({ names }: { names: string[] }) => <div className="row" style={{ flexWrap: 'wrap' }}>{names.map((n) => <button key={n} className="btn" onClick={() => run(n)}>{n}</button>)}</div>
