import { GAZE_FEATURES, hasRay } from './gaze'
import { handSize } from './hand'
import type { HandPoints } from '../shared/signals'
import type { ThingBox } from './things'

/**
 * Where the user looks beside the displays. Everything here is in centimetres from the camera as the user sees it:
 * x to their right, y up, z from them through the display into the room. Far looks are never followed to the plane of the
 * display, only directions in space are compared.
 */
export type V3 = [x: number, y: number, z: number]
export interface Sight { h: V3; d: V3 }
export const ROOM_KINDS = ['window', 'tv', 'sofa', 'door', 'shelf', 'whiteboard', 'other'] as const
export type RoomKind = (typeof ROOM_KINDS)[number]
export interface RoomPlace {
  id: string; kind: RoomKind; name: string
  /** One line of sight for each position of the head. */
  looks: Sight[]
  /** Rough distance from the usual head position in centimetres. Null: only the direction is known. */
  far: number | null
  /** How far off, in degrees, this place is found from a head position that was left out. */
  error: number
}

const DEG = 180 / Math.PI
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V3): V3 => add([0, 0, 0], a, 1 / (Math.hypot(...a) || 1))
const mean = (all: V3[]): V3 => add([0, 0, 0], all.reduce((s, v) => add(s, v), [0, 0, 0] as V3), 1 / all.length)
export const angle = (a: V3, b: V3) => Math.atan2(Math.hypot(...cross(a, b)), dot(a, b)) * DEG

/**
 * MediaPipe takes every camera for one that sees 63 degrees from top to bottom. Laptop cameras see about 43, so everybody
 * sits this many times further away than it says. On 2,975 pictures of 15 people at their laptops it was 1.5.
 */
export const LENS = 1.5
/** The same number for this very camera, from looks at dots whose distance on the display is known. */
export function lensOf(samples: { f: number[]; cm: number }[]): number {
  const rows = samples.filter((s) => hasRay(s.f)).map((s) => ({ side: s.f[GAZE_FEATURES]!, head: s.f[GAZE_FEATURES + 2]!, cm: s.cm }))
  const cms = rows.map((r) => r.cm)
  if (rows.length < 20 || Math.max(...cms) - Math.min(...cms) < 15) return LENS
  const m = (k: 'side' | 'head' | 'cm') => rows.reduce((s, r) => s + r[k], 0) / rows.length
  const [ms, mh, mc] = [m('side'), m('head'), m('cm')]
  let [ss, hh, sh, sc, hc] = [0, 1, 0, 0, 0]
  for (const r of rows) {
    const [a, b, c] = [r.side - ms, r.head - mh, r.cm - mc]
    ss += a * a; hh += b * b; sh += a * b; sc += a * c; hc += b * c
  }
  const slope = (sc * hh - hc * sh) / (ss * hh - sh * sh)
  return Number.isFinite(slope) ? Math.max(1, Math.min(2, slope)) : LENS
}
/** The line of sight in space, from the numbers the engines get. Null without the network that reads it. */
export function sightOf(f: number[], lens = LENS): Sight | null {
  if (!hasRay(f)) return null
  const [side, up, hx, hy] = f.slice(GAZE_FEATURES) as [number, number, number, number]
  const z = 50 - f[13]! * 50
  if (!(z > 10)) return null
  const h: V3 = [-hx / 0.3, hy / 0.3, -z * lens]
  // The network measures from the line between face and camera, so that line is where the angles start.
  const ahead = unit([-h[0], -h[1], -h[2]])
  const right = unit([ahead[2], 0, -ahead[0]])
  const top = cross(ahead, right)
  const [yaw, pitch] = [Math.atan(side / z), Math.atan(up / z)]
  return { h, d: unit(add(add(add([0, 0, 0], ahead, Math.cos(pitch) * Math.cos(yaw)), right, Math.cos(pitch) * Math.sin(yaw)), top, Math.sin(pitch))) }
}
/** The other way round, for the simulator and for tests. */
export function rayFor(h: V3, target: V3, lens = LENS): { side: number; up: number } {
  const ahead = unit([-h[0], -h[1], -h[2]])
  const right = unit([ahead[2], 0, -ahead[0]])
  const d = unit(add(target, h, -1))
  const pitch = Math.asin(dot(d, cross(ahead, right)))
  const z = -h[2] / lens
  return { side: z * Math.tan(Math.atan2(dot(d, right), dot(d, ahead))), up: z * Math.tan(pitch) }
}

