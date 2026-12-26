import { describe, expect, it } from 'vitest'
import { Shield, type Shielded } from '../src/main/ui/shield'
import { migrateSettings } from '../src/shared/settings'

class Win implements Shielded {
  on_ = new Map<string, () => void>()
  shut = false
  visible = true
  /** Windows refuses to hide this one. */
  stubborn = false
  constructor(public hidden = false) {}
  setContentProtection(on: boolean) { this.hidden = on && !this.stubborn }
  isVisible() { return this.visible }
  isDestroyed() { return this.shut }
  on(e: string, f: () => void) { this.on_.set(e, f) }
}
const make = (o: { allowed?: boolean; hide?: boolean } = {}) => {
  const s = { hide: o.hide ?? false }
  const shield = new Shield<Win>(o.allowed ?? false, () => s.hide, (w) => w.hidden, () => Promise.resolve())
  const wins = [new Win(), new Win()]
  wins.forEach((w) => shield.add(w))
  return { s, shield, wins, hidden: () => wins.map((w) => w.hidden) }
}

describe('hiding Iris from screenshots', () => {
  it('is on in settings that do not know it yet', () => {
    expect(migrateSettings({ version: 5, general: { setupDone: true } }).general).toMatchObject({ setupDone: true, hideFromCapture: true })
  })
  it('follows the switch at once, for open windows and later ones', () => {
    const t = make({ hide: true })
    expect(t.hidden()).toEqual([true, true])
    t.s.hide = false
    t.shield.sync()
    expect(t.hidden()).toEqual([false, false])
    const late = new Win(true)
    t.shield.add(late)
    expect(late.hidden).toBe(false)
  })
  it('hides every window for the capture of Guard and shows them again', async () => {
    const t = make()
    expect(await t.shield.without(() => Promise.resolve(t.hidden()))).toEqual([true, true])
    expect(t.hidden()).toEqual([false, false])
  })
  it('sets everything back after a capture that failed', async () => {
    const t = make()
    await expect(t.shield.without(() => Promise.reject(new Error('no picture')))).rejects.toThrow('no picture')
    expect(t.hidden()).toEqual([false, false])
    const on = make({ hide: true })
    await expect(on.shield.without(() => Promise.reject(new Error('no picture')))).rejects.toThrow()
    expect(on.hidden()).toEqual([true, true])
  })
  it('makes no capture when Windows does not confirm', async () => {
    const t = make()
    t.wins[1]!.stubborn = true
    let made = false
    await expect(t.shield.without(() => Promise.resolve((made = true)))).rejects.toThrow('could not be hidden')
    expect(made).toBe(false)
    expect(t.hidden()).toEqual([false, false])
    // A window nobody can see needs no confirmation.
    t.wins[1]!.visible = false
    expect(await t.shield.without(() => Promise.resolve(1))).toBe(1)
  })
  it('hides a window that opens during the capture, and drops the picture if that fails', async () => {
    const t = make()
    const late = new Win()
    await t.shield.without(() => (t.shield.add(late), Promise.resolve(expect(late.hidden).toBe(true))))
    expect(late.hidden).toBe(false)
    const bad = new Win()
    bad.stubborn = true
    await expect(t.shield.without(() => (t.shield.add(bad), Promise.resolve(1)))).rejects.toThrow()
  })
  it('leaves everything visible with --allow-capture', async () => {
    const t = make({ allowed: true, hide: true })
    expect(await t.shield.without(() => Promise.resolve(t.hidden()))).toEqual([false, false])
  })
})
