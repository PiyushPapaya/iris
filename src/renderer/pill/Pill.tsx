import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { EXIT_PHRASE } from '../../shared/app'
import { review } from '../../shared/review'
import { modeName, MODES, PLACES } from '../../shared/labels'
import { pillKind } from '../../shared/pill'
import type { GuardMode, Place, Preset } from '../../shared/settings'
import type { SessionRecord, SoundName, UiState } from '../../shared/state'
import { call, clock, set, span, useUi } from '../store'
import { Segment, Select } from '../ui/controls'
import { DotField } from '../ui/DotField'
import { Glyph } from '../ui/Glyph'
import { RoomSound } from '../ui/room'
import { cue } from '../ui/sound'
import { Guesses, SpeakButtons } from '../ui/speak'
import { figure, STRIP, type Look } from './figures'
import { Timeline } from './Timeline'

type View = 'idle' | 'session' | 'checking' | 'gaze' | 'hand' | 'lips' | 'nudge' | 'ask' | 'remind' | 'hover' | 'start' | 'exit' | 'finish' | 'report'
const SIZE: Record<View, [w: number, h: number]> = {
  idle: [120, 10], session: [260, 36], checking: [260, 36], gaze: [160, 36], hand: [160, 36], lips: [260, 36], nudge: [380, 56], ask: [560, 56], remind: [560, 56],
  hover: [420, 268], start: [640, 212], exit: [440, 188], finish: [420, 148], report: [640, 452]
}
const PANELS: View[] = ['hover', 'start', 'exit', 'finish', 'report']

/** Flush with the screen edge: the upper corners curve outwards into it, the lower ones are round. */
function outline(w: number, h: number): string {
  const f = Math.min(12, h * 0.4)
  const r = Math.min(28, h - f, w / 2)
  const l = STRIP.width / 2 - w / 2
  const e = STRIP.width / 2 + w / 2
  return `M${l - f} 0A${f} ${f} 0 0 1 ${l} ${f}V${h - r}A${r} ${r} 0 0 0 ${l + r} ${h}H${e - r}A${r} ${r} 0 0 0 ${e} ${h - r}V${f}A${f} ${f} 0 0 1 ${e + f} 0Z`
}