/** The middle of many looks, with those left out that are far from it: a blink, a glance back to the display. */
export function middle(rows: Sight[]): { look: Sight; spread: number } | null {
  if (rows.length < 3) return null
  const at = (i: 0 | 1 | 2) => [...rows.map((r) => r.d[i])].sort((a, b) => a - b)[rows.length >> 1]!
  const d = unit([at(0), at(1), at(2)])
  const near = rows.map((r) => ({ r, off: angle(r.d, d) })).sort((a, b) => a.off - b.off).slice(0, Math.max(3, Math.ceil(rows.length * 0.75)))
  return { look: { h: mean(near.map((n) => n.r.h)), d: unit(mean(near.map((n) => n.r.d))) }, spread: near.at(-1)!.off }
}

/** What the network is off by itself from one position of the head to the next, in degrees. */
const NOISE = 2.5
/** Four squared standard deviations: what lies outside does not explain the looks. */
const LIMIT = 4
const NEAR = 40
const FAREST = 600
/** One over the distance, in even steps. The first one stands for "very far away". */
const STEPS = Array.from({ length: 61 }, (_, i) => (i / 60) / NEAR)

const point = (from: V3, u: V3, q: number): V3 => add(from, u, 1 / q)
const toward = (from: V3, u: V3, q: number, h: V3): V3 => (q === 0 ? u : unit(add(point(from, u, q), h, -1)))
/** The best direction from the middle of the heads if the place were 1/q away, and how badly it explains the looks. */
function fit(looks: Sight[], q: number): { from: V3; u: V3; cost: number } {
  const from = mean(looks.map((l) => l.h))
  let u = unit(mean(looks.map((l) => l.d)))
  for (let i = 0; i < 12; i++) u = unit(add(u, mean(looks.map((l) => add(l.d, toward(from, u, q, l.h), -1)))))
  return { from, u, cost: looks.reduce((s, l) => s + (angle(l.d, toward(from, u, q, l.h)) / NOISE) ** 2, 0) }
}
/** Rough distance, and only when the looks from the sides leave little choice. */
export function distance(looks: Sight[]): number | null {
  if (looks.length < 3) return null
  const all = STEPS.map((q) => ({ q, cost: fit(looks, q).cost }))
  const best = all.reduce((a, b) => (b.cost < a.cost ? b : a))
  const could = all.filter((x) => x.cost < best.cost + LIMIT)
  const [low, high] = [could[0]!.q, could.at(-1)!.q]
  return best.q > 0 && best.cost < LIMIT * 2 && low > 1 / FAREST && high / low < 2.2 ? Math.round(1 / best.q) : null
}

const FLOOR = 2.5
const MOST = 9
/** Where this place lies from this head. */
export const seenFrom = (p: Pick<RoomPlace, 'looks' | 'far'>, h: V3): V3 => {
  const { from, u } = fit(p.looks, p.far === null ? 0 : 1 / p.far)
  return toward(from, u, p.far === null ? 0 : 1 / p.far, h)
}
export function buildPlace(base: Pick<RoomPlace, 'id' | 'kind' | 'name'>, looks: Sight[]): RoomPlace {
  const far = distance(looks)
  const off = looks.length < 2 ? [] : looks.map((l) => angle(l.d, seenFrom({ looks: looks.filter((x) => x !== l), far }, l.h)))
  const error = off.length ? Math.sqrt(off.reduce((s, x) => s + x * x, 0) / off.length) : 5
  return { ...base, looks, far, error: Math.round(Math.max(FLOOR, Math.min(MOST, error)) * 10) / 10 }
}

