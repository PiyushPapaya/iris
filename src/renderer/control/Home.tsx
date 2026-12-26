import type { FeatureId } from '../../shared/settings'
import type { UiState } from '../../shared/state'
import { modeName, sureWord } from '../../shared/labels'
import { call, clock, set, span, useUi } from '../store'
import { Switch } from '../ui/controls'
import { CELLS, Glyph } from '../ui/Glyph'
import type { PageProps } from './Control'

export const CAMERA: Record<UiState['camera'], string> = {
  off: 'Camera off', starting: 'Camera starting', on: 'Camera on', busy: 'Camera used by another app. Trying again', denied: 'Camera blocked in Windows settings', missing: 'No camera found', covered: 'Camera covered'
}

const FITS = { yes: 'Fits your goal', no: 'Not your goal', unknown: 'Not clear' }

function status(id: FeatureId, s: UiState): string {
  if (!s.settings.features[id]) return 'Off'
  if (id === 'guard') return s.session ? `${s.session.goal}, ${clock(s.session.remaining)} left` : 'Ready for a session'
  if (!s.settings.devices.cameraAllowed) return 'Needs the camera'
  if (s.paused) return 'Paused'
  if (id === 'air') return s.air.frozen ? 'Cursor frozen' : s.air.engaged ? 'Following your hand' : 'Show an open palm to start'
  if (id === 'gaze') return !s.gaze.calibrated ? 'Not calibrated yet' : s.gaze.outdated ? 'Set it up again for the better eye model' : s.gaze.touchUp ? 'Accuracy dropped. A touch-up helps' : s.gaze.errorCm === null ? 'No display set up yet' : `${s.gaze.errorCm.toFixed(1)} cm off on average`
  const trained = Object.keys(s.lipStats.counts).length
  return trained ? `${trained} ${trained === 1 ? 'command' : 'commands'} trained` : 'No commands trained yet'
}

export function Home({ go }: PageProps) {
  const s = useUi()
  const tiles: [FeatureId, string][] = [['guard', 'Guard'], ['air', 'Air Control'], ['gaze', 'Gaze'], ['lips', 'Silent Speech']]
  return (
    <>
      <header className="row" style={{ alignItems: 'flex-end', gap: 24 }}>
        <div className="grow">
          <div className="big" style={{ fontSize: 64, lineHeight: '64px', marginLeft: -4 }}>{span(s.today.focused)}</div>
          <p>Focused today</p>
        </div>
        {s.session ? <span className="dim">{modeName(s.session.effectiveMode)} session running</span>
        : <button className="btn tall main" disabled={!s.settings.features.guard} onClick={() => void call('session.open')}>Start session</button>}
      </header>
      {s.session && <section className="now" aria-label="What Iris thinks you are doing">
        <div className="row" style={{ alignItems: 'baseline', gap: 16 }}><h2 className="grow cut">{s.session.activity.text}</h2><span className="dim">{FITS[s.session.activity.fits]}</span></div>
        <small>{[sureWord(s.session.activity.sure), s.session.activity.reason].filter(Boolean).join('. ')}</small>
      </section>}
      <div className="tiles">
        {tiles.map(([id, name]) => (
          <div className="tile" key={id}>
            <button className="open" aria-label={`Open ${name}`} onClick={() => go(id)} />
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div style={{ pointerEvents: 'none' }}><Glyph id={id} pitch={5} width={CELLS[id] * 5} height={60} off={!s.settings.features[id]} moving /></div>
              <Switch label={name} on={s.settings.features[id]} onChange={(on) => set(`features.${id}`, on)} />
            </div>
            <div className="foot" style={{ pointerEvents: 'none' }}><h2>{name}</h2><small>{status(id, s)}</small></div>
          </div>
        ))}
      </div>
      <div className="row" style={{ marginTop: 20, justifyContent: 'space-between' }}>
        <small>{CAMERA[s.camera]}{s.cameraReleased ? ', released for a call' : ''}</small>
        <div className="row" style={{ gap: 20 }}><button className="link" onClick={() => go('sees')}>What Iris sees</button><button className="link" onClick={() => void call('view.open')}>Live view</button></div>
      </div>
      {s.thoughts.length > 0 && <section>
        <h2>Parked thoughts</h2>
        <p className="dim">The text is stored on this laptop until you delete it.</p>
        {s.thoughts.slice(0, 20).map((t) => <div className="set" key={t.id}><div>{t.text}<small>{new Date(t.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}{t.goal && `, during ${t.goal}`}</small></div><button className="link" onClick={() => void call('thought.remove', t.id)}>Delete</button></div>)}
        {s.thoughts.length > 1 && <button className="btn" style={{ marginTop: 16 }} onClick={() => void call('thought.remove', 'all')}>Delete all</button>}
      </section>}
      {s.hotkeyProblems.length > 0 && <p className="dim" style={{ marginTop: 16 }}>Another app already uses {s.hotkeyProblems.join(' and ')}. The emergency shortcuts still work; the others can be changed in Settings.</p>}
    </>
  )
}