export function Pill() {
  const s = useUi()
  const g = s.session
  const [panel, setPanel] = useState<'start' | 'exit' | null>(null)
  const [hover, setHover] = useState(false)
  const [quiet, setQuiet] = useState(false)
  const [shift, setShift] = useState(0)

  const kind = pillKind(s)
  const view: View =
    panel === 'start' && !g ? 'start'
    : g?.phase === 'asking' ? 'finish'
    : s.report && !g ? 'report'
    : panel === 'exit' && g ? 'exit'
    : kind === 'nudge' ? (g?.question && !s.hint ? 'ask' : s.reminder && !g && !s.hint ? 'remind' : 'nudge')
    : hover && kind !== 'lips' ? 'hover'
    : kind === 'session' && s.judge.checking ? 'checking'
    : kind
  // The goal needs room next to the reason.
  const parked = s.report ? s.thoughts.filter((t) => t.at >= s.report!.startedAt) : []
  const { next, askNext } = s.settings.company
  const guessing = view === 'lips' && s.lips.phase === 'listening' && (s.lips.guesses?.length ?? 0) > 0
  const [w, base] = view === 'nudge' && g && g.step !== 'none' ? [560, 56] : guessing ? [370, 100] : SIZE[view]
  const h = base + (view === 'finish' && askNext ? 52 : view === 'start' && askNext && next ? 28 : view === 'report' && parked.length > 0 ? 44 : 0)
  const hidden = s.suspended === 'fullscreen' && !g?.block

  const mw = useMotionValue(w)
  const mh = useMotionValue(h)
  const d = useTransform([mw, mh], ([a, b]) => outline(a as number, b as number))
  useEffect(() => {
    const spring = s.reducedMotion ? { duration: 0 } : { type: 'spring' as const, visualDuration: PANELS.includes(view) ? 0.34 : 0.28, bounce: 0 }
    const a = [animate(mw, w, spring), animate(mh, h, spring)]
    return () => a.forEach((x) => x.stop())
  }, [w, h, view, s.reducedMotion, mw, mh])

  // Clicks only land on the black shape; everything around it belongs to the desktop.
  const on = useRef(false)
  useEffect(() => {
    let leave: ReturnType<typeof setTimeout> | undefined
    const inside = (x: number, y: number) => !hidden && Math.abs(x - STRIP.width / 2) <= Math.max(mw.get(), 120) / 2 && y <= Math.max(mh.get(), 14)
    const update = (now: boolean) => {
      if (now === on.current) return
      on.current = now
      void call('pill.interactive', now)
      clearTimeout(leave)
      if (now) setHover(true)
      // A slip over the edge does not close the panel.
      else leave = setTimeout(() => setHover(false), 220)
    }
    const move = (e: MouseEvent) => update(inside(e.clientX, e.clientY))
    const out = () => update(false)
    window.addEventListener('mousemove', move)
    document.addEventListener('mouseleave', out)
    if (hidden) update(false)
    return () => {
      window.removeEventListener('mousemove', move)
      document.removeEventListener('mouseleave', out)
      clearTimeout(leave)
    }
  }, [hidden, mw, mh])

  // Panels with a text field need the keyboard. The pill gives it back when they close.
  const typing = view === 'start' || view === 'exit'
  useEffect(() => {
    if (!typing) return
    void call('pill.focus', true)
    return () => void call('pill.focus', false)
  }, [typing])
  useEffect(() => window.iris.on('nav', (to: string) => to === 'start' && setPanel('start')), [])
  useEffect(() => {
    if (g) setPanel((p) => (p === 'start' ? null : p))
    else setPanel((p) => (p === 'exit' ? null : p))
  }, [g === null]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setPanel(null)
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])

  useEffect(() => window.iris.on('cue', (c: { name: SoundName; volume: number }) => cue(c.name, c.volume)), [])
  // The room is quiet while Iris listens, during a break and when it is paused.
  const room = useRef<RoomSound>(null)
  const { room: wanted, roomVolume } = s.settings.company
  const place = g?.phase === 'running' && !s.paused && s.lips.phase === 'idle' ? wanted : 'off'
  useEffect(() => {
    room.current ??= new RoomSound()
    room.current.set(place, roomVolume)
  }, [place, roomVolume])

  // Kind to OLED panels: rest dimmer, and move by a pixel now and then.
  useEffect(() => {
    setQuiet(false)
    if (view !== 'idle') return
    const t = setTimeout(() => setQuiet(true), 20_000)
    return () => clearTimeout(t)
  }, [view])
  useEffect(() => {
    const t = setInterval(() => setShift((x) => (x === 1 ? -1 : x + 1)), 180_000)
    return () => clearInterval(t)
  }, [])

  const fig = useMemo(() => {
    const left = -w / 2
    const looks: Record<View, [Look, number, number, number?]> = {
      idle: ['idle', 0, 5], session: ['shield', left + 28, 18], checking: ['checking', left + 28, 18], gaze: ['eye', 0, 18], hand: [s.air.frozen ? 'frozen' : 'hand', 0, 19],
      lips: s.lips.phase === 'dictating' ? ['dictating', 0, 18] : s.lips.phase === 'transcribing' ? ['writing', left + 28, 18] : s.lips.phase === 'listening' && !s.lips.text ? ['wave', 0, 18] : ['lips', left + 34, 18],
      nudge: [g ? 'alert' : 'plain', left + 28, 28], ask: ['shield', left + 30, 28], remind: ['shield', left + 30, 28],
      hover: g ? ['shield', left + 42, 40, 2.6] : ['eye', left + 41, 40, 2.2], start: ['shield', left + 42, 44, 2.6], exit: ['shield', left + 42, 38, 2.6], finish: ['shield', left + 42, 38, 2.6], report: ['shield', left + 42, 40, 2.6]
    }
    const [look, x, y, pitch] = looks[view]
    const cam = view === 'idle' ? { x: 0, y: 5 } : { x: w / 2 - 16, y: PANELS.includes(view) ? 16 : h / 2 }
    return figure(look, x, y, { on: s.camera === 'on' || s.camera === 'covered', ...cam }, pitch)
  }, [view, w, h, s.air.frozen, s.lips.phase, s.lips.text === '', s.camera, g === null]) // eslint-disable-line react-hooks/exhaustive-deps

  if (hidden) return null
  return (
    <div className="pill" style={{ transform: `translateX(${shift}px)` }} data-view={view}>
      <svg className="shape" width={STRIP.width} height={560} aria-hidden="true"><motion.path d={d} fill="#000" /></svg>
      <motion.div className="clip" style={{ width: mw, height: mh, x: '-50%' }}>
        <Face key={view} view={view} size={[w, h]} still={s.reducedMotion}>
          {view === 'start' ? <Start s={s} close={() => setPanel(null)} />
          : view === 'hover' ? <Hover s={s} open={setPanel} />
          : view === 'exit' ? <Exit s={s} close={() => setPanel(null)} />
          : view === 'finish' ? <Finish ask={askNext} />
          : view === 'report' && s.report ? <Report r={s.report} parked={parked.map((t) => t.text)} again={() => { void call('session.closeReport'); setPanel('start') }} />
          : view === 'remind' && s.reminder ? <Remind s={s} />
          : view === 'nudge' || view === 'ask' ? <Nudge s={s} />
          : view === 'lips' ? <Lips s={s} />
          : (view === 'session' || view === 'checking') && g ? <Session g={g} room={wanted !== 'off'} />
          : null}
        </Face>
      </motion.div>
      <DotField className="dots" figure={fig} width={STRIP.width} height={STRIP.height} pitch={1} radius={1} style={{ opacity: quiet ? 0.45 : 1, transition: 'opacity 600ms ease' }} />
    </div>
  )
}

