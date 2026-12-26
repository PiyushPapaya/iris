import type { Trained } from '../../shared/state'
import { call, useUi } from '../store'
import { Setting } from '../ui/controls'
import { Teach } from './Air'
import type { PageProps } from './Control'
import { Mouthing, SpeechTest } from './Lips'

/** Everything that Iris can learn from the user, in the order in which it helps most. */
export function Train({ go }: PageProps) {
  const s = useUi()
  if (s.teach) return <Teach />
  if (s.speechTest) return <SpeechTest />
  if (s.training) return <Mouthing />
  const last = (kind: Trained['kind']) => s.trained.find((t) => t.kind === kind)
  const said = (kind: Trained['kind'], about: string) => {
    const t = last(kind)
    if (!t) return `${about} Not done yet.`
    const worst = t.results.reduce((a, b) => (b.after < a.after ? b : a))
    return `${about} Last time ${Math.round(t.score * 100)} % right${t.kept ? '' : ', not kept'}${t.results.length > 1 ? `, weakest: ${worst.name}, ${Math.round(worst.after * 100)} %` : ''}.`
  }
  const camera = s.settings.devices.cameraAllowed && !s.paused
  const speech = s.settings.features.lips && s.models.some((m) => m.kind === 'speech' && m.installed)
  const known = s.settings.lips.commands.filter((c) => (s.lipStats.counts[c.id] ?? 0) >= 8)
  const report = s.lipStats.report.filter((r) => known.some((c) => c.id === r.command))
  const mouthed = known.length === 0 ? 'Eight takes for each, about one minute.' : `${known.length} of ${s.settings.lips.commands.length} commands taught, ${Math.round((100 * report.reduce((n, r) => n + r.accuracy, 0)) / Math.max(1, report.length))} % recognized. More takes make it surer.`
  return (
    <>
      <header><h1>Training</h1><p>Iris was built with other people's hands, faces and voices. A few minutes with yours help more than any setting. Only numbers are stored, no pictures and no sound.</p></header>
      <Setting name="Head and phone" about={said('habits', 'Three minutes, with your phone and tablet. Teaches Guard the difference between your tablet and a phone in your lap.')}>
        {s.habitsTaught && <button className="link" onClick={() => void call('air.teach', 'forgetHabits')}>Forget</button>}
        <button className="btn main" disabled={!camera} onClick={() => void call('air.teach', 'habits')}>Start</button>
      </Setting>
      <Setting name="Hand signs" about={said('signs', 'Two minutes.')}>
        {s.handTaught && <button className="link" onClick={() => void call('air.teach', 'forget')}>Forget</button>}
        <button className="btn" disabled={!camera} onClick={() => void call('air.teach', 'signs')}>Start</button>
      </Setting>
      <Setting name="Movements" about={said('motion', 'Five minutes, after the signs. Swipes stay off until they pass.')}><button className="btn" disabled={!camera} onClick={() => void call('air.teach', 'motion')}>Start</button></Setting>
      <Setting name="Face signs" about={said('face', 'Three minutes. Your resting face, brows, mouth and a long blink.')}>
        {s.faceTaught && <button className="link" onClick={() => void call('air.teach', 'forgetFace')}>Forget</button>}
        <button className="btn" disabled={!camera} onClick={() => void call('air.teach', 'face')}>Start</button>
      </Setting>
      <Setting name="Voice" about={said('speech', 'Four minutes. Read 20 sentences, then add the words that went wrong.')}><button className="btn" disabled={!speech} onClick={() => void call('speech.test', 'quiet')}>Start</button></Setting>
      <Setting name="Mouthed words" about={`Say a command without a sound. ${mouthed}`}><button className="btn" disabled={!camera} onClick={() => void call('lips.trainAll')}>Start</button></Setting>
      <Setting name="Eyes" about={s.gaze.surfaces.length === 0 ? 'Not done yet.' : s.gaze.surfaces.map((x) => `${x.name || 'Display'} ${x.errorCm === null ? 'not set up' : `${x.errorCm.toFixed(1)} cm off`}`).join(', ')}><button className="btn" onClick={() => go('gaze')}>Open</button></Setting>
    </>
  )
}
