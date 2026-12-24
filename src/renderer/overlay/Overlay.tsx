import { useEffect, useRef, useState } from 'react'
import type { CursorView, OverlayView } from '../../shared/state'
import { DotField } from '../ui/DotField'
import { Tracker } from './Tracker'

const NONE: OverlayView = { dim: 0, hole: null, frame: null, wheel: null }
const RADIUS = 92

/** The click-through layer of one display: dimming, the frame around the looked-at window, the hand cursor. */
export function Overlay() {
  const [v, setV] = useState(NONE)
  const hole = useRef({ x: innerWidth / 2, y: innerHeight / 2, width: 0, height: 0 })
  useEffect(() => window.iris.on('overlay', setV), [])
  if (v.hole) hole.current = v.hole
  const h = hole.current
  const around = v.hole !== null
  return (
    <div className="overlay">
      <div className="hole" style={{ left: h.x, top: h.y, width: h.width, height: h.height, boxShadow: `0 0 0 9999px rgba(0,0,0,${around ? v.dim : 0})` }} />
      <div style={{ position: 'absolute', inset: 0, background: '#000', opacity: around ? 0 : v.dim, transition: 'opacity 500ms ease' }} />
      {v.frame && <div className="frame" style={{ left: v.frame.x, top: v.frame.y, width: v.frame.width, height: v.frame.height }} />}
      {v.wheel && <Wheel w={v.wheel} />}
      <Tracker />
      <Cursor />
    </div>
  )
}

function Cursor() {
  const [seen, setSeen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const ring = useRef<HTMLElement>(null)
  const pulse = useRef<HTMLElement>(null)
  const clicks = useRef<number | null>(null)
  useEffect(() => window.iris.on('cursor', (c: CursorView | null) => {
    setSeen(c !== null)
    if (!c || !box.current) return
    // Written straight to the element: this runs up to 120 times a second.
    box.current.style.transform = `translate3d(${c.x}px,${c.y}px,0)`
    ring.current!.style.transform = `scale(${1 - c.pinch * 0.5})`
    ring.current!.style.opacity = c.frozen ? '0.4' : '0.95'
    if (clicks.current !== null && c.clicks !== clicks.current) pulse.current!.animate([{ transform: 'scale(.5)', opacity: 0.9 }, { transform: 'scale(1.5)', opacity: 0 }], { duration: 280, easing: 'cubic-bezier(0.23,1,0.32,1)' })
    clicks.current = c.clicks
  }), [])
  return <div ref={box} className="cursor" style={{ opacity: seen ? 1 : 0, transition: 'opacity 120ms ease' }}><i ref={ring} /><b ref={pulse} /></div>
}

/** Six actions around the hand. */
function Wheel({ w }: { w: NonNullable<OverlayView['wheel']> }) {
  const at = (i: number) => ((i * 60 - 90) * Math.PI) / 180
  const [figure, setFigure] = useState(() => ({ key: 'wheel', points: () => [{ x: 0, y: 0 }] as { x: number; y: number; r?: number; a?: number }[] }))
  useEffect(() => setFigure({
    key: 'wheel',
    points: () => w.items.flatMap((_, i) => Array.from({ length: 7 }, (_x, k) => {
      const a = at(i) + ((k - 3) * 7 * Math.PI) / 180
      const r = i === w.index ? 48 : 40
      return { x: Math.cos(a) * r, y: Math.sin(a) * r, r: i === w.index ? 2.4 : 1.5, a: i === w.index ? 1 : 0.5 }
    }))
  }), [w.index, w.items])
  return (
    <div style={{ position: 'absolute', left: w.x, top: w.y }}>
      <div className="glass" style={{ position: 'absolute', left: -150, top: -150, width: 300, height: 300, borderRadius: 150 }} />
      <DotField figure={figure} width={120} height={120} pitch={1} radius={1} style={{ position: 'absolute', left: -60, top: -60 }} />
      {w.items.map((item, i) => (
        <span key={item.id} style={{ position: 'absolute', left: Math.cos(at(i)) * RADIUS, top: Math.sin(at(i)) * (RADIUS + 14), width: 92, transform: 'translate(-50%,-50%)', textAlign: 'center', fontSize: 12, lineHeight: '15px', opacity: i === w.index ? 1 : 0.6 }}>{item.label}</span>
      ))}
    </div>
  )
}
