import { useEffect, useMemo, useState } from 'react'
import { ACTION_NAMES, FACE_NAMES, GESTURE_NAMES, SIGN_NAMES } from '../../shared/labels'
import { ALLOWED_ACTIONS, GESTURES, type GestureId } from '../../shared/settings'
import { call, set, useLive, useUi } from '../store'
import { Select, Setting, Slider, Switch } from '../ui/controls'
import { DotField, type Figure } from '../ui/DotField'
import { hand } from '../ui/shapes'
import { beep } from '../ui/sound'
import { ActionForm, describe, SignActions } from './Actions'
import type { PageProps } from './Control'

const times = (v: number) => `${v.toFixed(1)}x`

export function Air({ go: _ }: PageProps) {
  const s = useUi()
  const a = s.settings.air
  const [practice, setPractice] = useState(false)
  const [edit, setEdit] = useState<number | null>(null)
  if (s.teach) return <Teach />
  if (practice) return <Practice gestures={[...GESTURES]} done={() => setPractice(false)} />
  return (
    <>
      <header><h1>Air Control</h1><p>Move the cursor with your hand. Raise your hand and make a sign; Iris reacts at once. Lower it to stop. Your mouse always wins.</p></header>
      <Setting name="Air Control" about="Uses the camera while it is on."><Switch label="Air Control" on={s.settings.features.air} onChange={(v) => set('features.air', v)} /></Setting>
      <Setting name="Practice" about="Try every gesture. Nothing on your desktop reacts."><button className="btn" onClick={() => setPractice(true)}>Open</button></Setting>
      <Setting name="Teach my hand" about={s.handTaught ? 'Iris knows your signs. Teach them again when the camera or the light has changed.' : 'Show each sign twice, about two minutes. Helps with every sign, most with pinches.'}>
        {s.handTaught && <button className="link" onClick={() => void call('air.teach', 'forget')}>Forget</button>}
        <button className="btn" onClick={() => void call('air.teach', 'signs')}>{s.handTaught ? 'Again' : 'Start'}</button>
      </Setting>
      <Setting name="Teach my movements" about="About five minutes, after your signs. Swipes and moving pinches, then every gesture is measured. Swipes stay off until they pass."><button className="btn" onClick={() => void call('air.teach', 'motion')}>Start</button></Setting>
      <section>
        <h2>Feel</h2>
        <Setting name="Cursor speed" about="Slow hands are always precise; this changes the fast part most."><Slider label="Cursor speed" value={a.sensitivity} min={0.2} max={3} step={0.1} format={times} onChange={(v) => set('air.sensitivity', v)} /></Setting>
        <Setting name="Scroll speed"><Slider label="Scroll speed" value={a.scrollSpeed} min={0.2} max={3} step={0.1} format={times} onChange={(v) => set('air.scrollSpeed', v)} /></Setting>
        <Setting name="Wait for an open palm" about="Nothing reacts until you have shown your open palm once. For when gestures start by accident."><Switch label="Wait for an open palm" on={a.palmFirst} onChange={(v) => set('air.palmFirst', v)} /></Setting>
        <Setting name="Short exposure" about="Less blur when your hand is quick, but a darker picture. Does nothing on cameras that do not offer it."><Switch label="Short exposure" on={s.settings.devices.shortExposure} onChange={(v) => set('devices.shortExposure', v)} /></Setting>
        {a.palmFirst && <Setting name="Palm time" about="How long the open palm has to be shown."><Slider label="Palm time" value={a.engageMs} min={200} max={1500} step={50} format={(v) => `${(v / 1000).toFixed(2)} s`} onChange={(v) => set('air.engageMs', v)} /></Setting>}
      </section>
      <section>
        <h2>Gestures</h2>
        {GESTURES.map((g) => <Setting key={g} name={GESTURE_NAMES[g][0]} about={a.unsure.includes(g) ? 'Off, because it is not reliable enough yet. Teach my movements measures it with your hand.' : GESTURE_NAMES[g][1]}>{a.unsure.includes(g) && <button className="link" onClick={() => set('air.unsure', a.unsure.filter((x) => x !== g))}>Use anyway</button>}<Select label={GESTURE_NAMES[g][0]} width={150} value={a.mapping[g]} options={ALLOWED_ACTIONS[g].map((x) => [x, ACTION_NAMES[x]])} onChange={(v) => set(`air.mapping.${g}`, v)} /></Setting>)}
      </section>
      <section>
        <h2>Signs</h2>
        <p className="dim">Each can do anything you choose. They are off until then.</p>
        <SignActions names={SIGN_NAMES} chosen={a.signs} path="air.signs" />
      </section>
      <section>
        <h2>Face signs</h2>
        <p className="dim">For when your hands are busy. Off until you choose an action. Talking, laughing and looking around do not count. {s.faceTaught ? 'Iris knows your face.' : 'Show Iris your face on the Training page first, then they fit you.'}</p>
        <SignActions names={FACE_NAMES} chosen={s.settings.face.signs} path="face.signs" />
      </section>
      <Own />
      <section>
        <h2>Quick wheel</h2>
        {a.wheel.map((w, i) => edit === i
          ? <ActionForm key={w.id} start={w} onCancel={() => setEdit(null)} onSave={(c) => { set('air.wheel', a.wheel.map((x, k) => (k === i ? c : x))); setEdit(null) }} />
          : <Setting key={w.id} name={w.label} about={describe(w.action)}><button className="btn" onClick={() => setEdit(i)}>Edit</button></Setting>)}
      </section>
    </>
  )
}

