import type { InferenceSession } from 'onnxruntime-web/webgpu'
import { onChip, type Chip } from './chip'

/**
 * UniGaze, base size: a network that reads where the eyes point from the picture of the whole face, also of a turned head.
 * For non-commercial use only, see README.md. Measured against the 28 numbers from MediaPipe in scripts/train/README.md.
 */
type Ort = Pick<typeof import('onnxruntime-web/webgpu'), 'InferenceSession' | 'Tensor'>
type P = { x: number; y: number }

const SIZE = 224
/** The network was trained on faces cut out this wide, in centimetres, with the eyes level. */
const WIDE = 14
/** MediaPipe's head pose assumes a camera that sees this many degrees from top to bottom. */
const LENS = 2 * Math.tan((31.5 * Math.PI) / 180)
const MEAN = [0.485, 0.456, 0.406]
const STD = [0.229, 0.224, 0.225]

/** The square around eyes and nose, in pixels. */
export function faceCut(l: P[], m: ArrayLike<number>, W: number, H: number): { x: number; y: number; zoom: number; roll: number } {
  const mid = (ids: number[]) => [ids.reduce((s, i) => s + l[i]!.x, 0) / ids.length, ids.reduce((s, i) => s + l[i]!.y, 0) / ids.length] as const
  const eyes = mid([33, 133, 362, 263])
  const nose = mid([48, 278])
  return { x: ((eyes[0] + nose[0]) / 2) * W, y: ((eyes[1] + nose[1]) / 2) * H, zoom: SIZE / ((WIDE * H) / LENS / Math.max(5, -m[14]!)), roll: -Math.atan2(m[1]!, m[5]!) }
}

export class FineLook {
  private readonly pen = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true })!
  private readonly input = new Float32Array(3 * SIZE * SIZE)
  private constructor(private readonly ort: Ort, private readonly net: InferenceSession, readonly chip: Chip) {}

  static async load(ort: Ort, graph: string, weights: string): Promise<FineLook> {
    const { net, chip } = await onChip(ort, graph, { externalData: [{ path: 'gaze_fine.bin', data: weights }] }, 35, (n) => n.run({ input: new ort.Tensor('float32', new Float32Array(3 * SIZE * SIZE), [1, 3, SIZE, SIZE]) }))
    return new FineLook(ort, net, chip)
  }

  /** Where the eyes point, up and sideways, in radians, as seen from the level face cut-out. */
  async look(picture: CanvasImageSource, l: P[], m: ArrayLike<number>, W: number, H: number): Promise<[pitch: number, yaw: number]> {
    const { x, y, zoom, roll } = faceCut(l, m, W, H)
    const c = Math.cos(roll) * zoom
    const s = Math.sin(roll) * zoom
    const g = this.pen
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = '#000'
    g.fillRect(0, 0, SIZE, SIZE)
    g.setTransform(c, -s, s, c, SIZE / 2 - (x * c + y * s), SIZE / 2 - (y * c - x * s))
    g.imageSmoothingQuality = 'high'
    g.drawImage(picture, 0, 0)
    const d = g.getImageData(0, 0, SIZE, SIZE).data
    const n = SIZE * SIZE
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) this.input[k * n + i] = (d[i * 4 + k]! / 255 - MEAN[k]!) / STD[k]!
    const o = await this.net.run({ input: new this.ort.Tensor('float32', this.input, [1, 3, SIZE, SIZE]) })
    const v = o['gaze']!.data as Float32Array
    return [v[0]!, v[1]!]
  }

  close(): Promise<void> {
    return this.net.release()
  }
}