/** Content appears once the shape has room for it. */
function Face({ size: [w, h], view, still, children }: { size: [number, number]; view: View; still: boolean; children: ReactNode }) {
  return (
    <div className="face" style={{ width: w, height: h }}>
      <motion.div style={{ height: '100%' }} initial={{ opacity: 0, y: still || !PANELS.includes(view) ? 0 : -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: still ? 0 : 0.09, ease: [0.23, 1, 0.32, 1] }}>{children}</motion.div>
    </div>
  )
}

type G = NonNullable<UiState['session']>
const stateWord = (g: G) => (g.phase === 'break' ? 'Break' : g.state === 'AWAY' ? 'Away' : g.activity.text)

function Session({ g, room }: { g: G; room: boolean }) {
  return (
    <div className="row" style={{ height: 36, padding: '0 28px 0 52px' }}>
      <span className="grow dim cut" style={{ fontSize: 12 }}>{stateWord(g)}</span>
      {room && g.phase === 'running' && <span className="lamp" title="Study room. Iris makes the sound, nobody is there." />}
      <span style={{ fontWeight: 500 }}>{clock(g.phase === 'break' ? g.breakLeft : g.remaining)}</span>
      <div className="progress"><i style={{ transform: `scaleX(${g.total ? 1 - g.remaining / g.total : 0})` }} /></div>
    </div>
  )
}

function Lips({ s }: { s: UiState }) {
  const { phase, guesses } = s.lips
  if (phase === 'dictating') return (
    <div className="row" style={{ height: 36, padding: '0 28px 0 12px', justifyContent: 'space-between' }}>
      <span role="status" style={{ position: 'absolute', opacity: 0 }}>Listening</span>
      <button className="link" onClick={() => void call('lips.dictate', false)}>Done</button>
    </div>
  )
  if (phase === 'listening') return guesses && guesses.length > 0 ? <div style={{ padding: '14px 28px 0 64px' }}><Guesses list={guesses} /></div> : <span role="status" style={{ position: 'absolute', opacity: 0 }}>Mouth a command</span>
  return <div className="cut late" role="status" style={{ height: 36, lineHeight: '36px', padding: '0 28px 0 64px', opacity: 1 }}>{s.lips.phase === 'transcribing' ? 'Writing' : s.lips.text}</div>
}

function useSeconds(since: number | null): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (since === null) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [since])
  return since === null ? 0 : Math.max(0, Math.round((now - since) / 1000))
}

function Remind({ s }: { s: UiState }) {
  const t = s.reminder!
  return (
    <div className="row" style={{ height: 56, padding: '0 32px 0 56px' }}>
      <div className="grow" role="status" style={{ minWidth: 0 }}><div className="cut">{t.goal}</div><small>{t.time}, {t.minutes} min</small></div>
      <button className="btn main" onClick={() => void call('study.answer', 'start')}>Start</button>
      <button className="btn" onClick={() => void call('study.answer', 'snooze')}>In 10 min</button>
      <button className="btn" onClick={() => void call('study.answer', 'skip')}>Skip today</button>
    </div>
  )
}

