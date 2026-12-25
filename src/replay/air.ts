import { AirEngine, type AirConfig, type AirEvent } from '../engine/hand'
import { synthHand } from '../engine/synth'
import type { VisionFrame } from '../shared/signals'

export type Timed = { t: number; what: string }
/** `on` keeps hand control switched on, so a gesture is judged by itself and not by the palm before it. */
export function runAir(frames: VisionFrame[], cfg: AirConfig, on: boolean): Timed[] {
  const air = new AirEngine(cfg)
  const out: Timed[] = []
  const add = (t: number, events: AirEvent[]) => {
    for (const e of events) if (e.type === 'gesture') out.push({ t, what: e.id })
      else if (e.type === 'own') out.push({ t, what: e.id })
      else if (e.type === 'engage') out.push({ t, what: 'engage' })
  }
  let frozen = false
  let last = 0
  for (const f of frames) {
    if (last) for (let t = last + 8; t < f.t; t += 8) add(t, air.tick(t))
    last = f.t
    const p = f.hands?.[0]?.points[9]
    if (on && !air.state.engaged && p) {
      const palm = synthHand({ pose: 'palm', x: p[0], y: p[1] })
      // It is gone long enough before the first real hand not to look like a movement.
      for (let t = f.t - cfg.engageMs - 200; t < f.t - 60; t += 30) air.frame({ t, latency: 0, fps: 30, light: 0.5, hands: [{ score: 1, right: true, points: palm }] }, t)
    }
    add(f.t, air.frame(f, f.t))
    if (air.state.frozen && !frozen) out.push({ t: f.t, what: 'fist' })
    frozen = air.state.frozen
  }
  return out
}
