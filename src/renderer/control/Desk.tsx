import { useRef, useState } from 'react'
import type { SurfaceView } from '../../shared/state'
import type { Rect } from '../../shared/signals'
import { useLive } from '../store'

const WIDTH = 680
const HEIGHT = 300

/** The desk from above: displays where Windows has them, devices where they were put. The dot shows live what is looked at. */
export function Desk({ surfaces, picked, onPick, onMove }: { surfaces: SurfaceView[]; picked: string | null; onPick: (id: string) => void; onMove: (id: string, x: number, y: number) => void }) {
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null)
  const from = useRef({ px: 0, py: 0, x: 0, y: 0 })
  const spot = useLive((l) => (l.spot ? `${l.spot.id}|${l.spot.x.toFixed(2)}|${l.spot.y.toFixed(2)}` : ''))
  const [on, sx, sy] = spot.split('|')
  const left = Math.min(...surfaces.map((s) => s.rect.x))
  const top = Math.min(...surfaces.map((s) => s.rect.y))
  const wide = Math.max(...surfaces.map((s) => s.rect.x + s.rect.width)) - left
  const high = Math.max(...surfaces.map((s) => s.rect.y + s.rect.height)) - top
  const k = Math.min((WIDTH - 48) / wide, (HEIGHT - 48) / high)
  const place = (r: Rect) => ({ left: (WIDTH - wide * k) / 2 + (r.x - left) * k, top: (HEIGHT - high * k) / 2 + (r.y - top) * k, width: r.width * k, height: r.height * k })
  return (
    <div className="desk" role="group" aria-label="Your desk">
      {surfaces.map((s) => {
        const at = drag?.id === s.id ? { ...s.rect, x: drag.x, y: drag.y } : s.rect
        const free = s.kind !== 'display'
        return (
          <button key={s.id} className={s.kind} style={place(at)} aria-pressed={picked === s.id} data-ready={s.errorCm !== null} onClick={() => onPick(s.id)}
            title={free ? 'Drag it to where it lies, or use the arrow keys' : undefined}
            onKeyDown={(e) => {
              const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]
              if (free && d) onMove(s.id, s.rect.x + d[0] * 60, s.rect.y + d[1] * 60)
            }}
            onPointerDown={(e) => {
              if (!free) return
              e.currentTarget.setPointerCapture(e.pointerId)
              from.current = { px: e.clientX, py: e.clientY, x: s.rect.x, y: s.rect.y }
              setDrag({ id: s.id, x: s.rect.x, y: s.rect.y })
            }}
            onPointerMove={(e) => drag?.id === s.id && setDrag({ id: s.id, x: from.current.x + (e.clientX - from.current.px) / k, y: from.current.y + (e.clientY - from.current.py) / k })}
            onPointerUp={() => {
              if (!drag) return
              if (drag.x !== s.rect.x || drag.y !== s.rect.y) onMove(s.id, Math.round(drag.x), Math.round(drag.y))
              setDrag(null)
            }}>
            <span>{s.name}<small>{s.errorCm === null ? 'Not set up' : `± ${s.errorCm.toFixed(1)} cm`}</small></span>
            {on === s.id && <i style={{ left: `${Number(sx) * 100}%`, top: `${Number(sy) * 100}%` }} />}
          </button>
        )
      })}
    </div>
  )
}
