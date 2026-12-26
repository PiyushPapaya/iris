import { create } from 'zustand'
import type { Live, UiState } from '../shared/state'

interface App { ui: UiState | null; reducedMotion: boolean }
const store = create<App>(() => ({ ui: null, reducedMotion: false }))
export const useApp = store

const empty: Live = { gaze: null, look: null, zone: null, spot: null, room: { place: null, thing: null, phone: false }, pinch: 0, hand: { present: false, engageProgress: 0 }, mouth: 0, level: 0, face: null, phone: null, phoneLike: false, inHand: null, headDown: null, thumb: false, habit: null, things: [], around: [], held: null, body: { slouch: null, lean: null, reach: null }, fps: 0, latency: 0, light: 0.5, signalConfidence: { face: 0, hands: 0, phone: 0 } }
const liveStore = create<{ live: Live }>(() => ({ live: empty }))
export const live = () => liveStore.getState().live
/** For readouts. Glyphs read `live()` inside their own animation frame instead. */
export const useLive = <T>(pick: (l: Live) => T): T => liveStore((s) => pick(s.live))

/** The whole UI state. Only rendered once it has arrived. */
export const useUi = (): UiState => store((s) => s.ui!)

export const call = window.iris.call
export const set = (path: string, value: unknown) => void call('settings.set', { path, value })

export async function connect(): Promise<void> {
  const take = (ui: UiState) => {
    document.documentElement.classList.toggle('still', ui.reducedMotion)
    store.setState({ ui, reducedMotion: ui.reducedMotion })
  }
  window.iris.on('state', take)
  window.iris.on('live', (l: Live) => liveStore.setState({ live: l }))
  take((await call('state.get')) as UiState)
}

/** Milliseconds as a running clock. */
export const clock = (ms: number): string => {
  const t = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const sec = String(t % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${String(m).padStart(2, '0')}:${sec}`
}
export const span = (s: number): string => {
  const m = Math.round(s / 60)
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : s > 0 && m === 0 ? `${Math.round(s)} s` : `${m} min`
}
