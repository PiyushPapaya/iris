import { useMemo, useState } from 'react'
import type { LipCommand } from '../../shared/settings'
import { call, set, useUi } from '../store'
import { Segment, Select, Setting, Switch } from '../ui/controls'
import { DotField, type Figure } from '../ui/DotField'
import { lips } from '../ui/shapes'
import { ActionForm, describe } from './Actions'
import type { PageProps } from './Control'
import { Models } from './Models'

const TAKES = 8

export function Lips(_: PageProps) {
  const s = useUi()
  const l = s.settings.lips
  const d = s.settings.dictation
  const [edit, setEdit] = useState<string | null>(null)
  const name = (id: string) => l.commands.find((c) => c.id === id)?.label ?? id
  if (s.training) return <Training />
  return (
    <>
      <header><h1>Silent Speech</h1><p>Mouth a command without a sound, or whisper a sentence and it is typed for you.</p></header>
      <Setting name="Silent Speech" about="Only listens while you hold a shortcut or use the gesture below."><Switch label="Silent Speech" on={s.settings.features.lips} onChange={(v) => set('features.lips', v)} /></Setting>
      <Setting name="Start with a gesture" about="Then you have three seconds. Turns the camera on all the time.">
        <Select label="Gesture" value={l.trigger} options={[['none', 'Off'], ['openMouth', 'Open mouth'], ['browRaise', 'Raise eyebrows']]} onChange={(v) => set('lips.trigger', v)} />
      </Setting>
      <section>
        <h2>Commands</h2>
        <p className="dim" style={{ marginBottom: 8 }}>Hold {s.settings.hotkeys.lips} and mouth it. Each command needs eight takes.</p>
        {s.lipStats.similar.map(([a, b]) => <p key={a + b} style={{ padding: '4px 0' }}>{name(a)} and {name(b)} look alike. Different words would work better.</p>)}
        {l.commands.map((c) => {
          const n = s.lipStats.counts[c.id] ?? 0
          const r = s.lipStats.report.find((x) => x.command === c.id)
          if (edit === c.id) return <ActionForm key={c.id} start={c} onCancel={() => setEdit(null)} onSave={(v) => { void call('lips.saveCommand', v); setEdit(null) }} />
          return (
            <Setting key={c.id} name={c.label} about={`${describe(c.action)}${n === 0 ? '' : r && n >= 2 ? `. ${Math.round(r.accuracy * 100)}% recognized${r.confusedWith ? `, mixed up with ${name(r.confusedWith)}` : ''}` : `. ${n} takes`}`}>
              <button className="link" onClick={() => setEdit(c.id)}>Edit</button>
              <button className="link" onClick={() => void call('lips.removeCommand', c.id)}>Remove</button>
              <button className={n === 0 ? 'btn main' : 'btn'} disabled={s.camera !== 'on'} title={s.camera !== 'on' ? 'Turn on Silent Speech and a gesture, or wait for the camera' : undefined} onClick={() => { if (n >= TAKES) void call('lips.clear', c.id); void call('lips.train', c.id) }}>{n >= TAKES ? 'Train again' : 'Train'}</button>
            </Setting>
          )
        })}
        {edit === 'new' ? <ActionForm start={{ id: `c${l.commands.length}-${Date.now()}`, label: '', action: { type: 'hotkey', keys: ' ' } } as LipCommand} onCancel={() => setEdit(null)} onSave={(v) => { void call('lips.saveCommand', v); setEdit(null) }} />
        : <button className="btn" style={{ marginTop: 16 }} onClick={() => setEdit('new')}>Add command</button>}
      </section>
      <section>
        <h2>Whisper dictation</h2>
        <p className="dim" style={{ marginBottom: 8 }}>Hold {s.settings.hotkeys.dictate}, whisper, let go. The text lands where your cursor is. Your clipboard is put back.</p>
        <Setting name="Language"><Segment label="Language" value={d.language} options={[['auto', 'Automatic'], ['en', 'English'], ['de', 'German']]} onChange={(v) => set('dictation.language', v)} /></Setting>
        <Setting name="Clean up" about="Fixes punctuation and drops filler sounds. Your words stay."><Switch label="Clean up" on={d.cleanUp} onChange={(v) => set('dictation.cleanUp', v)} /></Setting>
        <Models kind="whisper" value={d.modelId} onChange={(id) => set('dictation.modelId', id)} about={{ 'whisper-base': 'Faster', 'whisper-small': 'More accurate, better for German' }} />
      </section>
    </>
  )
}

function Training() {
  const s = useUi()
  const t = s.training!
  const label = s.settings.lips.commands.find((c) => c.id === t.command)?.label ?? t.command
  const on = t.phase === 'recording'
  const figure = useMemo<Figure>(() => ({ key: 'lips', live: true, points: (_t, l) => lips(l.mouth).map((p) => ({ ...p, a: (p.a ?? 1) * (on ? 1 : 0.45) })) }), [on])
  const steps = useMemo<Figure>(() => ({ key: 'takes', points: () => Array.from({ length: TAKES }, (_, i) => ({ x: i - (TAKES - 1) / 2, y: 0, a: i < t.take ? 1 : 0.2 })) }), [t.take])
  const take = (v: boolean) => v !== on && void call('lips.take', v)
  return (
    <div style={{ height: '100%', display: 'grid', placeContent: 'center', justifyItems: 'center', textAlign: 'center' }}>
      <DotField figure={figure} width={300} height={160} pitch={18} radius={5.5} />
      <h1 style={{ marginTop: 24 }}>{label}</h1>
      <p className="dim" style={{ marginTop: 8 }}>Hold the button, mouth it without a sound, let go.</p>
      <DotField figure={steps} width={180} height={40} pitch={18} radius={4} label={`${t.take} of ${TAKES} takes`} style={{ marginTop: 16 }} />
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn tall" onClick={() => void call('lips.stopTraining')}>Stop</button>
        <button className="btn tall main" autoFocus style={{ minWidth: 180 }} onPointerDown={() => take(true)} onPointerUp={() => take(false)} onPointerLeave={() => take(false)}
          onKeyDown={(e) => e.key === ' ' && !e.repeat && take(true)} onKeyUp={(e) => e.key === ' ' && take(false)}>{on ? 'Let go when done' : 'Hold to record'}</button>
      </div>
    </div>
  )
}
