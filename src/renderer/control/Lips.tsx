import { useEffect, useMemo, useRef, useState } from 'react'
import { misheard } from '../../engine/words'
import type { LipCommand } from '../../shared/settings'
import { call, set, useLive, useUi } from '../store'
import { Segment, Select, Setting, Switch } from '../ui/controls'
import { DotField, type Figure } from '../ui/DotField'
import { lips } from '../ui/shapes'
import { Guesses, SpeakButtons } from '../ui/speak'
import { ActionForm, describe } from './Actions'
import type { PageProps } from './Control'
import { Models } from './Models'

const TAKES = 8

export function Lips(_: PageProps) {
  const s = useUi()
  const l = s.settings.lips
  const d = s.settings.dictation
  const fixed = s.models.some((m) => m.id === 'canary-1b-v2' && m.installed)
  const [edit, setEdit] = useState<string | null>(null)
  const name = (id: string) => l.commands.find((c) => c.id === id)?.label ?? id
  if (s.training) return <Mouthing />
  if (s.speechTest) return <SpeechTest />
  return (
    <>
      <header><h1>Silent Speech</h1><p>Mouth a command without a sound, or say or whisper a sentence and it is typed for you.</p></header>
      <Setting name="Silent Speech" about="Only listens while you hold a shortcut or use the gesture below."><Switch label="Silent Speech" on={s.settings.features.lips} onChange={(v) => set('features.lips', v)} /></Setting>
      <Setting name="Start with a gesture" about="Then you have three seconds. Turns the camera on all the time.">
        <Select label="Gesture" value={l.trigger} options={[['none', 'Off'], ['openMouth', 'Open mouth'], ['browRaise', 'Raise eyebrows']]} onChange={(v) => set('lips.trigger', v)} />
      </Setting>
      <section>
        <h2>Watch your mouth</h2>
        <p className="dim" style={{ marginBottom: 8 }}>Press Silent speech and mouth one command. While your mouth moves you see what it looks like. When it rests, the command runs, or nothing if it was not clear.</p>
        <div className="row"><SpeakButtons s={s} /><small className="grow" role="status">{s.lips.phase === 'listening' ? 'Mouth a command' : s.lips.phase === 'result' ? s.lips.text : ''}</small></div>
        <div style={{ height: 72, marginTop: 12 }}>{s.lips.guesses && s.lips.guesses.length > 0 && <Guesses list={s.lips.guesses} />}</div>
      </section>
      <section>
        <h2>Dictation</h2>
        <p className="dim" style={{ marginBottom: 8 }}>Hold {s.settings.hotkeys.dictate}, speak or whisper, let go: the text lands where your cursor is. Say "new line" or "neuer Absatz" after a pause for a line break.</p>
        <Setting name="Language" about={d.language !== 'auto' && !fixed ? 'Needs Canary below. Until then the language is recognized, and may switch in a noisy room.' : d.language === 'auto' ? 'Recognizes 25 languages by itself. In a noisy room it may switch in the middle.' : 'Fixed. English words inside a sentence still work.'}>
          <Segment label="Language" value={d.language} options={[['de', 'German'], ['en', 'English'], ['auto', 'Automatic']]} onChange={(v) => set('dictation.language', v)} />
        </Setting>
        <Models kind="speech" value="" about={{ 'parakeet-v3': 'Used for Automatic. Fastest', 'canary-1b-v2': 'Used for a fixed language. Better in noise, about three times slower' }} />
        <TryIt />
        <Setting name="Clean up" about="Drops filler sounds and fixes spacing. Your words stay."><Switch label="Clean up" on={d.cleanUp} onChange={(v) => set('dictation.cleanUp', v)} /></Setting>
        <Setting name="Measure" about="Read 20 sentences aloud, about four minutes. Every installed model writes down the same sound. The sound is not saved.">
          <button className="btn" disabled={!s.settings.features.lips || !s.models.some((m) => m.kind === 'speech' && m.installed)} onClick={() => void call('speech.test', 'quiet')}>Quiet room</button>
          <button className="btn" disabled={!s.settings.features.lips || !s.models.some((m) => m.kind === 'speech' && m.installed)} onClick={() => void call('speech.test', 'noisy')}>Noisy room</button>
        </Setting>
        <Words />
      </section>
      <section>
        <h2>Commands</h2>
        <p className="dim" style={{ marginBottom: 8 }}>Hold {s.settings.hotkeys.command} and say one, in German or English. You can also say "Öffne OneNote" with any app of the Start menu, the name of a study mode, or "Merke dir" and a thought. Escape calls it off. It acts on the window you look at when your gaze is sure, otherwise on the one in front.</p>
        <p className="dim" style={{ marginBottom: 8 }}>To do it without a sound, hold {s.settings.hotkeys.lips} and mouth it. Each command needs eight takes for that, more make it surer. All of them in one go: Training, Mouthed words.</p>
        {s.lipStats.similar.map(([a, b]) => <p key={a + b} style={{ padding: '4px 0' }}>{name(a)} and {name(b)} look alike. Different words would work better.</p>)}
        {l.commands.map((c) => {
          const n = s.lipStats.counts[c.id] ?? 0
          const r = s.lipStats.report.find((x) => x.command === c.id)
          if (edit === c.id) return <ActionForm key={c.id} start={c} onCancel={() => setEdit(null)} onSave={(v) => { void call('lips.saveCommand', v); setEdit(null) }} />
          return (
            <Setting key={c.id} name={c.label} about={`${describe(c.action)}${n === 0 ? '' : r && n >= 2 ? `. ${Math.round(r.accuracy * 100)}% recognized${r.confusedWith ? `, mixed up with ${name(r.confusedWith)}` : ''}` : `. ${n} takes`}`}>
              <button className="link" onClick={() => setEdit(c.id)}>Edit</button>
              {n > 0 && <button className="link" onClick={() => void call('lips.clear', c.id)}>Forget takes</button>}
              <button className="link" onClick={() => void call('lips.removeCommand', c.id)}>Remove</button>
              <button className={n === 0 ? 'btn main' : 'btn'} disabled={!s.settings.devices.cameraAllowed || s.paused} title={!s.settings.devices.cameraAllowed ? 'Allow the camera in Settings first' : undefined} onClick={() => void call('lips.train', c.id)}>{n > 0 ? 'More takes' : 'Train'}</button>
            </Setting>
          )
        })}
        {edit === 'new' ? <ActionForm start={{ id: `c${l.commands.length}-${Date.now()}`, label: '', action: { type: 'hotkey', keys: ' ' } } as LipCommand} onCancel={() => setEdit(null)} onSave={(v) => { void call('lips.saveCommand', v); setEdit(null) }} />
        : <button className="btn" style={{ marginTop: 16 }} onClick={() => setEdit('new')}>Add command</button>}
      </section>
    </>
  )
}

