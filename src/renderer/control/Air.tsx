import { useEffect, useMemo, useState } from 'react'
import { ACTION_NAMES, GESTURE_NAMES } from '../../shared/labels'
import { ALLOWED_ACTIONS, GESTURES, type GestureId } from '../../shared/settings'
import { call, set, useLive, useUi } from '../store'
import { Select, Setting, Slider, Switch } from '../ui/controls'
import { DotField, type Figure } from '../ui/DotField'
import { hand } from '../ui/shapes'
import { ActionForm, describe } from './Actions'
import type { PageProps } from './Control'

const times = (v: number) => `${v.toFixed(1)}x`

export function Air({ go: _ }: PageProps) {
  const s = useUi()
  const a = s.settings.air
  const [practice, setPractice] = useState(false)
  const [edit, setEdit] = useState<number | null>(null)
  if (practice) return <Practice gestures={[...GESTURES]} done={() => setPractice(false)} />
  return (
    <>
      <header><h1>Air Control</h1><p>Move the cursor with your hand. Raise your hand and make a sign; Iris reacts at once. Lower it to stop. Your mouse always wins.</p></header>
      <Setting name="Air Control" about="Uses the camera while it is on."><Switch label="Air Control" on={s.settings.features.air} onChange={(v) => set('features.air', v)} /></Setting>
      <Setting name="Practice" about="Try every gesture. Nothing on your desktop reacts."><button className="btn" onClick={() => setPractice(true)}>Open</button></Setting>
      <section>
        <h2>Feel</h2>
        <Setting name="Cursor speed" about="Slow hands are always precise; this changes the fast part most."><Slider label="Cursor speed" value={a.sensitivity} min={0.2} max={3} step={0.1} format={times} onChange={(v) => set('air.sensitivity', v)} /></Setting>
        <Setting name="Scroll speed"><Slider label="Scroll speed" value={a.scrollSpeed} min={0.2} max={3} step={0.1} format={times} onChange={(v) => set('air.scrollSpeed', v)} /></Setting>
        <Setting name="Wait for an open palm" about="Nothing reacts until you have shown your open palm once. For when gestures start by accident."><Switch label="Wait for an open palm" on={a.palmFirst} onChange={(v) => set('air.palmFirst', v)} /></Setting>
        {a.palmFirst && <Setting name="Palm time" about="How long the open palm has to be shown."><Slider label="Palm time" value={a.engageMs} min={200} max={1500} step={50} format={(v) => `${(v / 1000).toFixed(2)} s`} onChange={(v) => set('air.engageMs', v)} /></Setting>}
      </section>
      <section>
        <h2>Gestures</h2>
        {GESTURES.map((g) => <Setting key={g} name={GESTURE_NAMES[g][0]} about={GESTURE_NAMES[g][1]}><Select label={GESTURE_NAMES[g][0]} width={150} value={a.mapping[g]} options={ALLOWED_ACTIONS[g].map((x) => [x, ACTION_NAMES[x]])} onChange={(v) => set(`air.mapping.${g}`, v)} /></Setting>)}
      </section>
      <section>
        <h2>Quick wheel</h2>
        {a.wheel.map((w, i) => edit === i
          ? <ActionForm key={w.id} start={w} onCancel={() => setEdit(null)} onSave={(c) => { set('air.wheel', a.wheel.map((x, k) => (k === i ? c : x))); setEdit(null) }} />
          : <Setting key={w.id} name={w.label} about={describe(w.action)}><button className="btn" onClick={() => setEdit(i)}>Edit</button></Setting>)}
      </section>
    </>
  )
}

/** Teaches one gesture at a time and waits until it was done. */
export function Practice({ gestures, done }: { gestures: GestureId[]; done: () => void }) {
  const s = useUi()
  const [at, setAt] = useState(0)
  const [since, setSince] = useState(Date.now())
  useEffect(() => {
    void call('air.practice', true)
    return () => void call('air.practice', false)
  }, [])
  const g = gestures[at]!
  const last = s.air.lastGesture
  const ok = last !== null && last.id === g && last.at >= since
  const present = useLive((l) => l.hand.present)
  const figure = useMemo<Figure>(() => ({ key: 'hand', live: true, points: (_t, l) => hand(l.pinch).map((p) => ({ ...p, a: (p.a ?? 1) * (l.hand.present ? 1 : 0.35) })) }), [])
  const next = () => {
    if (at + 1 >= gestures.length) return done()
    setAt(at + 1)
    setSince(Date.now())
  }
  return (
    <div style={{ height: '100%', display: 'grid', placeContent: 'center', justifyItems: 'center', textAlign: 'center' }}>
      <DotField figure={figure} width={280} height={240} pitch={18} radius={5.5} />
      <h1 style={{ marginTop: 32 }}>{ok ? 'Got it' : GESTURE_NAMES[g][0]}</h1>
      <p className="dim" style={{ marginTop: 8, minHeight: 40, maxWidth: 400 }} role="status">
        {ok ? ACTION_NAMES[s.settings.air.mapping[g]] : !s.settings.devices.cameraAllowed ? 'Allow the camera in Settings first.' : s.camera !== 'on' ? 'Waiting for the camera.' : !present && !s.air.engaged ? 'Raise your hand in front of the camera.' : s.settings.air.palmFirst && !s.air.engaged ? 'Hold your open palm still for a moment.' : GESTURE_NAMES[g][1]}
      </p>
      <div className="row" style={{ marginTop: 24 }}>
        <button className="btn tall" onClick={done}>Close</button>
        <button className={ok ? 'btn tall main' : 'btn tall'} onClick={next}>{at + 1 >= gestures.length ? 'Finish' : ok ? 'Next' : 'Skip'}</button>
      </div>
      <small style={{ marginTop: 16 }}>{at + 1} of {gestures.length}</small>
      <div style={{ marginTop: 24, width: 420 }}><Setting name="Cursor speed"><Slider label="Cursor speed" value={s.settings.air.sensitivity} min={0.2} max={3} step={0.1} format={times} onChange={(v) => set('air.sensitivity', v)} /></Setting></div>
    </div>
  )
}
