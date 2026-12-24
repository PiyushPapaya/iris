import { useEffect, useRef, useState } from 'react'

/** The live eye tracker: a point for the best guess, and a ring as wide as the usual error. */
export function Tracker() {
  const [seen, setSeen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => window.iris.on('marker', (m: { x: number; y: number; r: number } | null) => {
    setSeen(m !== null)
    if (!m || !box.current) return
    const s = box.current.style
    s.transform = `translate3d(${m.x}px,${m.y}px,0) translate(-50%,-50%)`
    s.width = s.height = `${m.r * 2}px`
  }), [])
  return <div ref={box} className="tracker" style={{ opacity: seen ? 1 : 0 }}><i /></div>
}
