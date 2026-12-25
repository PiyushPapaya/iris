import { useEffect, useMemo, useState } from 'react'
import { MODES } from '../../shared/labels'
import type { ActivityClass, Rule, Settings } from '../../shared/settings'
import type { SessionRecord } from '../../shared/state'
import { week } from '../../shared/stats'
import { call, set, span, useUi } from '../store'
import { Segment, Select, Setting, Slider, Switch } from '../ui/controls'
import { DotField, type Figure } from '../ui/DotField'
import { Company, StudyModes, StudyTimes } from './Company'
import type { PageProps } from './Control'
import { Models } from './Models'

type Thresholds = Settings['guard']['thresholds']
const LIMITS: [keyof Thresholds, string, string, number, number, number][] = [
  ['phone', 'Phone in hand', 'How long you can hold it before Guard reacts.', 1, 60, 1],
  ['headDown', 'Head down', 'Bent far below the displays without typing. Not used in sessions with paper.', 5, 120, 5],
  ['offZone', 'Looking elsewhere', 'Eyes away from every place of the session.', 5, 120, 5],
  ['away', 'Away from the desk', 'The timer pauses after this long without a face. No strike.', 10, 300, 10],
  ['awayQuestion', 'Ask after a longer absence', 'Then Guard asks if you still want the session.', 60, 1800, 60],
  ['fakeStudy', 'Nothing happens', 'No input, no change on screen and eyes away.', 30, 600, 10],
  ['hops', 'App changes per minute', 'More than this counts as restless.', 3, 40, 1],
  ['peekTotal', 'Short peeks added up', 'Total distraction in ten minutes that makes a strike.', 10, 300, 10],
  ['cameraRestore', 'Covered camera', 'Time to uncover it before the timer pauses.', 5, 120, 5],
  ['privateWindow', 'Private windows', 'Screen checks cannot see these, so time is limited.', 10, 600, 10],
  ['excludedApp', 'Excluded apps', 'Same for apps that are never captured.', 30, 1800, 30],
  ['dimAfter', 'Dim after', 'Escalate: time from the nudge to dimming.', 0, 60, 1],
  ['blockAfter', 'Cover after', 'Escalate: time from the nudge to the cover.', 0, 120, 1],
  ['cameraNudge', 'Hardcore camera nudge', 'One reminder before a phone or a look away is covered.', 0, 60, 1]
]
const secs = (v: number) => (v >= 120 ? `${Math.round(v / 6) / 10} min` : `${v} s`)

export function Guard(_: PageProps) {
  const s = useUi()
  const g = s.settings.guard
  const locked = s.session !== null
  const judge = !g.screenChecks ? 'Off. Guard uses app names, titles and your eyes only.'
    : s.judge.status === 'noModel' ? 'No model yet. Checks stay off until one is downloaded.'
    : s.judge.status === 'failed' ? `The model could not start. ${s.judge.detail}`
    : 'On during sessions. Pictures stay in memory and are dropped after each check.'
  return (
    <>
      <header><h1>Guard</h1><p>Tell it what you want to finish. It reminds you when you drift, and covers what keeps you from it.</p></header>
      {!locked && <div><button className="btn tall main" disabled={!s.settings.features.guard} onClick={() => void call('session.open')}>Start session</button></div>}
      <Company />
      <StudyModes />
      <StudyTimes />
      {locked && <p className="dim">The settings below are locked while a session runs.</p>}
      <fieldset disabled={locked} style={{ border: 0, padding: 0, minWidth: 0, opacity: locked ? 0.5 : 1 }}>
        <section>
          <h2>Strictness</h2>
          <Setting name="Usual mode" about={MODES.find(([id]) => id === g.mode)![2]}><Select label="Usual mode" value={g.mode} options={MODES.map(([id, n]) => [id, n])} onChange={(v) => set('guard.mode', v)} /></Setting>
          {g.mode === 'custom' && <>
            <Setting name="Reminder first" about="Shows the reason in the pill."><Switch label="Reminder first" on={g.custom.nudge} onChange={(v) => set('guard.custom.nudge', v)} /></Setting>
            <Setting name="Dim the screen" about="After the reminder."><Optional value={g.custom.dimAfter} fallback={10} path="guard.custom.dimAfter" label="Dim after" /></Setting>
            <Setting name="Cover it" about="After the reminder."><Optional value={g.custom.blockAfter} fallback={20} path="guard.custom.blockAfter" label="Cover after" /></Setting>
            <Setting name="Strikes until Hardcore" about="0 never switches."><Slider label="Strike limit" value={g.custom.strikeLimit} min={0} max={10} step={1} format={String} onChange={(v) => set('guard.custom.strikeLimit', v)} /></Setting>
          </>}
        </section>
        <section>
          <h2>Browser tabs</h2>
          <Setting name="Read open tabs of Zen and Firefox" about="Only during sessions, from the file in which the browser keeps its own open tabs. No extension needed. Addresses stay in memory; private windows are not in it."><Switch label="Read open tabs" on={g.readTabs} onChange={(v) => set('guard.readTabs', v)} /></Setting>
        </section>
        <section>
          <h2>Screen checks</h2>
          <Setting name="Compare the screen with my goal" about={judge}><Switch label="Screen checks" on={g.screenChecks} onChange={(v) => set('guard.screenChecks', v)} /></Setting>
          {g.screenChecks && <Models kind="judge" value={g.modelId} onChange={(id) => set('guard.modelId', id)} />}
          {g.screenChecks && <Exclusions list={g.exclusions} />}
        </section>
        <Rules rules={g.rules} />
        <section>
          <details>
            <summary>Time limits</summary>
            {LIMITS.map(([key, name, about, min, max, step]) => (
              <Setting key={key} name={name} about={about}><Slider label={name} value={g.thresholds[key]} min={min} max={max} step={step} format={key === 'hops' ? String : secs} onChange={(v) => set(`guard.thresholds.${key}`, v)} /></Setting>
            ))}
          </details>
        </section>
      </fieldset>
      <Statistics />
    </>
  )
}

