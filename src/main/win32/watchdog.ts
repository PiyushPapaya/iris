import { buttonEvent, send } from './input'
import type { Button } from '../../engine/hand'

/**
 * Runs as its own tiny process while Air Control is on. It knows which mouse buttons Iris holds
 * down and releases them if the main process disappears.
 */
let held: Button[] = []
process.on('message', (m: Button[]) => (held = m))
process.on('disconnect', () => {
  send(held.map((b) => buttonEvent(b, false)))
  process.exit(0)
})
