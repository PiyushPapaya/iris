import type { InferenceSession } from 'onnxruntime-web/webgpu'
import type { SeenThing, ThingKind } from '../../shared/signals'
import type { Chip } from './chip'
import names from '../../../assets/models/things_fine.json'
import { SEEN_THINGS } from '../../shared/signals'

/**
 * D-FINE, medium size, trained on Objects365 (Apache-2.0). It finds phones, tablets, paper and what lies on a desk.
 * On the same pictures it found 71 % of the phones where EfficientDet-Lite2 found 18, see scripts/train/README.md.
 */
type Ort = Pick<typeof import('onnxruntime-web/webgpu'), 'InferenceSession' | 'Tensor'>
export type Kind = ThingKind | 'phone'
/** Pixels of the whole picture. */
export interface Area { x: number; y: number; w: number; h: number }
export interface Spotted extends Area { kind: Kind | SeenThing; score: number }

export const WIDTH = 512
export const HEIGHT = 288
/** The words of the network for what Iris knows. Their places in its list come from the names its makers published with it. */
export const WORDS: Record<Kind | SeenThing, string[]> = {
  phone: ['Cell Phone'], tablet: ['Tablet'], paper: ['Notepaper'], book: ['Book'], remote: ['Remote'], laptop: ['Laptop', 'Keyboard', 'Mouse'], drink: ['Bottle', 'Cup', 'Wine Glass'],
  food: ['Plate', 'Bowl/Basin', 'Bread', 'Apple', 'Fork', 'Spoon', 'Cake', 'Orange/Tangerine', 'Banana', 'Dessert', 'Broccoli', 'Pizza', 'Donut', 'Carrot', 'Strawberry', 'Chopsticks', 'Cookies', 'Candy', 'Hamburger', 'Ice cream', 'French Fries', 'Hot dog', 'Rice', 'Sandwich', 'Pasta', 'Chips', 'Noddles'],
  couch: ['Couch'], tv: ['Monitor/TV'], chair: ['Chair', 'Stool'], bed: ['Bed'], desk: ['Desk', 'Dinning Table'], lamp: ['Lamp'], plant: ['Potted Plant'], cabinet: ['Cabinet/shelf'], clock: ['Clock'],
  whiteboard: ['Blackboard/Whiteboard'], picture: ['Picture/Frame'], speaker: ['Speaker'], headphones: ['Head Phone', 'earphone'], glasses: ['Glasses'], watch: ['Watch'], pen: ['Pen/Pencil', 'Marker'],
  calculator: ['Calculator'], backpack: ['Backpack'], camera: ['Camera']
}
export type Names = ReadonlyMap<number, Kind | SeenThing>
export function namesOf(id2label: Record<string, string>): Names {
  const at = new Map(Object.entries(id2label).map(([i, name]) => [name.trim(), Number(i)]))
  return new Map(Object.entries(WORDS).flatMap(([kind, words]) => words.flatMap((w) => (at.has(w) ? [[at.get(w)!, kind as Kind | SeenThing] as const] : []))))
}
const KINDS = namesOf(names)
/** A sofa behind a book must not take its place, and the other way round. Only a calculator looks like a phone, so those two share a place. */
const shared = (k: Kind | SeenThing) => k === 'calculator' || !(SEEN_THINGS as readonly string[]).includes(k)
const LEAST = 0.2

const overlap = (a: Area, b: Area): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w <= 0 || h <= 0 ? 0 : (w * h) / (a.w * a.h + b.w * b.h - w * h)
}

/** Every answer of the network is one thing with a score for each name. One place in the picture keeps its surest name. */
export function read(scores: ArrayLike<number>, boxes: ArrayLike<number>, names: number, area: Area, kinds: Names): Spotted[] {
  const all: Spotted[] = []
  for (let i = 0; i < boxes.length / 4; i++) {
    let best = 0
    for (let c = 1; c < names; c++) if (scores[i * names + c]! > scores[i * names + best]!) best = c
    const kind = kinds.get(best)
    const score = 1 / (1 + Math.exp(-scores[i * names + best]!))
    if (!kind || score < LEAST) continue
    const [x, y, w, h] = [0, 1, 2, 3].map((k) => boxes[i * 4 + k]!) as [number, number, number, number]
    all.push({ kind, score, x: area.x + (x - w / 2) * area.w, y: area.y + (y - h / 2) * area.h, w: w * area.w, h: h * area.h })
  }
  all.sort((a, b) => b.score - a.score)
  return all.reduce<Spotted[]>((kept, x) => (kept.some((k) => shared(k.kind) === shared(x.kind) && overlap(k, x) > 0.6) ? kept : [...kept, x]), [])
}

export class FineSpot {
  /** On the neural processor it took 102 ms instead of 67 and answered differently, because parts of it do not run there. */
  readonly chip: Chip = 'gpu'
  private readonly input = new Float32Array(3 * WIDTH * HEIGHT)
  private constructor(private readonly ort: Ort, private readonly net: InferenceSession) {}

  static async load(ort: Ort, url: string): Promise<FineSpot> {
    return new FineSpot(ort, await ort.InferenceSession.create(url, { executionProviders: ['webgpu'], freeDimensionOverrides: { batch_size: 1, height: HEIGHT, width: WIDTH }, logSeverityLevel: 3 }))
  }

  /** `cut` holds the area of the picture, drawn as large as the network wants it. */
  async look(cut: OffscreenCanvasRenderingContext2D, area: Area): Promise<Spotted[]> {
    const d = cut.getImageData(0, 0, WIDTH, HEIGHT).data
    const n = WIDTH * HEIGHT
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) this.input[k * n + i] = d[i * 4 + k]! / 255
    const o = await this.net.run({ pixel_values: new this.ort.Tensor('float32', this.input, [1, 3, HEIGHT, WIDTH]) })
    const l = o['logits']!
    return read(l.data as Float32Array, o['pred_boxes']!.data as Float32Array, l.dims[2]!, area, KINDS)
  }

  close(): Promise<void> {
    return this.net.release()
  }
}
