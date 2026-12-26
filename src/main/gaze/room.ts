import { ownHands } from '../../engine/hand'
import { buildPlace, heldAt, meets, middle, placeAt, seenFrom, SightSense, sightOf, tooClose, type RoomKind, type RoomPlace, type Sight, type V3 } from '../../engine/room'
import { THING_NAMES } from '../../shared/labels'
import type { RoomMap } from '../../shared/recording'
import type { HandPoints, VisionFrame } from '../../shared/signals'
import type { RoomTest, RoomView } from '../../shared/state'
import type { Core } from '../core'
import type { Store } from '../store'
import type { DisplayMap } from '../win32/coords'

/** The eyes need a moment to get from the key to the place. */
const AWAY_MS = 900
/** Three times this makes the five seconds of a place. */
const LOOK_MS = 1700
const FEWEST = 6
/** A slow computer gets up to this many times as long. */
const LONGER = 2.5
/** How far the head has to go to the side, in centimetres. Less says nothing about the distance. */
const LEAN = 8
/** The eyes left the place while it was recorded, in degrees. */
const WANDER = 7
export const PLACES_MOST = 12
const ROUNDS = 10
const IDLE_MS = 180_000
const HELD_MS = 1500
const SIDES = ['middle', 'left', 'right'] as const

interface Run {
  kind: 'place' | 'test'
  base: Pick<RoomPlace, 'id' | 'kind' | 'name'>
  /** What to look at in each round of the test. */
  asked: { id: string; name: string }[]
  index: number
  since: number | null
  rows: Sight[]
  looks: Sight[]
  /** What Iris thought in each picture of this round. */
  said: (string | null)[]
  answers: (string | null)[]
  problem: string | null
  over: boolean
}

/** Learns places in the room and says which one the eyes point at. It never clicks and never counts as work or as a distraction. */
export class RoomController {
  private places: RoomPlace[]
  private tests: RoomTest[]
  private run: Run | null = null
  private touched = 0
  private readonly sense = new SightSense()
  private sight: Sight | null = null
  private hands: { t: number; all: HandPoints[] } = { t: -1e9, all: [] }
  private held: { t: number; name: string; phone: boolean; at: V3; size: number }[] = []

  constructor(
    private readonly core: Core,
    private readonly store: Store,
    private readonly pxPerCm: (d: DisplayMap) => number,
    /** How far this camera sees, from the setup of the displays. */
    private readonly lens: () => number,
    private readonly cue: () => void,
    private readonly random: () => number = Math.random
  ) {
    const saved = store.room()
    this.places = saved.places
    this.tests = saved.tests
    this.publish()
  }

  get busy(): boolean {
    return this.run !== null && !this.run.over
  }
  private save(): void {
    this.store.saveRoom({ places: this.places, tests: this.tests })
    this.publish()
  }
  private publish(): void {
    const r = this.run
    this.core.state.room = {
      places: this.places.map(({ id, kind, name, far, error }) => ({ id, kind, name, far, error })),
      close: tooClose(this.places).map(([a, b, deg]) => ({ ids: [a.id, b.id], names: [a.name, b.name], deg })),
      test: this.tests.at(-1) ?? null,
      run: r && {
        kind: r.kind, name: r.kind === 'place' ? r.base.name : (r.asked[r.index]?.name ?? ''), side: r.kind === 'place' ? (SIDES[r.index] ?? null) : null,
        index: r.index, total: r.kind === 'place' ? SIDES.length : r.asked.length, recording: r.since !== null, problem: r.problem, over: r.over
      }
    } satisfies RoomView
    this.core.changed()
  }

