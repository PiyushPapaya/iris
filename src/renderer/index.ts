/** One bundle, one page; the window's role decides what is loaded. */
const load = {
  model: () => import('./model/host'),
  vision: () => import('./vision/main'),
  pill: () => import('./screens'),
  control: () => import('./screens'),
  overlay: () => import('./screens'),
  blocker: () => import('./screens'),
  calibration: () => import('./screens'),
  dev: () => import('./screens')
}
void load[window.iris.role]()
export {}
