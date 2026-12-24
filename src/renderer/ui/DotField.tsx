import { useEffect, useRef, type CSSProperties } from 'react'
import { live, useApp } from '../store'
import { Dots, type Pt } from './dots'
import type { Live } from '../../shared/state'

export interface Figure {
  /** Same key: the dots stay with their places. New key: they travel to the new figure. */
  key: string
  points: (t: number, live: Live) => Pt[]
  /** True while the figure changes by itself. Still figures cost nothing. */
  live?: boolean
}

interface Props { figure: Figure; width: number; height: number; /** Distance between dots in px. */ pitch: number; radius?: number; className?: string; style?: CSSProperties; label?: string }

export function DotField({ figure, width, height, pitch, radius = pitch * 0.36, className, style, label }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const dots = useRef(new Dots())
  const still = useApp((s) => s.reducedMotion)
  useEffect(() => {
    const el = canvas.current!
    const dpr = window.devicePixelRatio
    el.width = Math.round(width * dpr)
    el.height = Math.round(height * dpr)
    const g = el.getContext('2d')!
    let id = 0
    let last = performance.now()
    const frame = (t: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000))
      last = t
      dots.current.aim(figure.key, figure.points(t, live()))
      dots.current.step(dt, still)
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.clearRect(0, 0, width, height)
      dots.current.draw(g, width / 2, height / 2, pitch, radius)
      if (dots.current.moving || figure.live) id = requestAnimationFrame(frame)
    }
    id = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(id)
  }, [figure, width, height, pitch, radius, still])
  return <canvas ref={canvas} className={className} style={{ width, height, ...style }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />
}
