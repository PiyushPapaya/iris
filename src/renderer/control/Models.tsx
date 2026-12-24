import { call, useUi } from '../store'
import type { UiState } from '../../shared/state'

/** The models of one kind: download, choose, remove. */
export function Models({ kind, value, onChange, about }: { kind: string; value: string; onChange?: (id: string) => void; about?: Record<string, string> }) {
  const s = useUi()
  return <>{s.models.filter((m) => m.kind === kind).map((m) => <Model key={m.id} m={m} chosen={m.id === value} about={about?.[m.id]} choose={onChange && (() => onChange(m.id))} />)}</>
}

function Model({ m, chosen, about, choose }: { m: UiState['models'][number]; chosen: boolean; about?: string; choose?: () => void }) {
  return (
    <div className="set">
      <div>{m.label}<small>{m.error ?? `${(m.size / 1e9).toFixed(1)} GB${about ? `. ${about}` : ''}`}</small></div>
      {m.progress !== null ? <>
        <output>{Math.floor(m.progress * 100)}%</output>
        <button className="btn" onClick={() => void call('models.cancel', m.id)}>Stop</button>
      </> : m.installed ? <>
        <button className="link" onClick={() => void call('models.remove', m.id)}>Remove</button>
        {choose && <button className={chosen ? 'btn main' : 'btn'} aria-pressed={chosen} onClick={choose}>{chosen ? 'In use' : 'Use'}</button>}
      </> : <button className="btn" onClick={() => { choose?.(); void call('models.download', m.id) }}>Download</button>}
    </div>
  )
}
