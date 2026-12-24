import type { Pt } from '../ui/dots'
import type { Figure } from '../ui/DotField'
import { eye, hand, lips, ring, shield, wave } from '../ui/shapes'

/** Figures of the pill, in pixels around the top centre of the screen edge. */
export const STRIP = { width: 760, height: 72 }
export type Look = 'idle' | 'shield' | 'checking' | 'eye' | 'hand' | 'frozen' | 'wave' | 'lips' | 'dictating' | 'writing' | 'alert' | 'plain'

const place = (pts: Pt[], x: number, y: number, pitch: number, r = pitch * 0.4): Pt[] => pts.map((p) => ({ ...p, x: x + p.x * pitch, y: y - STRIP.height / 2 + p.y * pitch, r: r * (p.r ?? 1) }))
const ALERT: Pt[] = [{ x: 0, y: 0, c: 1 }, ...Array.from({ length: 6 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 3) * 1.15, y: Math.sin((i * Math.PI) / 3) * 1.15, c: 1 }))]

/** `x` and `y` say where the sign sits; `cam` is the camera light, on whenever the camera is. */
export function figure(look: Look, x: number, y: number, cam: { on: boolean; x: number; y: number }, pitch = 2.1): Figure {
  const light: Pt[] = place([{ x: 0, y: 0, a: cam.on ? 1 : 0 }], cam.x, cam.y, 1, 1.7)
  const key = `${look}`
  const still = (pts: Pt[]): Figure => ({ key, points: () => [...place(pts, x, y, pitch), ...light] })
  switch (look) {
    case 'idle': return { key, points: () => light }
    case 'plain': return { key, points: () => light }
    case 'shield': return still(shield())
    case 'alert': return { key, points: () => [...place(ALERT, x, y, 2.2, 1.7), ...light] }
    case 'checking': {
      let start = 0
      // Keeps the key of the shield: only the light moves, not the dots.
      return {
        key: 'shield', live: true,
        points: (t) => {
          start ||= t
          const band = -9 + (((t - start) / 1400) % 1.6) * 18
          return [...place(shield().map((p) => ({ ...p, a: 0.3 + 0.7 * Math.exp(-(((p.x - band) / 2.2) ** 2)) })), x, y, pitch), ...light]
        }
      }
    }
    case 'eye': return { key, live: true, points: (_t, l) => [...place(eye(l.look ?? undefined), x, y, pitch), ...light] }
    case 'hand': return { key, live: true, points: (_t, l) => [...place(hand(l.pinch), x, y, pitch), ...light] }
    case 'frozen': return { key: 'hand', points: () => [...place(hand(1).map((p) => ({ ...p, a: 0.45 })), x, y, pitch), ...light] }
    case 'lips': return { key, live: true, points: (_t, l) => [...place(lips(l.mouth), x, y, pitch), ...light] }
    case 'wave': return { key, live: true, points: (t, l) => [...place(wave(0.12 + l.mouth, t, 25), x, y, 4, 1.1), ...light] }
    case 'dictating': return { key, live: true, points: (t, l) => [...place(wave(l.level, t, 25), x, y, 4, 1.1), ...place([{ x: 0, y: 0, c: 1 }], cam.x, cam.y, 1, 2)] }
    case 'writing': return { key, live: true, points: (t) => [...place(ring(t, 16, 4), x, y, pitch), ...light] }
  }
}
