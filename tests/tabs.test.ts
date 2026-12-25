import { describe, expect, it } from 'vitest'
import { Posture } from '../src/engine/posture'
import { Tabs } from '../src/main/tabs/controller'
import { openTabs, unpack } from '../src/main/tabs/session'
import { DEFAULT_RULES, migrateSettings } from '../src/shared/settings'

/** A valid LZ4 block of literals only, behind Mozilla's header. */
const pack = (text: string) => {
  const b = Buffer.from(text)
  const head = Buffer.alloc(12)
  head.write('mozLz40\0', 'latin1')
  head.writeUInt32LE(b.length, 8)
  const n = b.length - 15
  return Buffer.concat([head, Buffer.from([0xf0, ...new Array<number>(Math.floor(n / 255)).fill(255), n % 255]), b])
}
const file = (windows: unknown[]) => pack(JSON.stringify({ windows, cookies: [{ value: 'secret' }] }))

describe('open tabs', () => {
  it('unpacks matches that overlap themselves and refuses damaged files', () => {
    const head = Buffer.alloc(12)
    head.write('mozLz40\0', 'latin1')
    head.writeUInt32LE(12, 8)
    const good = Buffer.concat([head, Buffer.from([0x25, 97, 98, 2, 0, 0x10, 33])])
    expect(unpack(good).toString()).toBe('abababababa!')
    expect(() => unpack(good.subarray(0, 14))).toThrow()
    expect(() => unpack(Buffer.from('something else entirely'))).toThrow()
  })
  it('reads the current page of each tab and nothing from private windows', () => {
    const tabs = openTabs(file([
      { tabs: [{ index: 1, lastAccessed: 5, entries: [{ url: 'https://www.tiktok.com/foryou?a=1', title: 'TikTok' }, { url: 'https://b.de/' }] }, { entries: [{ url: 'about:config' }] }] },
      { isPrivate: true, tabs: [{ entries: [{ url: 'https://hidden.de/' }] }] }
    ]))
    expect(tabs).toEqual([{ domain: 'www.tiktok.com', path: '/foryou', title: 'TikTok', usedAt: 5 }])
  })
  it('names distracting sites used lately and finds an address by title', () => {
    const t = new Tabs([])
    const tab = (domain: string, title: string, usedAt: number, path = '/') => ({ domain, path, title, usedAt })
    const now = 10_000_000
    t.install([tab('www.tiktok.com', 'a', now), tab('www.instagram.com', 'b', now - 3_600_000), tab('moodle.tum.de', 'Kurs', now), tab('www.youtube.com', 'Clip - YouTube', now, '/shorts/x'), tab('a.de', 'Same', now), tab('b.de', 'Same', now)])
    expect(t.distracting(DEFAULT_RULES, '', now)).toEqual(['TikTok', 'YouTube Shorts'])
    expect(t.find('(2) Clip - YouTube — Zen Browser')).toEqual({ domain: 'www.youtube.com', path: '/shorts/x' })
    expect(t.find('Same — Zen Browser')).toBeNull()
  })
})

it('learns the usual head position and notices a bent head', () => {
  const p = new Posture()
  expect(p.down(0.2, false)).toBe(false)
  for (let i = 0; i < 20; i++) p.learn(-0.3, i * 1000)
  expect(p.down(0.05, false)).toBe(false)
  expect(p.down(0.05, true)).toBe(true)
  expect(p.down(0.2, false)).toBe(true)
})

it('moves an old fist setting to the quick wheel once', () => {
  const air = { mapping: { fist: 'freeze' } }
  expect(migrateSettings({ version: 1, air }).air.mapping.fist).toBe('wheel')
  expect(migrateSettings({ version: 2, air }).air.mapping.fist).toBe('freeze')
})
