import { useMemo } from 'react'
import type { FeatureId } from '../../shared/settings'
import { DotField, type Figure } from './DotField'
import { eye, hand, lips, shield } from './shapes'

/** Width of each sign in dots, to line up left edges. */
export const CELLS = { guard: 9, air: 10.6, gaze: 15, lips: 13 }
const DRAW = { guard: shield, air: () => hand(0), gaze: () => eye(), lips: () => lips(0) }

/** The sign of a feature. Switched off, it stays but steps back. */
export function Glyph({ id, pitch, width, height, off, moving }: { id: FeatureId; pitch: number; width: number; height: number; off?: boolean; moving?: boolean }) {
  const figure = useMemo<Figure>(() => ({
    key: id, live: moving === true && !off,
    points: (_t, l) => {
      const pts = !moving || off ? DRAW[id]() : id === 'air' ? hand(l.pinch) : id === 'gaze' ? eye(l.look ?? undefined) : id === 'lips' ? lips(l.mouth) : shield()
      return off ? pts.map((p) => ({ ...p, a: 0.35 })) : pts
    }
  }), [id, off, moving])
  return <DotField figure={figure} width={width} height={height} pitch={pitch} />
}
