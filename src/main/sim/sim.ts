import { arrangement, buildSurface, type GazeProfile, type Surface } from '../../engine/gaze'
import { prepare } from '../../engine/lips'
import { gazeFeatures, lipFrames, synthFace, synthHand, type HandPose } from '../../engine/synth'
import { LENS, rayFor, type V3 } from '../../engine/room'
import { DEFAULT_COMMANDS } from '../../shared/settings'
import type { Body, CameraStatus, Rect, ThingKind, Verdict, VisionFrame } from '../../shared/signals'
import { displayId } from '../gaze/controller'
import type { WindowInfo } from '../guard/rules'
import type { ScreenJudge, Shot } from '../judge/judge'
import type { DisplayMap } from '../win32/coords'

/** Scripted signals for a machine without a usable camera. They enter where the real ones do. */
export interface SimInput {
  hand: 'none' | HandPose['pose']
  pinch: 'none' | 'index' | 'middle' | 'pinky'
  handX: number
  handY: number
  second: boolean
  secondX: number
  face: boolean
  gazeX: number
  gazeY: number
  /** What is looked at in the room, as "x,y,z" in centimetres from the camera, and where the head is. Empty: no line of sight. */
  aim: string
  headX: number
  /** How far the brows are up, the mouth is open and the lids are closed, 0 to 1. */
  brows: number
  jaw: number
  lids: number
  light: number
  phone: boolean
  /** The thumb scrolls. */
  scroll: boolean
  /** Something else in the hand. */
  held: ThingKind | 'none'
  camera: CameraStatus
  mouth: string
  app: string
  beside: string
  verdict: Verdict['onGoal']
  idle: boolean
}
export const SIM_START: SimInput = {
  hand: 'none', pinch: 'none', handX: 0.8, handY: 0.6, second: false, secondX: 1.3, face: true, gazeX: 0.5, gazeY: 0.5, aim: '', headX: 0, brows: 0, jaw: 0, lids: 0, light: 0.5, phone: false, scroll: false, held: 'none',
  camera: 'on', mouth: '', app: 'sheet', beside: 'none', verdict: 'yes', idle: false
}

const APPS: Record<string, [process: string, title: string]> = {
  sheet: ['sumatrapdf.exe', 'Blatt08.pdf - SumatraPDF'],
  notes: ['onenote.exe', 'Analysis 1 – Notes - OneNote'],
  browser: ['zen.exe', 'Convergence of series - Mathematics Stack Exchange — Zen Browser'],
  lecture: ['zen.exe', 'Series, Analysis 1, Lecture 12 - YouTube — Zen Browser'],
  instagram: ['zen.exe', 'Instagram — Zen Browser'],
  code: ['code.exe', 'Pill.tsx - portfolio-site - Visual Studio Code'],
  steam: ['steam.exe', 'Steam'],
  private: ['zen.exe', 'New page — Zen Browser Private Browsing']
}
export const SIM_APPS = Object.keys(APPS)

const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646

export class Simulator implements ScreenJudge {
  input: SimInput = { ...SIM_START }
  private readonly random = rng(20)
  private mouth: number[][] = []
  private hwndOf = (app: string) => SIM_APPS.indexOf(app) + 101
  private minimized = new Set<number>()
  private script: { at: number; run: () => void }[] = []

  constructor(private readonly screen: () => { physical: Rect; dip: Rect }) {}

  set(key: string, value: unknown): void {
    if (!(key in this.input)) return
    const k = key as keyof SimInput
    if (typeof value !== typeof SIM_START[k]) return
    Object.assign(this.input, { [k]: value })
    if (k === 'mouth' && value) this.mouth = lipFrames(String(value), this.random)
    if (k === 'app') this.minimized.delete(this.hwndOf(String(value)))
  }

  // ScreenJudge
  ready = () => true
  judge = async (): Promise<{ verdict: Verdict; ms: number }> => {
    await new Promise((r) => setTimeout(r, 600))
    const v = this.input.verdict
    return { verdict: { activity: 'Simulated screen', onGoal: v, confidence: v === 'unsure' ? 0.3 : 0.9, reason: v === 'yes' ? 'Fits the goal' : v === 'no' ? 'Different subject' : 'Hard to tell' }, ms: 600 }
  }
  /** Fixed answers: a lecture fits, and the check-in invents a number, which must never be shown. */
  say = async (_system: string, prompt: string): Promise<string> => (prompt.includes('VIDEO TITLE') ? `{"answer": "${prompt.includes('Lecture') ? 'yes' : 'no'}"}` : '999 minutes without a detour. How is it going?')
  capture = async (): Promise<{ shots: Shot[]; hash: Uint8Array }> => ({
    shots: [{ data: new Uint8Array(64).fill(120), width: 4, height: 4 }],
    hash: Uint8Array.from({ length: 256 }, (_, i) => (this.input.idle ? 0 : (i * 7 + this.hwndOf(this.input.app) * 13 + Math.floor(Date.now() / 1000)) % 3 === 0 ? 1 : 0))
  })

