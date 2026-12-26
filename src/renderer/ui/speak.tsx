import type { LipView, UiState } from '../../shared/state'
import { call } from '../store'

/** What the mouth looks like so far. */
export function Guesses({ list }: { list: NonNullable<LipView['guesses']> }) {
  return (
    <div role="status" aria-label="What your mouth looks like">
      {list.map((g, i) => (
        <div className="row" key={i} style={{ height: 24, gap: 12, color: i === 0 ? undefined : 'var(--dim)' }}>
          <span className="grow cut">{g.label}</span>
          <div className="level" style={{ width: 80 }}><i style={{ transform: `scaleX(${g.score})` }} /></div>
          <small style={{ width: 36, textAlign: 'right' }}>{Math.round(g.score * 100)} %</small>
        </div>
      ))}
    </div>
  )
}

/** One button each, because they are two different things: one reads the mouth, the other one hears. */
export function SpeakButtons({ s }: { s: UiState }) {
  const { phase } = s.lips
  const off = !s.settings.features.lips || s.paused
  const why = !s.settings.features.lips ? 'Turn on Silent Speech first' : s.paused ? 'Iris is paused' : undefined
  const trained = Object.keys(s.lipStats.counts).length > 0
  const model = s.models.some((m) => m.kind === 'speech' && m.installed)
  const [listening, dictating] = [phase === 'listening', phase === 'dictating']
  return <>
    <button className="btn" aria-pressed={listening} disabled={off || !trained || !s.settings.devices.cameraAllowed || dictating || phase === 'transcribing'} title={why ?? (trained ? 'Mouth one command without a sound' : 'Train a command first')} onClick={() => void call('lips.listen', !listening)}>{listening ? 'Stop' : 'Silent speech'}</button>
    <button className="btn" aria-pressed={dictating} disabled={off || !model || listening || phase === 'transcribing'} title={why ?? (model ? 'Speak or whisper, the text lands where your cursor is' : 'Download the speech model first')} onClick={() => void call('lips.dictate', !dictating)}>{dictating ? 'Done' : 'Dictation'}</button>
  </>
}