function Optional({ value, fallback, path, label }: { value: number | null; fallback: number; path: string; label: string }) {
  return <>{value !== null && <Slider label={label} value={value} min={0} max={120} step={1} format={secs} onChange={(v) => set(path, v)} />}<Switch label={label} on={value !== null} onChange={(on) => set(path, on ? fallback : null)} /></>
}

function Exclusions({ list }: { list: string[] }) {
  const [text, setText] = useState('')
  return (
    <details>
      <summary>Never captured ({list.length})</summary>
      <p className="dim" style={{ padding: '12px 0' }}>While one of these is open and not minimized, no picture is taken. Private windows and banking pages are always left out.</p>
      {list.map((x) => <div className="set" style={{ minHeight: 44, padding: 0 }} key={x}><div>{x}</div><button className="link" onClick={() => set('guard.exclusions', list.filter((y) => y !== x))}>Remove</button></div>)}
      <form className="row" style={{ padding: '12px 0' }} onSubmit={(e) => { e.preventDefault(); const v = text.trim().toLowerCase(); if (v && !list.includes(v)) set('guard.exclusions', [...list, v]); setText('') }}>
        <input className="field grow" aria-label="App to exclude" placeholder="app.exe or words from a title" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn" disabled={!text.trim()}>Add</button>
      </form>
    </details>
  )
}

const CLASS: [ActivityClass, string][] = [['work', 'Work'], ['neutral', 'Neutral'], ['distracting', 'Distracting']]
const FIELD: Record<Rule['field'], string> = { process: 'App', title: 'Title contains', site: 'Site name', domain: 'Address', path: 'Folder' }

function Rules({ rules }: { rules: Rule[] }) {
  const [cls, setCls] = useState<ActivityClass>('distracting')
  const [field, setField] = useState<Rule['field']>('process')
  const [pattern, setPattern] = useState('')
  const learned = rules.filter((r) => r.source === 'correction')
  const list = rules.filter((r) => r.source !== 'correction' && r.cls === cls)
  const row = (r: Rule) => (
    <div className="set" style={{ minHeight: 44, padding: 0 }} key={r.id}>
      <div className="cut">{r.pattern}<span className="dim" style={{ marginLeft: 12 }}>{FIELD[r.field]}{r.subject ? `, for ${r.subject}` : ''}</span></div>
      <button className="link" onClick={() => void call('rules.remove', r.id)}>Remove</button>
    </div>
  )
  return (
    <section>
      <h2>Apps and pages</h2>
      <div className="row" style={{ justifyContent: 'space-between', minHeight: 60 }}><small style={{ maxWidth: 320 }}>Neutral means it depends on your goal. Code editors, for example.</small><Segment label="Class" value={cls} options={CLASS} onChange={setCls} /></div>
      <form className="row" style={{ paddingBottom: 12, borderBottom: '1px solid var(--hair)' }} onSubmit={(e) => { e.preventDefault(); if (pattern.trim()) void call('rules.add', { field, pattern: pattern.trim(), cls }); setPattern('') }}>
        <Select label="Match" value={field} options={Object.entries(FIELD) as [Rule['field'], string][]} onChange={setField} />
        <input className="field grow" aria-label="Pattern" placeholder={{ process: 'game.exe', title: 'Words in the title', site: 'Instagram', domain: 'example.com', path: '\\Games\\' }[field]} value={pattern} onChange={(e) => setPattern(e.target.value)} />
        <button className="btn" disabled={!pattern.trim()}>Add</button>
      </form>
      <details><summary>{list.length} {list.length === 1 ? 'rule' : 'rules'}</summary>{list.map(row)}</details>
      <details><summary>Learned from your corrections ({learned.length})</summary>{learned.length ? learned.map(row) : <p className="dim" style={{ padding: '12px 0' }}>When you tell Guard it was wrong, the correction shows up here.</p>}</details>
    </section>
  )
}

