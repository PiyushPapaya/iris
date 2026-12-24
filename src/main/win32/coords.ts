import type { Point, Rect } from '../../shared/signals'

/**
 * The one place where Win32 physical pixels and Electron's scaled pixels (DIP) meet.
 * Every display has its own scale, so a point is converted by the display it lies on.
 */
export interface DisplayMap { id: number; dip: Rect; physical: Rect; scale: number }

const distance = (r: Rect, p: Point) => Math.hypot(Math.max(r.x - p.x, 0, p.x - (r.x + r.width - 1)), Math.max(r.y - p.y, 0, p.y - (r.y + r.height - 1)))

export function displayAt(maps: DisplayMap[], p: Point, space: 'dip' | 'physical'): DisplayMap {
  return maps.reduce((a, b) => (distance(b[space], p) < distance(a[space], p) ? b : a))
}

export function toDip(maps: DisplayMap[], p: Point): Point {
  const d = displayAt(maps, p, 'physical')
  return { x: d.dip.x + (p.x - d.physical.x) / d.scale, y: d.dip.y + (p.y - d.physical.y) / d.scale }
}
export function toPhysical(maps: DisplayMap[], p: Point): Point {
  const d = displayAt(maps, p, 'dip')
  return { x: Math.round(d.physical.x + (p.x - d.dip.x) * d.scale), y: Math.round(d.physical.y + (p.y - d.dip.y) * d.scale) }
}

/** A window belongs to the display that holds its centre, like Windows itself decides it. */
export function rectToDip(maps: DisplayMap[], r: Rect): Rect {
  const d = displayAt(maps, { x: r.x + r.width / 2, y: r.y + r.height / 2 }, 'physical')
  return { x: d.dip.x + (r.x - d.physical.x) / d.scale, y: d.dip.y + (r.y - d.physical.y) / d.scale, width: r.width / d.scale, height: r.height / d.scale }
}

export function clampToDisplays(maps: DisplayMap[], p: Point): Point {
  const d = displayAt(maps, p, 'physical').physical
  return { x: Math.min(d.x + d.width - 1, Math.max(d.x, p.x)), y: Math.min(d.y + d.height - 1, Math.max(d.y, p.y)) }
}