  add(kind: RoomKind, name: string): void {
    if (this.places.length >= PLACES_MOST) return this.core.hint(`${PLACES_MOST} places are the most`)
    this.start({ id: `room-${this.core.now()}`, kind, name })
  }
  again(id: string): void {
    const p = this.places.find((x) => x.id === id)
    if (p) this.start({ id, kind: p.kind, name: p.name })
  }
  remove(id: string): void {
    this.places = this.places.filter((p) => p.id !== id)
    this.save()
  }
  /** Two places that cannot be told apart become one. */
  join(a: string, b: string): void {
    const [x, y] = [this.places.find((p) => p.id === a), this.places.find((p) => p.id === b)]
    if (!x || !y || x === y) return
    const one = buildPlace({ id: x.id, kind: x.kind, name: `${x.name}, ${y.name}`.slice(0, 40) }, [...x.looks, ...y.looks])
    this.places = this.places.flatMap((p) => (p === x ? [one] : p === y ? [] : [p]))
    this.save()
  }
  private start(base: Run['base'], asked: Run['asked'] = []): void {
    this.run = { kind: asked.length > 0 ? 'test' : 'place', base, asked, index: 0, since: null, rows: [], looks: [], said: [], answers: [], problem: null, over: false }
    this.touched = this.core.now()
    this.publish()
  }
  /** Names places and displays in a random order. */
  test(): void {
    const all = [...this.places, ...this.core.state.gaze.surfaces.filter((s) => s.kind === 'display' && s.errorCm !== null)].map(({ id, name }) => ({ id, name }))
    if (all.length < 2) return this.core.hint('Set up two places first')
    const asked: Run['asked'] = []
    while (asked.length < ROUNDS) {
      // Every one comes up before one comes up again, and never twice in a row.
      const left = all.filter((a) => a.id !== asked.at(-1)?.id)
      const fewest = Math.min(...left.map((a) => asked.filter((x) => x.id === a.id).length))
      const next = left.filter((a) => asked.filter((x) => x.id === a.id).length === fewest)
      asked.push(next[Math.floor(this.random() * next.length)]!)
    }
    this.start({ id: '', kind: 'other', name: '' }, asked)
  }
  close(): void {
    if (!this.run) return
    this.run = null
    this.publish()
  }
  step(): void {
    const r = this.run
    if (!r || r.since !== null) return
    if (r.over) return this.close()
    this.touched = this.core.now()
    Object.assign(r, { since: this.core.now(), rows: [], said: [], problem: null })
    this.publish()
  }

  onFrame(f: VisionFrame): void {
    const now = this.core.now()
    this.things(f, now)
    if (!f.sight && f.face !== null) return
    const face = f.sight?.face
    const ok = face && face.confidence > 0.5 && f.light > 0.06 && face.blink < 0.6 && face.ray
    const raw = ok ? sightOf([...face.gaze, ...face.ray!], this.lens()) : null
    this.sight = f.face === null ? (this.sense.reset(), null) : this.sense.add(raw, now)
    this.live()
    const r = this.run
    if (!r || r.since === null || !raw || now - r.since < AWAY_MS) return
    r.rows.push(raw)
    if (this.sight) r.said.push(this.core.live.spot?.id ?? this.core.live.room.place)
  }

  /** Display, thing in the hand, place: only what the line of sight really meets. */
  private live(): void {
    const s = this.sight
    const spot = this.core.live.spot
    // A phone in front of a display covers it. Then the sight has to go right through the phone.
    const thing = s && this.held.find((h) => meets(s, h, spot ? 0 : undefined))
    const place = s && !thing && !spot ? placeAt(this.places, s) : null
    this.core.live.room = { place: place?.id ?? null, thing: thing?.name ?? null, phone: thing?.phone ?? false }
  }

  private things(f: VisionFrame, now: number): void {
    if (f.hands !== undefined) this.hands = { t: now, all: ownHands(f) }
    this.held = this.held.filter((h) => now - h.t < HELD_MS)
    if (now - this.hands.t > 1000) return
    const found = [
      ...(f.phone?.visible && f.phone.inHand && f.phone.box ? [{ name: 'Phone', phone: true, box: f.phone.box }] : []),
      ...(f.things ?? []).filter((x) => x.held).map((x) => ({ name: THING_NAMES[x.kind], phone: false, box: x.box }))
    ]
    for (const { name, phone, box } of found) {
      const at = heldAt(box, this.hands.all, this.lens())
      if (at) this.held = [...this.held.filter((h) => h.name !== name), { t: now, name, phone, ...at }]
    }
  }