/** Words the model does not know. They are put in where it wrote something that is nearly the same. */
function Words() {
  const { words } = useUi().settings.dictation
  const [word, setWord] = useState('')
  const [heard, setHeard] = useState('')
  const add = () => {
    if (!word.trim()) return
    set('dictation.words', [...words.filter((w) => w.word !== word.trim()), { word: word.trim(), heard: heard.trim() }])
    setWord('')
    setHeard('')
  }
  return (
    <div style={{ padding: '14px 0' }}>
      <div>Your words and names<small style={{ display: 'block' }}>Corrected after dictation, for example Thévenin. Add what Iris wrote instead when it is far off.</small></div>
      {words.map((w) => <div className="row" key={w.word} style={{ marginTop: 8 }}><span className="grow cut">{w.word}{w.heard && <span className="dim">, instead of {w.heard}</span>}</span><button className="link" onClick={() => set('dictation.words', words.filter((x) => x.word !== w.word))}>Remove</button></div>)}
      <form className="row" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); add() }}>
        <input className="field grow" aria-label="Word" placeholder="Word or name" maxLength={60} value={word} onChange={(e) => setWord(e.target.value)} />
        <input className="field grow" aria-label="Written instead" placeholder="Written instead (optional)" maxLength={200} value={heard} onChange={(e) => setHeard(e.target.value)} />
        <button className="btn" disabled={!word.trim()}>Add</button>
      </form>
    </div>
  )
}