function Statistics() {
  const done = useUi().report
  const [all, setAll] = useState<SessionRecord[]>([])
  useEffect(() => void call('stats.get').then((r) => setAll(r as SessionRecord[])), [done])
  const w = useMemo(() => week(all, Date.now()), [all])
  if (all.length === 0) return <section><h2>Statistics</h2><p className="dim">Your first session will show up here.</p></section>
  const numbers: [string, string][] = [[span(w.focused), 'Focused'], [span(w.drift), 'Drifting'], [String(w.strikes), 'Strikes'], [span(w.longest), 'Longest streak']]
  return (
    <section>
      <h2>Last 7 days</h2>
      <div className="row" style={{ gap: 32, margin: '16px 0 24px', flexWrap: 'wrap' }}>
        {numbers.map(([n, l]) => <div key={l}><div className="big" style={{ fontSize: 34, lineHeight: '40px', whiteSpace: 'nowrap' }}>{n}</div><small>{l}</small></div>)}
      </div>
      <Columns label="Focused time per day" values={w.days.map((d) => d.focused)} names={w.days.map((d) => d.day)} unit={(v) => span(v)} />
      <h2 style={{ marginTop: 32 }}>When you drift</h2>
      <Columns label="Drifting per hour of the day" values={w.hours} names={w.hours.map((_, i) => (i % 6 === 0 ? `${i}:00` : ''))} unit={(v) => span(v)} />
      {w.distractions.length > 0 && <><h2 style={{ marginTop: 32 }}>Top distractions</h2>{w.distractions.map(([n, v]) => <div className="set" key={n} style={{ minHeight: 44, padding: 0 }}><div>{n}</div><span className="dim">{span(v)}</span></div>)}</>}
      <h2 style={{ marginTop: 32 }}>Sessions</h2>
      {[...all].reverse().slice(0, 12).map((r) => (
        <div className="set" key={r.id}>
          <div className="cut">{r.goal}<small>{new Date(r.startedAt).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{r.early ? ', ended early' : ''}</small></div>
          <span className="dim">{span(r.focused)} focused, {span(r.drift)} drifting</span>
        </div>
      ))}
    </section>
  )
}

const ROWS = 8
/** Columns of dots. Hover shows the value. */
function Columns({ values, names, unit, label }: { values: number[]; names: string[]; unit: (v: number) => string; label: string }) {
  const [at, setAt] = useState<number | null>(null)
  const width = 680
  const step = width / values.length
  const max = Math.max(...values, 1)
  const figure = useMemo<Figure>(() => ({
    key: `columns:${values.length}`,
    points: () => values.flatMap((v, i) => Array.from({ length: ROWS }, (_, k) => ({ x: (i + 0.5) * step - width / 2, y: 44 - k * 12, r: 3.6, a: v > 0 && k < Math.max(1, Math.round((v / max) * ROWS)) ? (at === null || at === i ? 1 : 0.5) : 0.12 })))
  }), [values, at, max, step])
  return (
    <div style={{ marginTop: 12 }} onMouseMove={(e) => setAt(Math.min(values.length - 1, Math.max(0, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / step))))} onMouseLeave={() => setAt(null)}>
      <DotField figure={figure} width={width} height={104} pitch={1} radius={1} label={label} />
      <div style={{ display: 'flex' }}>{names.map((n, i) => <small key={i} style={{ width: step, textAlign: 'center', whiteSpace: 'nowrap', overflow: 'visible', color: at === i ? '#fff' : undefined }}>{at === i ? unit(values[i]!) : at !== null && values.length > 12 ? '' : n}</small>)}</div>
    </div>
  )
}
