import { useMemo, useState } from 'react'
import type { MinuteDot } from '../../shared/state'
import { DotField, type Figure } from '../ui/DotField'

const MAX = 120
const rank = { d: 3, a: 2, u: 1, f: 0 }

/** Long sessions share a dot between minutes; the least focused minute decides its colour. */
export function bucket(minutes: MinuteDot[]): { dot: MinuteDot; from: number; to: number }[] {
  const size = Math.ceil(minutes.length / MAX) || 1
  const out = []
  for (let i = 0; i < minutes.length; i += size) {
    const part = minutes.slice(i, i + size)
    out.push({ dot: part.reduce((a, b) => (rank[b.s] > rank[a.s] ? b : a)), from: i + 1, to: i + part.length })
  }
  return out
}

export function Timeline({ minutes, width }: { minutes: MinuteDot[]; width: number }) {
  const [at, setAt] = useState<number | null>(null)
  const dots = useMemo(() => bucket(minutes), [minutes])
  const gap = Math.min(14, (width - 4) / Math.max(1, dots.length))
  const r = Math.min(4.5, gap * 0.36)
  const x = (i: number) => r + i * gap
  const figure = useMemo<Figure>(() => ({
    key: `minutes:${dots.length}`,
    points: () => dots.map(({ dot }, i) => ({ x: x(i) - width / 2, y: 0, r: r * (i === at ? 1.3 : 1), a: dot.s === 'f' || dot.s === 'd' ? 1 : 0.32, c: dot.s === 'd' ? 1 : 0 }))
  }), [dots, at, width]) // eslint-disable-line react-hooks/exhaustive-deps
  const hit = at === null ? null : dots[at]
  const text = hit && `${hit.from === hit.to ? `Minute ${hit.from}` : `Minutes ${hit.from} to ${hit.to}`}: ${hit.dot.reason || { f: 'Focused', d: 'Off goal', a: 'Away', u: 'Not clear' }[hit.dot.s]}`
  return (
    <div style={{ marginTop: 28 }}>
      <div onMouseMove={(e) => { const i = Math.floor(e.nativeEvent.offsetX / gap); setAt(dots[i] ? i : null) }} onMouseLeave={() => setAt(null)}>
        <DotField figure={figure} width={width} height={32} pitch={1} radius={1} label={`${minutes.filter((m) => m.s === 'f').length} of ${minutes.length} minutes focused`} />
      </div>
      <small style={{ display: 'block', height: 16, marginTop: 8 }}>{text ?? (minutes.length ? `${minutes.length} minutes` : 'Less than a minute')}</small>
    </div>
  )
}