/** A look counts for a place up to this many times its error. */
const REACH = 2
/** The next place has to be clearly worse, or nobody knows. */
const AHEAD = 0.6
export function placeAt(places: RoomPlace[], s: Sight): RoomPlace | null {
  const all = places.map((p) => ({ p, off: angle(s.d, seenFrom(p, s.h)) / p.error })).sort((a, b) => a.off - b.off)
  const [best, next] = all
  return best && best.off <= REACH && (!next || next.off - best.off >= AHEAD) ? best.p : null
}
/** Places that cannot be told apart from where the user sits. */
export function tooClose(places: RoomPlace[]): [RoomPlace, RoomPlace, number][] {
  return places.flatMap((a, i) => places.slice(i + 1).flatMap((b): [RoomPlace, RoomPlace, number][] => {
    const h = mean([...a.looks, ...b.looks].map((l) => l.h))
    const deg = angle(seenFrom(a, h), seenFrom(b, h))
    return deg < Math.max(a.error, b.error) * 1.5 ? [[a, b, Math.round(deg)]] : []
  }))
}

/** Picture heights at which MediaPipe's camera would see a thing as large as it is. */
const FOCAL = 0.5 / Math.tan((31.5 * Math.PI) / 180)
/** From the wrist to the knuckle of the middle finger. */
const PALM_CM = 9.5
/** A place in the picture (mirrored, in picture heights) at a distance from the camera. */
export const inSpace = (x: number, y: number, z: number, aspect = 16 / 9): V3 => [((x - aspect / 2) / FOCAL) * z, ((0.5 - y) / FOCAL) * z, -z]
/** Where a thing in the hand is: the hand that holds it says how far away it is. */
export function heldAt(box: ThingBox, hands: HandPoints[], lens = LENS): { at: V3; size: number } | null {
  const [x, y] = [box[0] + box[2] / 2, box[1] + box[3] / 2]
  const off = (p: HandPoints) => Math.hypot(p[9]![0] - x, p[9]![1] - y)
  const hand = [...hands].sort((a, b) => off(a) - off(b))[0]
  if (!hand || off(hand) > Math.max(box[2], box[3]) + handSize(hand) * 2) return null
  const z = Math.max(12, Math.min(150, (FOCAL * PALM_CM) / handSize(hand)))
  const [x0, y0] = inSpace(x, y, z)
  return { at: [x0, y0, -z * lens], size: (Math.max(box[2], box[3]) / FOCAL) * z }
}
/** The network alone, without places it was taught, is off by this much. */
const RAW_ERROR = 8
export function meets(s: Sight, thing: { at: V3; size: number }, error = RAW_ERROR): boolean {
  const way = add(thing.at, s.h, -1)
  return angle(s.d, way) <= error + Math.atan(thing.size / 2 / Math.hypot(...way)) * DEG
}

/** On battery the line of sight comes three times per second, and two looks are needed. */
const CALM_MS = 800
/** The looks of the last moment, so that one odd picture names nothing. */
export class SightSense {
  private rows: { t: number; s: Sight }[] = []
  reset(): void {
    this.rows = []
  }
  add(s: Sight | null, t: number): Sight | null {
    this.rows = this.rows.filter((r) => t - r.t < CALM_MS)
    if (!s) return this.now(t)
    // The eyes jumped: what was before says nothing about now.
    if (this.rows.length > 0 && angle(this.rows.at(-1)!.s.d, s.d) > 12) this.rows = []
    this.rows.push({ t, s })
    return this.now(t)
  }
  now(t: number): Sight | null {
    const all = this.rows.filter((r) => t - r.t < CALM_MS)
    if (all.length < 2) return null
    return { h: all.at(-1)!.s.h, d: unit(mean(all.map((r) => r.s.d))) }
  }
}