/** The user reads, all models listen to the same sound. */
export function SpeechTest() {
  const t = useUi().speechTest!
  const on = t.phase === 'recording'
  const level = useLive((l) => Math.round(l.level * 20) / 20)
  const close = () => void call('speech.test', 'close')
  const hold = (v: boolean) => v !== on && void call('speech.test', v ? 'record' : 'stop')
  useEffect(() => {
    const stop = () => void call('speech.test', 'stop')
    window.addEventListener('blur', stop)
    return () => { window.removeEventListener('blur', stop); stop() }
  }, [])
  const own = useUi().settings.dictation.words
  const pairs = [...new Map(t.wrong.flatMap((w) => misheard(w.want, w.got)).map((p) => [p.word + p.heard, p])).values()].filter((p) => !own.some((w) => w.word === p.word && w.heard.split(', ').includes(p.heard))).slice(0, 15)
  const pct = (n: number, of: number) => `${((100 * n) / of).toFixed(1)} %`
  if (t.phase === 'done' || t.phase === 'working') return (
    <>
      <header><h1>{t.phase === 'done' ? 'Words written wrong' : 'Measuring'}</h1><p>{t.phase === 'done' ? `${t.room === 'quiet' ? 'Quiet' : 'Noisy'} room, ${t.total} sentences.` : 'The models write down what you read.'}</p></header>
      {t.results.map((r) => <Setting key={r.id} name={r.label} about={`${Math.round(r.ms / r.seconds)} ms for one second of speech${r.corrected < r.errors ? `. ${pct(r.corrected, r.words)} with your words` : ''}`}><span>{pct(r.errors, r.words)}</span></Setting>)}
      {t.phase === 'done' && <>
        {t.wrong.length > 0 && <section><h2>What went wrong</h2>{t.wrong.map((w, i) => <div key={i} style={{ padding: '10px 0', borderBottom: '1px solid var(--hair)' }}>{w.got}<small style={{ display: 'block' }}>{w.want} ({w.model})</small></div>)}</section>}
        {pairs.length > 0 && <section><h2>Words to learn</h2><p className="dim">Add a word only if you never mean what was written instead.</p>
          {pairs.map((p) => <Setting key={p.word + p.heard} name={p.word} about={`Written instead: ${p.heard}`}><button className="btn" onClick={() => { const old = own.find((w) => w.word === p.word); set('dictation.words', [...own.filter((w) => w !== old), { word: p.word, heard: [old?.heard, p.heard].filter(Boolean).join(', ') }]) }}>Add</button></Setting>)}
        </section>}
        <div className="row" style={{ marginTop: 24 }}><button className="btn tall main" onClick={close}>Done</button></div>
      </>}
    </>
  )
  return (
    <div style={{ height: '100%', display: 'grid', placeContent: 'center', justifyItems: 'center', textAlign: 'center' }}>
      <h1 style={{ maxWidth: 620, fontSize: 28, lineHeight: '38px', minHeight: 114 }} lang="de">{t.sentence}</h1>
      <p className="dim" style={{ marginTop: 16 }} role="status">{t.problem ?? (on ? (t.open ? 'Speak now.' : 'Opening the microphone.') : 'Hold the button or Space, wait for "Speak now", read it as you usually speak, let go.')}</p>
      <div className="level" role="meter" aria-label="Microphone level" aria-valuenow={level} aria-valuemin={0} aria-valuemax={1} style={{ marginTop: 16 }}><i style={{ transform: `scaleX(${on ? level : 0})` }} /></div>
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn tall" onClick={close}>Close</button>
        <button className="btn tall" disabled={on || t.step === 0} onClick={() => void call('speech.test', 'back')}>Last one again</button>
        <button className="btn tall main" autoFocus style={{ minWidth: 180 }} onPointerDown={() => hold(true)} onPointerUp={() => hold(false)} onPointerLeave={() => hold(false)}
          onKeyDown={(e) => e.key === ' ' && !e.repeat && hold(true)} onKeyUp={(e) => e.key === ' ' && hold(false)}>{on ? 'Let go when done' : 'Hold to read'}</button>
      </div>
      <small style={{ marginTop: 16 }}>{t.step + 1} of {t.total}</small>
    </div>
  )
}

/** A place to dictate into, with the level of the microphone and the reason when nothing came. */
function TryIt() {
  const s = useUi()
  const field = useRef<HTMLTextAreaElement>(null)
  const level = useLive((l) => Math.round(l.level * 20) / 20)
  const { phase, text } = s.lips
  const on = phase === 'dictating'
  const ready = s.settings.features.lips && s.models.some((m) => m.kind === 'speech' && m.installed)
  const talk = (v: boolean) => {
    if (v) field.current?.focus()
    if (v !== on) void call('lips.dictate', v)
  }
  const d = s.dictated
  return (
    <div style={{ padding: '12px 0', borderBottom: '1px solid var(--hair)' }}>
      <textarea ref={field} className="field" aria-label="Try it here" placeholder="Try it here" style={{ width: '100%', height: 88, padding: 12, resize: 'vertical' }} />
      <div className="row" style={{ marginTop: 8 }}>
        <button className="btn" disabled={!ready} onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); talk(true) }} onPointerUp={() => talk(false)}>{on ? 'Let go when done' : 'Hold to talk'}</button>
        <div className="level" role="meter" aria-label="Microphone level" aria-valuenow={level} aria-valuemin={0} aria-valuemax={1}><i style={{ transform: `scaleX(${on ? level : 0})` }} /></div>
        <small className="grow" role="status">{!s.settings.features.lips ? 'Turn on Silent Speech first.' : !ready ? 'Download the model first.' : on ? 'Listening' : phase === 'transcribing' ? 'Writing' : phase === 'result' && text !== 'Typed' ? text : d ? `${d.seconds.toFixed(1)} s of speech, text after ${(d.ms / 1000).toFixed(1)} s` : ''}</small>
      </div>
    </div>
  )
}

export function Mouthing() {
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
      <p className="dim" style={{ marginTop: 8 }}>{s.camera === 'on' ? 'Hold the button, mouth it without a sound, let go.' : 'Waiting for the camera.'}{t.queue.length > 0 && ` ${t.queue.length} more after this one.`}</p>
      <DotField figure={steps} width={180} height={40} pitch={18} radius={4} label={`${t.take} of ${TAKES} takes`} style={{ marginTop: 16 }} />
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn tall" onClick={() => void call('lips.stopTraining')}>Stop</button>
        <button className="btn tall main" autoFocus style={{ minWidth: 180 }} onPointerDown={() => take(true)} onPointerUp={() => take(false)} onPointerLeave={() => take(false)}
          onKeyDown={(e) => e.key === ' ' && !e.repeat && take(true)} onKeyUp={(e) => e.key === ' ' && take(false)}>{on ? 'Let go when done' : 'Hold to record'}</button>
      </div>
    </div>
  )
}