const pct = (v: number) => `${Math.round(v * 100)} %`

const RESULT = {
  signs: ['Iris learned your hand', 'How often each sign was read right in your second round, before and now.', 'Nothing changed', 'Your examples did not read your hand better than before, so they were not kept.'],
  motion: ['Iris learned your movements', 'How often each gesture was read right, before and now. What stays below 95 % or fired for nothing is off.', 'Measured, but nothing learned', 'Your examples did not help, so they were not kept. What stays below 95 % or fired for nothing is off.'],
  habits: ['Iris knows how you look at your phone', 'How often the second round was read right as phone or no phone. Guard uses it from now on.', 'Phone and work look too much alike', 'Nothing was kept. Guard asks instead when you look down for long. Move the tablet further to the side, or hold the phone as you really do, and try again.'],
  face: ['Iris knows your face', 'How many signs of your second round were read. Choose what they do on the Air page.', 'Not clear enough', 'Nothing was kept. Make the signs larger, sit so that the light comes from the front, and try again.'],
  own: ['Iris knows your gesture', 'It was read right often enough and never fired for nothing.', 'Not clear enough', 'It was missed too often, or it fired when you did something else. Try one that looks less like other movements.']
} as const

/** The user shows signs or movements. One part teaches, the other one measures. */
export function Teach() {
  const s = useUi()
  const t = s.teach!
  const recording = t.phase === 'recording'
  const working = t.phase === 'working'
  const close = () => void call('air.teach', 'close')
  useEffect(() => window.iris.on('cue', () => beep('cue')), [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat) return
      if (e.key === 'Escape') void call('air.teach', 'close')
      if (e.key === ' ') {
        e.preventDefault()
        void call('air.teach', 'record')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  if (t.result) {
    const [yes, why, no, whyNot] = RESULT[t.lesson]
    return (
      <>
        <header><h1>{t.kept ? yes : no}</h1><p>{t.kept ? why : whyNot}</p></header>
        {t.result.map((r) => <Setting key={r.id} name={r.name} about={r.wrong > 0 ? `${t.lesson === 'own' ? 'Mixed up with something else' : 'Fired for nothing'} ${r.wrong === 1 ? 'once' : `${r.wrong} times`}.` : undefined}>{r.before !== null && <span className="dim">{pct(r.before)}</span>}<span>{pct(r.after)}</span></Setting>)}
        <div className="row" style={{ marginTop: 24 }}><button className="btn tall main" onClick={close}>Done</button></div>
      </>
    )
  }
  return (
    <div style={{ height: '100%', display: 'grid', placeContent: 'center', justifyItems: 'center', textAlign: 'center' }}>
      <h1>{working ? 'Measuring' : t.title}</h1>
      <p className="dim" style={{ marginTop: 8, minHeight: 60, maxWidth: 440 }} role="status">
        {working ? 'Iris runs everything you showed through the hand engine, without and with what it learned. A few seconds.' : s.camera !== 'on' ? 'Waiting for the camera.' : recording ? (t.cues === 0 ? t.lesson === 'signs' ? 'Hold the sign. Turn and move your hand slowly.' : t.how : t.cue === 0 ? 'Get ready.' : `Now, ${t.cue} of ${t.cues}`) : t.problem ?? `${t.how} Then press Space${t.lesson === 'habits' ? ' and do it until the bar is full' : t.lesson === 'face' ? '' : ' with your other hand'}.`}
      </p>
      <progress aria-label="Recorded" value={t.progress} style={{ width: 280, marginTop: 24 }} />
      <div className="row" style={{ marginTop: 24 }}>
        <button className="btn tall" onClick={close}>Close</button>
        <button className="btn tall main" disabled={recording || working || s.camera !== 'on'} onClick={(e) => { e.currentTarget.blur(); void call('air.teach', 'record') }}>Record</button>
      </div>
      <small style={{ marginTop: 16 }}>{Math.min(t.step + 1, t.total)} of {t.total}</small>
    </div>
  )
}

/** Gestures the user invented, each connected to an action that exists. */
function Own() {
  const { own } = useUi().settings.air
  const [adding, setAdding] = useState(false)
  return (
    <section>
      <h2>Your own gestures</h2>
      <p className="dim">Show Iris a movement or a sign five times, then do other things, then show it again. It is only kept when Iris does not mix it up.</p>
      {own.map((o) => <Setting key={o.id} name={o.label} about={describe(o.action)}>
        <button className="link" onClick={() => void call('air.removeOwn', o.id)}>Remove</button>
        <button className="btn" onClick={() => void call('air.own', o)}>Teach again</button>
      </Setting>)}
      {adding
        ? <ActionForm start={{ id: `own-${Date.now()}`, label: '', action: { type: 'hotkey', keys: '' } }} save="Teach" onCancel={() => setAdding(false)} onSave={(c) => { setAdding(false); void call('air.own', c) }} />
        : own.length < 6 && <button className="btn" style={{ marginTop: 12 }} onClick={() => setAdding(true)}>New gesture</button>}
    </section>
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
