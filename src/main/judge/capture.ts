import { desktopCapturer, type NativeImage } from 'electron'
import { isExcluded, isPrivateWindow, type WindowInfo } from '../guard/rules'
import { diffHash } from './image'
import type { Shot } from './judge'

export const SHOT_WIDTH = 1024

/**
 * The one privacy gate in front of every capture. It fails closed: a sensitive window stops the capture
 * unless it is minimized, even when it seems hidden, and so does a window whose app cannot be identified.
 */
export const mayCapture = (windows: Pick<WindowInfo, 'process' | 'title' | 'state' | 'private'>[], exclusions: string[]) =>
  !windows.some((w) => w.state !== 'minimized' && (!w.process || isPrivateWindow(w) || isExcluded(w, exclusions)))

const pixels = (i: NativeImage): Shot => ({ data: i.toBitmap(), ...i.getSize() })

/**
 * Every display, in memory only. It must run inside `Shield.without`, which hides every window of Iris, the live view with
 * the camera picture included, also when the user lets other programs see them.
 */
export async function captureScreens(width: number): Promise<{ shots: Shot[]; hash: Uint8Array }> {
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width, height: width } })
  const images = sources.map((s) => s.thumbnail).filter((i) => !i.isEmpty())
  const hashes = images.map((i) => diffHash(i.resize({ width: 17, height: 16, quality: 'good' }).toBitmap()))
  const hash = new Uint8Array(hashes.length * 256)
  hashes.forEach((h, i) => hash.set(h, i * 256))
  return { shots: images.map(pixels), hash }
}