  windows(): WindowInfo[] {
    const s = this.screen().physical
    const w = (app: string, state: WindowInfo['state'], x: number, width: number): WindowInfo => {
      const [process, title] = APPS[app]!
      const hwnd = this.hwndOf(app)
      const min = this.minimized.has(hwnd)
      return { hwnd, pid: hwnd, process, path: `C:\\${process}`, title, state: min ? 'minimized' : state, visible: min ? 0 : 1, maximized: false, rect: { x: s.x + x * s.width, y: s.y + 0.1 * s.height, width: width * s.width, height: 0.78 * s.height } }
    }
    const list = [w(this.input.app, 'front', 0.04, 0.5)]
    const other = this.input.beside !== 'none' ? this.input.beside : this.input.app === 'notes' ? 'sheet' : 'notes'
    if (other !== this.input.app) list.push(w(other, 'visible', 0.56, 0.4))
    return list
  }
  minimize(hwnd: number): void {
    this.minimized.add(hwnd)
    if (this.hwndOf(this.input.app) === hwnd) this.input.app = 'sheet'
    if (this.hwndOf(this.input.beside) === hwnd) this.input.beside = 'none'
  }
  focus(hwnd: number): void {
    const app = SIM_APPS[hwnd - 101]
    if (app) this.set('app', app)
  }

  frame(now: number): VisionFrame {
    const i = this.input
    for (const s of this.script.filter((x) => x.at <= now)) s.run()
    this.script = this.script.filter((x) => x.at > now)
    const jitter = () => (this.random() - 0.5) * 0.0015
    const hand = (pose: HandPose['pose'], x: number) => ({
      score: 0.95, right: true,
      points: synthHand({ pose, x: x + jitter(), y: i.handY + jitter(), ...(i.pinch === 'none' ? {} : { pinch: i.pinch }) })
    })
    const first = hand(i.hand === 'none' ? 'fist' : i.hand, i.handX)
    if (i.scroll) first.points[4]![1] -= Math.max(0, Math.sin(now / 250)) * 0.06
    const lips = this.mouth.shift() ?? new Array<number>(30).fill(0)
    const face = i.face ? synthFace({ gaze: gazeFeatures(i.gazeX, i.gazeY, this.random), lips, jawOpen: Math.min(1, Math.max(i.jaw, Math.abs(lips[21] ?? 0) * 3)), signs: { brows: [0.05 + i.brows, 0.08 + i.brows, 0.08 + i.brows], lids: [0.1 + i.lids, 0.1 + i.lids], smile: 0.02, up: 0.05 } }) : null
    return {
      t: now, latency: 12, fps: 30, light: i.light, face,
      ...(face && i.aim ? { sight: { at: Date.now(), face: this.aimed(face) } } : {}),
      hands: i.hand === 'none' ? [] : [first, ...(i.second ? [hand(i.hand, i.secondX)] : [])],
      phone: { visible: i.phone, confidence: i.phone ? 0.8 : 0.05 },
      ...(i.face ? { body: [[0.62, 0.72, 1], [1.16, 0.72, 1], [0.56, 0.98, 0.9], [1.22, 0.98, 0.9], [0.6, 1.2, 0.1], i.hand === 'none' ? [1.2, 1.2, 0.1] : [i.handX, i.handY + 0.1, 0.9], [0.74, 1.4, 0], [1.04, 1.4, 0]] as Body } : { body: null }),
      around: i.idle ? [] : [{ name: 'chair', score: 0.6, box: [0.1, 0.5, 0.3, 0.4] }],
      things: i.held === 'none' ? [] : [{ kind: i.held, score: 0.7, held: true, box: [0.6, 0.6, 0.15, 0.25] }]
    }
  }

  private aimed(face: ReturnType<typeof synthFace>): ReturnType<typeof synthFace> {
    const h: V3 = [this.input.headX, 0, -60]
    const { side, up } = rayFor(h, this.input.aim.split(',').map(Number) as V3)
    const n = () => (this.random() - 0.5) * 3
    return { ...face, gaze: face.gaze.map((v, k) => (k === 13 ? 1 - 60 / LENS / 50 : v)), ray: [side + n(), up + n(), -h[0] * 0.3, 0, 0, 0] }
  }
  /** Where simulated eyes go for a place on a surface, in shares of the main display. */
  look(dip: Rect, kind: Surface['kind'], at: { x: number; y: number }): Pick<SimInput, 'gazeX' | 'gazeY'> {
    const p = this.screen().dip
    if (kind === 'display') return { gazeX: (dip.x + at.x * dip.width - p.x) / p.width, gazeY: (dip.y + at.y * dip.height - p.y) / p.height }
    const [x, y] = { tablet: [-0.8, 0.9], paper: [0.5, 1.9], phone: [1.8, 1.4] }[kind] as [number, number]
    return { gazeX: x + (at.x - 0.5) * 0.3, gazeY: y + (at.y - 0.5) * 0.3 }
  }
  /** A finished calibration and trained commands, so gaze and lips work from the first second. */
  profile(displays: DisplayMap[], now: number): GazeProfile {
    const surfaces = displays.map((d) => {
      const spot = (x: number, y: number) => {
        const g = this.look(d.dip, 'display', { x, y })
        return { target: { x: d.dip.x + x * d.dip.width, y: d.dip.y + y * d.dip.height }, rows: Array.from({ length: 16 }, () => gazeFeatures(g.gazeX, g.gazeY, this.random)) }
      }
      return buildSurface({ id: displayId(d), kind: 'display', name: 'Simulated display', rect: d.dip, pxPerCm: 50 },
        [0.06, 0.5, 0.94].flatMap((y) => [0.06, 0.5, 0.94].map((x) => spot(x, y))), [spot(0.3, 0.3), spot(0.7, 0.3), spot(0.5, 0.6), spot(0.25, 0.7), spot(0.8, 0.8)])
    })
    return { id: 'sim', name: 'Simulator', createdAt: now, displays: arrangement(displays.map((d) => d.dip)), surfaces }
  }
  templates = () => DEFAULT_COMMANDS.flatMap((c) => Array.from({ length: 8 }, () => ({ command: c.id, frames: prepare(lipFrames(c.id, this.random))! })))

