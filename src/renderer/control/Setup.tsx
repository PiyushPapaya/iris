import { useMemo, useState } from 'react'
import { call, set, useUi } from '../store'
import { Setting, Switch } from '../ui/controls'
import { DotField, type Figure } from '../ui/DotField'
import { CELLS } from '../ui/Glyph'
import { eye, hand, shield } from '../ui/shapes'
import { Practice } from './Air'
import type { PageProps } from './Control'
import { Calibrate } from './Gaze'
import { CAMERA } from './Home'
import { Models } from './Models'

const STEPS = ['hello', 'camera', 'screen', 'gaze', 'hands', 'done'] as const

/** First launch. Every step can be skipped and found again in the Control Center. */
export function Setup({ go }: PageProps) {
  const s = useUi()
  const x = s.settings
  const [at, setAt] = useState(0)
  const [practice, setPractice] = useState(false)
  const step = STEPS[at]!
  const figure = useMemo<Figure>(() => ({ key: step, live: step === 'gaze' || step === 'hello', points: (_t, l) => (step === 'screen' || step === 'done' ? shield() : step === 'hands' ? hand(0) : eye(l.look ?? undefined)) }), [step])
  if (practice) return <div style={{ height: '100%', padding: 24 }}><Practice gestures={['pinch', 'scroll', 'fist']} done={() => { setPractice(false); setAt(at + 1) }} /></div>
  const finish = () => {
    set('general.setupDone', true)
    go('home')
  }
  return (
    <div className="page" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div style={{ margin: 'auto', width: '100%', maxWidth: 560 }}>
        <DotField figure={figure} width={(step === 'screen' || step === 'done' ? CELLS.guard : step === 'hands' ? CELLS.air : CELLS.gaze) * 9} height={110} pitch={9} />
        <div style={{ marginTop: 24, minHeight: 300 }}>
          {step === 'hello' && <><h1>Iris watches with you</h1><p className="dim" style={{ marginTop: 12 }}>It keeps you on your goal, and lets hands, eyes and lips control this laptop. Everything runs here. No account, no cloud, no recordings.</p></>}
          {step === 'camera' && <><h1>The camera</h1><p className="dim" style={{ margin: '12px 0 16px' }}>Hands, eyes and your phone are found in the live picture. Each picture is dropped right away; only positions stay, for a moment. A dot in the pill shows when the camera is on.</p>
            <Setting name="Use the camera" about={x.devices.cameraAllowed ? CAMERA[s.camera] : 'Without it, Guard goes by apps and pages only.'}><Switch label="Use the camera" on={x.devices.cameraAllowed} onChange={(v) => { set('devices.cameraAllowed', v); set('features.gaze', v); set('features.air', v) }} /></Setting></>}
          {step === 'screen' && <><h1>Your screen</h1><p className="dim" style={{ margin: '12px 0 16px' }}>During a session, a model on this laptop can look at the screen now and then and compare it with your goal. Pictures stay in memory and are dropped after each look. Never while a password manager, a banking page or a private window is open.</p>
            <Setting name="Screen checks" about="Needs a model. You can also do this later."><Switch label="Screen checks" on={x.guard.screenChecks} onChange={(v) => set('guard.screenChecks', v)} /></Setting>
            {x.guard.screenChecks && <Models kind="judge" value={x.guard.modelId} onChange={(id) => set('guard.modelId', id)} />}</>}
          {step === 'gaze' && <><h1>Your eyes</h1><p className="dim" style={{ margin: '12px 0 16px' }}>Follow a dot around the screen, then look at the other places you work with.</p>{s.gaze.calibrated && <p style={{ marginBottom: 8 }}>Calibrated, {s.gaze.errorCm?.toFixed(1)} cm off on average.</p>}<Calibrate /></>}
          {step === 'hands' && <><h1>Three gestures</h1><p className="dim" style={{ margin: '12px 0 24px' }}>Pinch to click, two fingers to scroll, fist to freeze. Nothing on your desktop reacts while you practise.</p><button className="btn tall main" disabled={!x.devices.cameraAllowed} onClick={() => setPractice(true)}>Practise</button></>}
          {step === 'done' && <><h1>Two shortcuts to remember</h1><div style={{ marginTop: 16 }}><Setting name="Ctrl+Alt+Space" about="Pauses all camera control at once." /><Setting name="Ctrl+Alt+Shift+Q" about="Quits and removes every cover, whatever is running." /></div><p className="dim" style={{ marginTop: 16 }}>Move to the top of the screen to find the pill.</p></>}
        </div>
        <div className="row" style={{ marginTop: 32 }}>
          <small className="grow">{at + 1} of {STEPS.length}</small>
          {at > 0 && <button className="btn tall" onClick={() => setAt(at - 1)}>Back</button>}
          {step === 'done' ? <button className="btn tall main" onClick={finish}>Finish</button>
          : <button className={step === 'hands' ? 'btn tall' : 'btn tall main'} onClick={() => setAt(at + 1)}>{step === 'hello' ? 'Continue' : (step === 'camera' && !x.devices.cameraAllowed) || (step === 'screen' && !x.guard.screenChecks) || (step === 'gaze' && !s.gaze.calibrated) || step === 'hands' ? 'Skip' : 'Continue'}</button>}
          {at < STEPS.length - 1 && at === 0 && <button className="link" onClick={() => { void call('settings.set', { path: 'general.setupDone', value: true }); go('home') }}>Skip all</button>}
        </div>
      </div>
    </div>
  )
}
