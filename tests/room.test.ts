import { describe, expect, it } from 'vitest'
import { gazeFeatures } from '../src/engine/synth'
import { angle, LENS, lensOf, buildPlace, distance, heldAt, inSpace, meets, middle, placeAt, rayFor, seenFrom, sightOf, SightSense, tooClose, type RoomPlace, type Sight, type V3 } from '../src/engine/room'
import { synthHand } from '../src/engine/synth'

const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
const random = rng(11)
const gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(2 * Math.PI * random())
/** What the window would send for a head here that looks there, `off` degrees wrong. */
const row = (h: V3, target: V3, off = 0, bias: [number, number] = [0, 0]): number[] => {
  const { side, up } = rayFor(h, target)
  const f = gazeFeatures(0.5, 0.5)
  const z = -h[2] / LENS
  const wrong = (v: number, b: number) => z * Math.tan(Math.atan(v / z) + ((b + off * gauss()) * Math.PI) / 180)
  f[13] = (50 - z) / 50
  return [...f, wrong(side, bias[0]), wrong(up, bias[1]), -h[0] * 0.3, h[1] * 0.3, 0, 0]
}
const HEADS: V3[] = [[0, 0, -60], [-22, 0, -58], [22, 0, -58]]
const ROOM = { window: [-180, 40, 150], tv: [40, 50, 250], door: [190, 20, 170], shelf: [-90, 90, 200] } as Record<string, V3>
/** 1.7 s at ten looks per second from every position. The network is a little wrong in another way each time. */
const teach = (name: string, target: V3, own = 1.2, still = 1.2): RoomPlace => buildPlace({ id: name, kind: 'other', name }, HEADS.map((h): Sight => {
  const bias: [number, number] = [own * gauss(), own * gauss()]
  return middle(Array.from({ length: 17 }, () => sightOf(row(h, target, still, bias))!))!.look
}))

describe('the line of sight in space', () => {
  it('goes from the head to what is looked at, wherever the head is', () => {
    for (const h of [...HEADS, [10, 25, -80], [-14, -15, -50]] as V3[]) for (const target of [...Object.values(ROOM), [0, -15, 0], [0, 0, 0]] as V3[]) {
      const s = sightOf(row(h, target))!
      expect(angle(s.d, [target[0] - h[0], target[1] - h[1], target[2] - h[2]])).toBeLessThan(0.6)
      s.h.forEach((v, i) => expect(v).toBeCloseTo(h[i]!, 3))
    }
  })
  it('knows left from right and up from down', () => {
    // The network gives numbers that grow to the right of the user and upwards, see `rayOf`.
    const f = [...gazeFeatures(0.5, 0.5), 30, 20, 0, 0, 0, 0]
    const s = sightOf(f)!
    expect(s.d[0]).toBeGreaterThan(0.3)
    expect(s.d[1]).toBeGreaterThan(0.2)
  })
  it('learns the angle of the camera from dots on the display', () => {
    for (const lens of [1.2, 1.7]) {
      const looks = Array.from({ length: 60 }, (_, i) => {
        const [h, x] = [[(random() - 0.5) * 8, 0, -55] as V3, -16 + (i % 9) * 4]
        const { side, up } = rayFor(h, [x, -10, 0], lens)
        return { f: [...gazeFeatures(0.5, 0.5), side + gauss(), up, -h[0] * 0.3, 0, 0, 0], cm: x + 17 }
      })
      expect(Math.abs(lensOf(looks) - lens), `${lens}`).toBeLessThan(0.15)
    }
    expect(lensOf([])).toBe(LENS)
  })
  it('needs the network for it', () => expect(sightOf(gazeFeatures(0.5, 0.5))).toBeNull())
})

