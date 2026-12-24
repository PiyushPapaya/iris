import type { ReactNode } from 'react'

export function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return <button className="switch" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}><i /></button>
}

export function Segment<T extends string | number>({ value, options, onChange, label }: { value: T | null; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}
    </div>
  )
}

/** One setting: its name, one plain line about it, and the control. */
export function Setting({ name, about, children }: { name: string; about?: ReactNode; children?: ReactNode }) {
  return (
    <div className="set">
      <div>{name}{about && <small>{about}</small>}</div>
      {children}
    </div>
  )
}

export function Slider({ value, min, max, step, format, label, onChange }: { value: number; min: number; max: number; step: number; format: (v: number) => string; label: string; onChange: (v: number) => void }) {
  return (
    <div className="row">
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} style={{ '--at': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} onChange={(e) => onChange(Number(e.target.value))} />
      <output>{format(value)}</output>
    </div>
  )
}

export function Select<T extends string>({ value, options, label, onChange, width }: { value: T; options: [T, string][]; label: string; onChange: (v: T) => void; width?: number }) {
  return (
    <select className="field" aria-label={label} value={value} style={{ width }} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
  )
}