function Nudge({ s }: { s: UiState }) {
  const g = s.session
  const seconds = useSeconds(g?.reason?.since ?? null)
  if (g?.question && !s.hint) return (
    <div className="row" style={{ height: 56, padding: '0 32px 0 56px' }}>
      <span className="grow" style={{ fontSize: 14, lineHeight: '18px' }}>{g.question.text}</span>
      {g.question.options.map((o, i) => <button key={o} className={i === 0 ? 'btn main' : 'btn'} onClick={() => void call('session.answer', o)}>{o}</button>)}
    </div>
  )
  if (g && g.step !== 'none' && g.reason) return (
    <div className="row" style={{ height: 56, padding: '0 32px 0 52px' }}>
      <div className="grow" role="status">
        <div className="cut">{g.reason.text}{seconds > 0 && seconds < 600 ? `, ${seconds} seconds` : ''}</div>
        <div className="row" style={{ gap: 12 }}><small className="cut">You wanted: {g.goal}</small><button className="link" style={{ flex: 'none' }} onClick={() => void call('session.wrong')}>That was wrong</button></div>
      </div>
      <button className="btn main cut" style={{ maxWidth: 170 }} onClick={() => void call('session.backToWork')}>Back to {g.back ?? 'work'}</button>
    </div>
  )
  return <div className="cut" role="status" style={{ height: 56, lineHeight: '56px', padding: g ? '0 32px 0 52px' : '0 32px', textAlign: g ? 'left' : 'center' }}>{g?.notice ?? s.hint}</div>
}