describe('places in the room', () => {
  it('knows the distance of something near and does not invent one for something far', () => {
    const exact = (t: V3) => HEADS.map((h) => sightOf(row(h, t))!)
    expect(distance(exact([30, 0, 20]))! / 85).toBeGreaterThan(0.75)
    expect(distance(exact([30, 0, 20]))! / 85).toBeLessThan(1.3)
    expect(distance(exact([0, 0, 2000]))).toBeNull()
    // Nobody leaned to the side, so nothing is known.
    expect(distance([HEADS[0]!, HEADS[0]!, HEADS[0]!].map((h) => sightOf(row(h, [30, 0, 20]))!))).toBeNull()
  })
  it('finds four places again from other head positions', () => {
    let right = 0
    let wrong = 0
    const n = 60
    for (let k = 0; k < n; k++) {
      const places = Object.entries(ROOM).map(([name, t]) => teach(name, t))
      const [name, t] = Object.entries(ROOM)[k % 4]!
      const h: V3 = [(random() - 0.5) * 24, (random() - 0.5) * 10, -52 - random() * 16]
      const bias: [number, number] = [1.2 * gauss(), 1.2 * gauss()]
      const got = placeAt(places, middle(Array.from({ length: 5 }, () => sightOf(row(h, t, 1.2, bias))!))!.look)
      if (got?.name === name) right++
      else if (got) wrong++
    }
    expect(right / n).toBeGreaterThan(0.85)
    expect(wrong).toBe(0)
  })
  it('leaves unknown what is nowhere near', () => {
    const places = Object.entries(ROOM).map(([name, t]) => teach(name, t))
    for (const t of [[0, -20, 0], [60, -80, 40], [0, 220, 100]] as V3[]) expect(placeAt(places, sightOf(row([0, 0, -60], t))!)).toBeNull()
    expect(placeAt([], sightOf(row([0, 0, -60], [0, 0, 100]))!)).toBeNull()
  })
  it('says when two places cannot be told apart, and one of both is found when they are joined', () => {
    const a = teach('tv', [40, 50, 250])
    const b = teach('speaker', [48, 50, 250])
    const c = teach('door', ROOM.door!)
    expect(tooClose([a, b, c]).map(([x, y]) => [x.id, y.id])).toEqual([['tv', 'speaker']])
    expect(placeAt([a, b, c], sightOf(row([0, 0, -60], [44, 50, 250]))!)).toBeNull()
    const both = buildPlace({ id: 'tv', kind: 'tv', name: 'TV and speaker' }, [...a.looks, ...b.looks])
    expect(placeAt([both, c], sightOf(row([0, 0, -60], [44, 50, 250]))!)?.id).toBe('tv')
  })
  it('points at the same place from the side', () => {
    const p = buildPlace({ id: 'x', kind: 'other', name: 'x' }, HEADS.map((h) => sightOf(row(h, [40, 10, 30]))!))
    expect(p.far).not.toBeNull()
    expect(angle(seenFrom(p, [20, 5, -55]), [20, 5, 85])).toBeLessThan(4)
  })
})

describe('things that move', () => {
  it('finds the phone in the hand and the look at it', () => {
    const z = 30
    const scale = (0.816 * 9.5) / z
    const hand = synthHand({ pose: 'fist', x: 1.2, y: 0.8, scale })
    const held = heldAt([1.12, 0.68, 0.1, 0.18], [hand])!
    expect(held.at[0]).toBeGreaterThan(5)
    expect(held.at[1]).toBeLessThan(-5)
    const h: V3 = [0, 0, -62]
    expect(meets(sightOf(row(h, held.at))!, held)).toBe(true)
    expect(meets(sightOf(row(h, [0, -12, 0]))!, held)).toBe(false)
    expect(heldAt([0.2, 0.1, 0.05, 0.05], [hand])).toBeNull()
    expect(inSpace(8 / 9, 0.5, 50).map((v) => Math.round(v) + 0)).toEqual([0, 0, -50])
  })
})

describe('calm looks', () => {
  it('needs two pictures and starts anew after a jump', () => {
    const s = new SightSense()
    const at = (t: V3) => sightOf(row([0, 0, -60], t))
    expect(s.add(at(ROOM.tv!), 0)).toBeNull()
    expect(s.add(at(ROOM.tv!), 100)).not.toBeNull()
    expect(s.add(at(ROOM.door!), 200)).toBeNull()
    expect(s.add(null, 900)).toBeNull()
  })
})