  // Scripts -----------------------------------------------------------------

  private timeline(now: number, steps: [ms: number, change: Partial<SimInput>][]): void {
    this.script = []
    let t = now
    for (const [ms, change] of steps) {
      this.script.push({ at: t, run: () => Object.entries(change).forEach(([k, v]) => this.set(k, v)) })
      t += ms
    }
  }
  private glide(from: Partial<SimInput>, to: Partial<SimInput>, ms: number): [number, Partial<SimInput>][] {
    const n = Math.round(ms / 33)
    return Array.from({ length: n + 1 }, (_, i) => {
      const u = i / n
      const e = u * u * (3 - 2 * u)
      return [33, Object.fromEntries(Object.keys(to).map((k) => [k, (from[k as keyof SimInput] as number) + ((to[k as keyof SimInput] as number) - (from[k as keyof SimInput] as number)) * e]))]
    })
  }

  run(name: string, now: number): boolean {
    const point = { hand: 'point' as const, pinch: 'none' as const }
    const engage: [number, Partial<SimInput>][] = [[300, { ...point, handX: 0.8, handY: 0.6 }]]
    const scripts: Record<string, [number, Partial<SimInput>][]> = {
      click: [...engage, ...this.glide({ handX: 0.8 }, { handX: 0.95 }, 500), [150, { pinch: 'index' }], [400, { pinch: 'none' }]],
      doubleClick: [...engage, [120, { pinch: 'index' }], [120, { pinch: 'none' }], [120, { pinch: 'index' }], [300, { pinch: 'none' }]],
      drag: [...engage, [200, { pinch: 'index' }], ...this.glide({ handX: 0.8, handY: 0.6 }, { handX: 1.0, handY: 0.5 }, 900), [300, { pinch: 'none' }]],
      rightClick: [...engage, [200, { pinch: 'middle' }], [300, { pinch: 'none' }]],
      scroll: [...engage, [100, { hand: 'two' }], ...this.glide({ handY: 0.7 }, { handY: 0.45 }, 600), [900, point]],
      swipe: [...engage, [900, { hand: 'palm', handX: 1.2 }], ...this.glide({ handX: 1.2 }, { handX: 0.8 }, 260), [400, {}], [200, point]],
      swipeUp: [...engage, [900, { hand: 'palm', handY: 0.7 }], ...this.glide({ handY: 0.7 }, { handY: 0.35 }, 260), [400, {}], [200, point]],
      wheel: [...engage, [200, { pinch: 'pinky' }], ...this.glide({ handX: 0.8 }, { handX: 0.88 }, 500), [900, {}], [300, { pinch: 'none' }]],
      zoom: [...engage, [200, { second: true, secondX: 1.1 }], [200, { pinch: 'index' }], ...this.glide({ secondX: 1.1 }, { secondX: 1.4 }, 700), [300, { pinch: 'none' }], [100, { second: false }]],
      dropHand: [...engage, [500, { pinch: 'index' }], [100, { hand: 'none', pinch: 'none' }]],
      browsUp: [[300, {}], [900, { brows: 0.7 }], [600, { brows: 0 }]],
      mouthOpen: [[300, {}], [1200, { jaw: 0.7 }], [600, { jaw: 0 }]],
      lookAside: [...this.glide({ gazeX: 0.3 }, { gazeX: 0.78 }, 300), [1500, {}]],
      paper: [[8000, { gazeX: 0.5, gazeY: 1.9, idle: true }], [100, { gazeY: 0.5, idle: false }]],
      phone: [[30_000, { phone: true, gazeX: 1.8, gazeY: 1.4, idle: true }], [100, { phone: false, gazeX: 0.5, gazeY: 0.5, idle: false }]],
      reset: [[0, SIM_START]]
    }
    const s = scripts[name]
    if (s) this.timeline(now, s)
    return s !== undefined
  }
}
