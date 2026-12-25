import { call, useLive, useUi } from '../store'
import { Setting } from '../ui/controls'
import type { PageProps } from './Control'
import { CAMERA } from './Home'

const ZONE = { laptop: 'Your displays', tablet: 'Tablet', paper: 'Paper', phone: 'Phone spot', none: 'Somewhere else' }
const yes = (v: boolean | null, a: string, b: string) => (v === null ? 'Not checked right now' : v ? a : b)
const Value = ({ children }: { children: string }) => <span className="dim">{children}</span>

/** Everything Iris currently concludes, in words. */
export function Sees({ go }: PageProps) {
  const s = useUi()
  const face = useLive((l) => l.face)
  const phone = useLive((l) => l.phone)
  const down = useLive((l) => l.headDown)
  const zone = useLive((l) => l.zone)
  const handSeen = useLive((l) => l.hand.present)
  const dark = useLive((l) => l.light < 0.08)
  const fps = useLive((l) => Math.round(l.fps))
  const latency = useLive((l) => Math.round(l.latency))
  const conf = useLive((l) => `${l.signalConfidence.face.toFixed(2)}, ${l.signalConfidence.hands.toFixed(2)}, ${l.signalConfidence.phone.toFixed(2)}`)
  const g = s.session
  const on = s.camera === 'on'
  return (
    <>
      <header><button className="link" onClick={() => go('settings')}>Settings</button><h1>What Iris sees</h1><p>The camera picture is turned into these few facts and then dropped. Nothing here is stored.</p></header>
      <Setting name="Live view" about="The camera picture with everything Iris detects, and a recorder for examples to improve it."><button className="btn main" onClick={() => void call('view.open')}>Open</button></Setting>
      <Setting name="Camera"><Value>{CAMERA[s.camera] + (on && dark ? ', too dark to rely on' : '')}</Value></Setting>
      <Setting name="Face"><Value>{yes(on ? face : null, 'In view', 'Nobody in view')}</Value></Setting>
      <Setting name="Eyes on"><Value>{!on || zone === null ? (s.gaze.calibrated ? 'Not clear' : 'Needs a calibration') : ZONE[zone]}</Value></Setting>
      <Setting name="Phone"><Value>{yes(on ? phone : null, 'In your hand', 'Not in view')}</Value></Setting>
      <Setting name="Head"><Value>{yes(on ? down : null, 'Bent far down', 'Up')}</Value></Setting>
      <Setting name="Hand"><Value>{!s.settings.features.air ? 'Air Control is off' : handSeen ? (s.air.engaged ? 'Moving the cursor' : 'In view') : 'Not in view'}</Value></Setting>
      <Setting name="Guard"><Value>{g ? { FOCUSED: 'Focused', DRIFTING: 'Drifting', SLACKING: 'Off goal', AWAY: 'Away', BREAK: 'On a break', UNKNOWN: 'Not clear, so nothing happens' }[g.state] : 'No session'}</Value></Setting>
      {s.settings.general.developer && <Setting name="Developer" about="Frames per second, time per frame, confidence for face, hands and phone"><Value>{`${fps} fps, ${latency} ms, ${conf}`}</Value></Setting>}
      <section>
        <h2>Last screen checks</h2>
        {s.judge.log.length === 0 ? <p className="dim">{s.settings.guard.screenChecks ? 'None yet. Checks only run during a session.' : 'Screen checks are off.'}</p>
        : s.judge.log.slice(0, 12).map((v) => (
          <Setting key={v.at} name={`${v.app}: ${v.verdict.reason}`} about={`${new Date(v.at).toLocaleTimeString('en-GB')}, saw "${v.verdict.activity}"${v.reused ? ', same screen as before' : `, ${(v.ms / 1000).toFixed(1)} s`}`}>
            <Value>{{ yes: 'Fits', no: 'Off goal', unsure: 'Unsure' }[v.verdict.onGoal]}</Value>
          </Setting>
        ))}
      </section>
    </>
  )
}
