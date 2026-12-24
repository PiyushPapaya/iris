import type { IrisApi } from '../preload'
declare global {
  interface Window { iris: IrisApi }
}