function Hover({ s, open }: { s: UiState; open: (p: 'start' | 'exit') => void }) {
  const g = s.session
  const toggles = [['guard', 'Guard'], ['air', 'Air'], ['gaze', 'Gaze'], ['lips', 'Lips']] as const
  const end = () => (g?.effectiveMode === 'hardcore' ? open('exit') : void call('session.end', { phrase: '' }))
  const preset = s.settings.guard.presets[0]
  return (
    <div style={{ padding: '20px 24px 18px', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div className="row" style={{ height: 40, paddingLeft: 44, paddingRight: 12 }}>
        <div className="grow">
          <div className="cut" style={{ fontSize: 17, lineHeight: '22px', fontWeight: 500 }}>{g ? g.goal : s.paused ? 'Control is paused' : 'No session'}</div>
          <small className="cut" style={{ display: 'block' }}>{g ? `${modeName(g.effectiveMode === 'hardcore' ? 'hardcore' : g.mode)}${g.strikes ? `, ${g.strikes} ${g.strikes === 1 ? 'strike' : 'strikes'}` : ''}. ${g.activity.text}` : `${span(s.today.focused)} focused today`}</small>
        </div>
        {g && <span className="big" style={{ fontSize: 34 }}>{clock(g.phase === 'break' ? g.breakLeft : g.remaining).split(':').map((part, i) => <Fragment key={i}>{i > 0 && <i className="colon" />}{part}</Fragment>)}</span>}
      </div>
      <div className="row" style={{ marginTop: 16 }}>
        {g ? <>
          {g.phase === 'break' ? <button className="btn main" onClick={() => void call('session.endBreak')}>End break</button>
          : <button className="btn" disabled={g.breaksLeft === 0} onClick={() => void call('session.break')}>Take a break</button>}
          {g.effectiveMode !== 'hardcore' && <button className="btn" onClick={() => void call('session.setMode', 'hardcore')}>Go hardcore</button>}
          <button className="btn" onClick={end}>End</button>
        </> : <>
          <button className="btn main" disabled={!s.settings.features.guard} onClick={() => open('start')}>Start session</button>
          {preset && s.settings.features.guard && <button className="btn cut" title={`${preset.goal}, ${preset.minutes} min`} onClick={() => void call('session.start', preset)}>{preset.goal}, {preset.minutes} min</button>}
        </>}
      </div>
      <div className="row" style={{ marginTop: 12 }}><SpeakButtons s={s} /></div>
      <div className="row" style={{ marginTop: 'auto', justifyContent: 'space-between' }}>
        {toggles.map(([id, name]) => (
          <button key={id} className="link" role="switch" aria-checked={s.settings.features[id]} aria-label={name} disabled={id === 'guard' && g !== null} style={{ display: 'grid', justifyItems: 'center', gap: 4, width: 56 }} onClick={() => set(`features.${id}`, !s.settings.features[id])}>
            <Glyph id={id} pitch={2} width={40} height={26} off={!s.settings.features[id]} />
            <span style={{ color: s.settings.features[id] ? '#fff' : undefined }}>{name}</span>
          </button>
        ))}
        <div style={{ display: 'grid', gap: 4, justifyItems: 'end', width: 112 }}>
          <button className="link" onClick={() => void call('view.open')}>Live view</button>
          <button className="link" onClick={() => void call('app.openControl')}>Settings</button>
          <button className="link" onClick={() => void call('camera.release', !s.cameraReleased)}>{s.cameraReleased ? 'Use camera again' : 'Release camera'}</button>
        </div>
      </div>
    </div>
  )
}

function Start({ s, close }: { s: UiState; close: () => void }) {
  const last = s.settings.guard.presets[0]
  const [goal, setGoal] = useState('')
  const [minutes, setMinutes] = useState(last?.minutes ?? 50)
  const [places, setPlaces] = useState<Place[]>(last?.places ?? ['laptop'])
  const [mode, setMode] = useState<GuardMode>(s.settings.guard.mode)
  const [other, setOther] = useState([25, 50, 90].includes(minutes) ? '' : String(minutes))
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const t = setTimeout(() => field.current?.focus(), 60)
    return () => clearTimeout(t)
  }, [])
  const start = (p: Preset) => {
    void call('session.start', p)
    close()
  }
  const toggle = (p: Place) => setPlaces((x) => (x.includes(p) ? (x.length > 1 ? x.filter((y) => y !== p) : x) : [...x, p]))
  const ready = goal.trim().length > 0 && minutes >= 1
  return (
    <form style={{ padding: '22px 24px 0 24px' }} onSubmit={(e) => { e.preventDefault(); if (ready) start({ goal: goal.trim(), minutes, mode, places }) }}>
      <div style={{ paddingLeft: 44, paddingRight: 16 }}>
        <input ref={field} className="goal-input" aria-label="What will you finish?" placeholder="What will you finish?" maxLength={200} value={goal} onChange={(e) => setGoal(e.target.value)} />
      </div>
      {s.settings.company.askNext && s.settings.company.next && <div className="dim cut" style={{ paddingLeft: 44, height: 28, lineHeight: '28px' }} title={s.settings.company.next.goal}>Last time you wanted to go on with: {s.settings.company.next.text}</div>}
      <div className="row" style={{ marginTop: 20, justifyContent: 'space-between' }}>
        <div className="row" style={{ gap: 4 }}>
          <Segment label="Duration" value={minutes} options={[[25, '25'], [50, '50'], [90, '90']]} onChange={(m) => { setMinutes(m); setOther('') }} />
          <input className="field" type="number" aria-label="Other duration in minutes" placeholder="Other" min={1} max={480} value={other} style={{ width: 70 }} onChange={(e) => { setOther(e.target.value); setMinutes(Math.min(480, Math.max(0, Math.round(Number(e.target.value))))) }} />
          <span className="dim">min</span>
        </div>
        <div className="seg" role="group" aria-label="Place">
          {PLACES.map(([id, name]) => <button key={id} type="button" aria-pressed={places.includes(id)} onClick={() => toggle(id)}>{name}</button>)}
        </div>
        <Select label="Strictness" value={mode} options={MODES.map(([id, name]) => [id, name])} onChange={setMode} />
      </div>
      <div className="row" style={{ marginTop: 24, height: 32 }}>
        <div className="grow row" style={{ gap: 16, overflow: 'hidden' }}>
          {s.settings.company.modes.slice(0, 3).map((m) => <button key={m.id} type="button" className="link" style={{ color: '#fff' }} title={`${m.goal}, ${m.minutes} min`} onClick={() => { void call('study.mode', m.id); close() }}>{m.name}</button>)}
          {s.settings.guard.presets.slice(0, Math.max(1, 3 - s.settings.company.modes.length)).map((p) => <button key={p.goal} type="button" className="link cut" style={{ maxWidth: 160 }} title={`Start again: ${p.goal}`} onClick={() => start(p)}>{p.goal}</button>)}
        </div>
        <button type="button" className="btn" style={{ background: 'none' }} onClick={close}>Cancel</button>
        <button className="btn main" disabled={!ready}>Start</button>
      </div>
    </form>
  )
}