  tick(): void {
    const r = this.run
    // Nobody is there any more. The camera must not stay busy for it.
    if (r && !r.over && r.since === null && this.core.now() - this.touched > IDLE_MS) return this.close()
    if (!r || r.since === null) return
    const past = this.core.now() - r.since - AWAY_MS
    if (past < LOOK_MS || (r.rows.length < FEWEST && past < LOOK_MS * LONGER)) return
    r.since = null
    this.cue()
    if (r.kind === 'test') this.answered(r)
    else this.looked(r)
    this.publish()
  }

  private looked(r: Run): void {
    const m = r.rows.length < FEWEST ? null : middle(r.rows)
    const side = SIDES[r.index]!
    if (!m) r.problem = 'Your eyes were not visible. Turn your head less, or move the laptop so that it sees you when you look there.'
    else if (m.spread > WANDER) r.problem = 'Your eyes moved. Look at one point of it until the sound.'
    else if (side !== 'middle' && (m.look.h[0] - r.looks[0]!.h[0]) * (side === 'left' ? -1 : 1) < LEAN) r.problem = `Lean further to the ${side}, about a hand's length, and stay there.`
    else {
      r.looks.push(m.look)
      r.index++
    }
    if (r.index < SIDES.length) return
    const p = buildPlace(r.base, r.looks)
    this.places = this.places.some((x) => x.id === p.id) ? this.places.map((x) => (x.id === p.id ? p : x)) : [...this.places, p]
    r.over = true
    this.save()
  }

  private answered(r: Run): void {
    const count = new Map<string | null, number>()
    for (const x of r.said) count.set(x, (count.get(x) ?? 0) + 1)
    const top = [...count].sort((a, b) => b[1] - a[1])[0]
    r.answers.push(top && top[1] > r.said.length / 2 ? top[0] : null)
    r.index++
    if (r.index < r.asked.length) return
    const name = (id: string) => this.places.find((p) => p.id === id)?.name ?? this.core.state.gaze.surfaces.find((s) => s.id === id)?.name ?? id
    const pairs = r.asked.map((a, i) => ({ want: a, got: r.answers[i]! as string | null }))
    this.tests = [...this.tests, {
      at: this.core.now(), of: pairs.length, right: pairs.filter((p) => p.got === p.want.id).length, unknown: pairs.filter((p) => p.got === null).length,
      wrong: pairs.filter((p) => p.got !== null && p.got !== p.want.id).map((p) => `${p.want.name} was taken for ${name(p.got!)}`)
    }].slice(-30)
    r.over = true
    this.save()
  }

  /** The room from above, for the live view. Null while there is nothing to draw. */
  map(): RoomMap | null {
    const me = this.sight?.h ?? [0, 0, -60] as V3
    const main = this.core.displays[0]
    if (!main) return null
    const s = this.sight
    return {
      me: [me[0], me[2]], seen: s !== null,
      // The camera sits on the first display. The others lie where Windows has them.
      displays: this.core.displays.map((d) => { const k = this.pxPerCm(d); const x = (d.dip.x + d.dip.width / 2 - main.dip.x - main.dip.width / 2) / k; return [x - d.dip.width / k / 2, x + d.dip.width / k / 2] }),
      places: this.places.map((p) => { const d = seenFrom(p, me); return { name: p.name, way: [d[0], d[2]], far: p.far, on: this.core.live.room.place === p.id } }),
      things: this.held.map((h) => ({ name: h.name, at: [h.at[0], h.at[2]] })),
      sight: s && { way: [s.d[0], s.d[2]], error: this.places.find((p) => p.id === this.core.live.room.place)?.error ?? 5 }
    }
  }
}
