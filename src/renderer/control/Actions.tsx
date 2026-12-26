import { useState } from 'react'
import { IRIS_FUNCTIONS, type Action, type LipCommand } from '../../shared/settings'
import { set } from '../store'
import { Select, Setting } from '../ui/controls'

const TYPES: [Action['type'], string][] = [['hotkey', 'Shortcut'], ['app', 'App'], ['url', 'Web page'], ['iris', 'Iris']]
const FN: Record<(typeof IRIS_FUNCTIONS)[number], string> = { startSession: 'Start session', takeBreak: 'Take a break', pause: 'Pause control', minimize: 'Minimize window', scrollDown: 'Scroll down', scrollUp: 'Scroll up', openControl: 'Open Control Center' }
const HINT = { hotkey: 'ctrl+shift+t', app: 'notepad or spotify:', url: 'https://…' }

export const describe = (a: Action) => (a.type === 'hotkey' ? a.keys : a.type === 'app' ? `Opens ${a.target}` : a.type === 'url' ? a.url : FN[a.fn])

/** Things the body can say, each connected to an action or to nothing. */
export function SignActions<K extends string>({ names, chosen, path }: { names: Record<K, [name: string, how: string]>; chosen: Record<K, Action | null>; path: string }) {
  const [edit, setEdit] = useState<K | null>(null)
  return (Object.keys(names) as K[]).map((id) => {
    const a = chosen[id]
    if (edit === id) return <ActionForm key={id} named={false} start={{ id, label: names[id][0], action: a ?? { type: 'hotkey', keys: '' } }} onCancel={() => setEdit(null)} onSave={(c) => { set(`${path}.${id}`, c.action); setEdit(null) }} />
    return (
      <Setting key={id} name={names[id][0]} about={names[id][1]}>
        <span className="dim">{a ? describe(a) : 'Off'}</span>
        {a && <button className="link" onClick={() => set(`${path}.${id}`, null)}>Turn off</button>}
        <button className="btn" onClick={() => setEdit(id)}>{a ? 'Edit' : 'Choose'}</button>
      </Setting>
    )
  })
}

/** Name and action of a mouthed command or a wheel entry. */
export function ActionForm({ start, save = 'Save', named = true, onSave, onCancel }: { start: LipCommand; named?: boolean; save?: string; onSave: (c: LipCommand) => void; onCancel: () => void }) {
  const [label, setLabel] = useState(start.label)
  const [type, setType] = useState(start.action.type)
  const a = start.action
  const [text, setText] = useState(a.type === 'hotkey' ? a.keys : a.type === 'app' ? a.target : a.type === 'url' ? a.url : '')
  const [fn, setFn] = useState(a.type === 'iris' ? a.fn : 'pause')
  const v = text.trim()
  const action: Action | null = type === 'iris' ? { type, fn } : !v ? null : type === 'hotkey' ? { type, keys: v.toLowerCase() } : type === 'app' ? { type, target: v } : /^https?:\/\/\S+$/.test(v) ? { type, url: v } : null
  return (
    <form className="row" style={{ padding: '12px 0', borderBottom: '1px solid var(--hair)' }} onSubmit={(e) => { e.preventDefault(); if (action && label.trim()) onSave({ id: start.id, label: label.trim(), action }) }}>
      {!named && <span style={{ width: 150 }}>{label}</span>}
      {named && <input className="field" autoFocus aria-label="Name" placeholder="Name" maxLength={40} style={{ width: 150 }} value={label} onChange={(e) => setLabel(e.target.value)} />}
      <Select label="Kind" value={type} options={TYPES} onChange={setType} />
      {type === 'iris' ? <Select label="Function" value={fn} options={Object.entries(FN) as [typeof fn, string][]} onChange={setFn} /> : <input className="field grow" aria-label="Action" placeholder={HINT[type]} value={text} onChange={(e) => setText(e.target.value)} />}
      <span className="grow" style={{ flex: type === 'iris' ? 1 : 0 }} />
      <button type="button" className="link" onClick={onCancel}>Cancel</button>
      <button className="btn main" disabled={!action || !label.trim()}>{save}</button>
    </form>
  )
}