function Exit({ s, close }: { s: UiState; close: () => void }) {
  const [held, setHeld] = useState(false)
  const [down, setDown] = useState(false)
  const [phrase, setPhrase] = useState('')
  const [no, setNo] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const release = () => {
    clearTimeout(timer.current)
    setDown(false)
    void call('session.holdExit', false)
  }
  const press = () => {
    setDown(true)
    void call('session.holdExit', true)
    timer.current = setTimeout(() => { release(); setHeld(true) }, 10_100)
  }
  return (
    <div style={{ padding: '18px 24px' }}>
      <div style={{ paddingLeft: 44 }}>
        <h2>End this session early</h2>
        <small>{s.session?.goal}</small>
      </div>
      {held ? (
        <form className="row" style={{ marginTop: 28 }} onSubmit={async (e) => { e.preventDefault(); if (await call('session.end', { phrase })) close(); else setNo(true) }}>
          <input className="field grow" autoFocus aria-label={`Type: ${EXIT_PHRASE}`} placeholder={EXIT_PHRASE} value={phrase} onChange={(e) => { setPhrase(e.target.value); setNo(false) }} style={{ height: 40, borderRadius: 20, borderColor: no ? '#fff' : undefined }} />
          <button className="btn tall main" disabled={phrase.trim() !== EXIT_PHRASE}>End session</button>
        </form>
      ) : (
        <div className="row" style={{ marginTop: 28 }}>
          <button className="btn tall grow" style={{ position: 'relative', overflow: 'hidden' }} onPointerDown={press} onPointerUp={release} onPointerLeave={() => down && release()}>
            <span style={{ position: 'absolute', inset: 0, background: 'rgba(255,255,255,.24)', transformOrigin: 'left', transform: `scaleX(${down ? 1 : 0})`, transition: down ? 'transform 10s linear' : 'transform 200ms var(--out)' }} />
            <span style={{ position: 'relative' }}>Hold for 10 seconds</span>
          </button>
          <button className="btn tall main" onClick={close}>Keep going</button>
        </div>
      )}
      <small style={{ display: 'block', marginTop: 12 }}>{held ? `Type "${EXIT_PHRASE}"` : 'Then type one sentence.'}</small>
    </div>
  )
}

/** Clicking the field takes the keyboard, nothing else does: the session may end while the user writes elsewhere. */
function Finish({ ask }: { ask: boolean }) {
  const [next, setNext] = useState('')
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => () => void call('pill.focus', false), [])
  const done = async (a: 'yes' | 'partly' | 'no') => {
    if (ask) await call('study.next', next.trim())
    void call('session.finish', a)
  }
  return (
    <div style={{ padding: '18px 24px' }}>
      <div style={{ paddingLeft: 44, height: 40, display: 'flex', alignItems: 'center' }}><h2>Did you finish it?</h2></div>
      {ask && <input ref={field} className="field" style={{ width: '100%', marginTop: 16 }} aria-label="Where will you go on next time?" placeholder="Where will you go on next time? (optional)" maxLength={200} value={next} onChange={(e) => setNext(e.target.value)} onPointerDown={() => void call('pill.focus', true).then(() => field.current?.focus())} />}
      <div className="row" style={{ marginTop: 20 }}>
        {(['yes', 'partly', 'no'] as const).map((a) => <button key={a} className="btn tall grow" onClick={() => void done(a)}>{a === 'yes' ? 'Yes' : a === 'partly' ? 'Partly' : 'No'}</button>)}
      </div>
    </div>
  )
}

function Report({ r, parked, again }: { r: SessionRecord; parked: string[]; again: () => void }) {
  const strikes = r.strikes.filter((x) => !x.wrong).length
  const say = review(r)
  const numbers: [string, string][] = [[span(r.focused), 'Focused'], [span(r.longest), 'Longest streak'], [String(strikes), strikes === 1 ? 'Strike' : 'Strikes']]
  return (
    <div style={{ padding: '20px 24px 24px', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div style={{ paddingLeft: 44, paddingRight: 20, height: 44 }}>
        <h2 className="cut">{r.goal}</h2>
        <small>{r.finished === 'yes' ? 'Finished' : r.finished === 'partly' ? 'Partly finished' : 'Not finished'}{r.early ? ', ended early' : ''}</small>
      </div>
      <Timeline minutes={r.minutes} width={592} />
      <div className="row" style={{ gap: 40, marginTop: 'auto' }}>
        {numbers.map(([n, label]) => <div key={label}><div className="big" style={{ fontSize: 34, lineHeight: '40px', whiteSpace: 'nowrap' }}>{n}</div><small>{label}</small></div>)}
      </div>
      <dl className="review">
        {[['Went well', say.well], ['Pulled you away', say.pulled], ['Next time', say.tip]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        {parked.length > 0 && <div><dt>Parked</dt><dd className="two" title={parked.join('\n')}>{parked.join('; ')}</dd></div>}
      </dl>
      <div className="row" style={{ marginTop: 'auto', justifyContent: 'flex-end' }}>
        <button className="btn" onClick={() => void call('session.closeReport')}>Close</button>
        <button className="btn main" onClick={again}>Next session</button>
      </div>
    </div>
  )
}
