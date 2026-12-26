import { useEffect, useState } from 'react'
import { call, set, useUi } from '../store'
import { Select, Setting, Switch } from '../ui/controls'
import type { PageProps } from './Control'

export function useDevices(kind: 'videoinput' | 'audioinput'): [string, string][] {
  const [list, setList] = useState<[string, string][]>([])
  useEffect(() => {
    const read = () => void navigator.mediaDevices.enumerateDevices().then((all) => setList(all.filter((d) => d.kind === kind && !['', 'default', 'communications'].includes(d.deviceId)).map((d, i) => [d.deviceId, d.label || `${kind === 'videoinput' ? 'Camera' : 'Microphone'} ${i + 1}`])))
    read()
    navigator.mediaDevices.addEventListener('devicechange', read)
    return () => navigator.mediaDevices.removeEventListener('devicechange', read)
  }, [kind])
  return [['', 'Automatic'], ...list]
}

export function Settings({ go }: PageProps) {
  const s = useUi()
  const x = s.settings
  const cameras = useDevices('videoinput')
  const mics = useDevices('audioinput')
  const [sure, setSure] = useState(false)
  const [copied, setCopied] = useState(false)
  const [gone, setGone] = useState(false)
  return (
    <>
      <header><h1>Settings</h1></header>
      <Setting name="What Iris sees" about="Current signals and the last screen checks, in words."><button className="btn" onClick={() => go('sees')}>Open</button></Setting>
      <section>
        <h2>Devices</h2>
        <Setting name="Use the camera" about="Only while a feature needs it. Pictures never leave this laptop and are never saved."><Switch label="Use the camera" on={x.devices.cameraAllowed} onChange={(v) => set('devices.cameraAllowed', v)} /></Setting>
        <Setting name="Camera"><Select label="Camera" width={240} value={x.devices.cameraId} options={cameras} onChange={(v) => set('devices.cameraId', v)} /></Setting>
        <Setting name="Microphone" about="Only used while you hold a shortcut to speak."><Select label="Microphone" width={240} value={x.devices.micId} options={mics} onChange={(v) => set('devices.micId', v)} /></Setting>
      </section>
      <section>
        <h2>Shortcuts</h2>
        <Setting name="Pause all control" about="Always works and cannot be changed."><span className="dim">Ctrl+Alt+Space</span></Setting>
        <Setting name="Quit and remove every cover" about="Always works, also in Hardcore."><span className="dim">Ctrl+Alt+Shift+Q</span></Setting>
        <Setting name="Mouth a command" about="Hold while you do it."><Hotkey path="hotkeys.lips" value={x.hotkeys.lips} bad={s.hotkeyProblems.includes(x.hotkeys.lips)} /></Setting>
        <Setting name="Say a command" about="Hold while you speak."><Hotkey path="hotkeys.command" value={x.hotkeys.command} bad={s.hotkeyProblems.includes(x.hotkeys.command)} /></Setting>
        <Setting name="Dictation" about="Hold while you speak or whisper."><Hotkey path="hotkeys.dictate" value={x.hotkeys.dictate} bad={s.hotkeyProblems.includes(x.hotkeys.dictate)} /></Setting>
      </section>
      <section>
        <h2>General</h2>
        <Setting name="Start with Windows" about="Works in the installed app."><Switch label="Start with Windows" on={x.general.startWithWindows} onChange={(v) => set('general.startWithWindows', v)} /></Setting>
        <Setting name="Reduced motion" about="Follows Windows. Turn on to always keep things still."><Switch label="Reduced motion" on={x.general.reducedMotion} onChange={(v) => set('general.reducedMotion', v)} /></Setting>
        <Setting name="Hide Iris from screenshots" about="Off: Iris shows up in screenshots, recordings and shared screens, also the live view with your camera picture."><Switch label="Hide Iris from screenshots" on={x.general.hideFromCapture} onChange={(v) => set('general.hideFromCapture', v)} /></Setting>
        <Setting name="Developer values" about="Frame rate, latency and confidence under What Iris sees."><Switch label="Developer values" on={x.general.developer} onChange={(v) => set('general.developer', v)} /></Setting>
        <Setting name="Setup" about="Camera, calibration and first gestures again."><button className="btn" onClick={() => go('setup')}>Open</button></Setting>
      </section>
      <section>
        <h2>Advanced</h2>
        <Setting name="Browser extension" about={s.bridge.connected ? 'Connected. Guard knows the address of the active tab.' : 'Rarely needed. It only adds the exact address of the active tab, also in Chrome, Edge and private windows, where Guard otherwise goes by the title.'}><Switch label="Browser extension" on={x.bridge.enabled} onChange={(v) => (v && !x.bridge.token ? void call('bridge.newToken') : set('bridge.enabled', v))} /></Setting>
        {x.bridge.enabled && x.bridge.token && <Setting name="Pairing code" about="Paste it into the extension once.">
          <button className="link" onClick={() => void call('bridge.newToken')}>New code</button>
          <button className="btn" onClick={() => void navigator.clipboard.writeText(x.bridge.token).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy code'}</button>
        </Setting>}
      </section>
      <section>
        <h2>Your data</h2>
        <Setting name="Journal" about="Numbers about your eyes, head and gestures and the names of the apps in use, every second of a session and every fifth second outside of one. Iris is improved with them. No pictures, sound, titles or text. Kept for 45 days."><Switch label="Journal" on={x.general.journal} onChange={(v) => set('general.journal', v)} /></Setting>
        <Setting name="Export" about="Settings, calibration, command templates, your hand signs, parked thoughts and session numbers in one file."><button className="btn" onClick={() => void call('data.export')}>Export</button></Setting>
        <Setting name="Recorded examples" about={gone ? 'Deleted.' : 'Landmark numbers of your hands and face from the live view recorder. No pictures.'}><button className="btn" onClick={() => void call('rec.run', 'delete').then(() => setGone(true))}>Delete</button></Setting>
        <Setting name="Delete all data" about={sure ? 'Removes all of that and restarts Iris. This cannot be undone.' : 'Everything listed above. Downloaded models stay.'}>
          {sure ? <><button className="btn" onClick={() => setSure(false)}>Keep it</button><button className="btn main" onClick={() => void call('data.deleteAll')}>Delete</button></> : <button className="btn" onClick={() => setSure(true)}>Delete</button>}
        </Setting>
      </section>
    </>
  )
}

/** Records the next key combination. */
function Hotkey({ path, value, bad }: { path: string; value: string; bad: boolean }) {
  const [on, setOn] = useState(false)
  return (
    <button className={on ? 'btn main' : 'btn'} title={bad ? 'Another app uses this shortcut' : undefined} onClick={() => setOn(true)} onBlur={() => setOn(false)} onKeyDown={(e) => {
      if (!on) return
      e.preventDefault()
      if (e.key === 'Escape') return setOn(false)
      const key = /^Key([A-Z])$/.exec(e.code)?.[1] ?? /^Digit(\d)$/.exec(e.code)?.[1]
      const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean)
      if (!key || mods.length < 2) return
      set(path, [...mods, key].join('+'))
      setOn(false)
    }}>{on ? 'Press two modifiers and a key' : bad ? `${value}, in use elsewhere` : value}</button>
  )
}
