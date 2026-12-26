import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ThingTracker, type ThingBox } from '../src/engine/things'
import { Journal } from '../src/main/journal'

describe('journal', () => {
  let dir = ''
  beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'iris-journal-'))))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const day = new Date(2026, 11, 25, 12).getTime()

  it('writes one line per moment into one file per day', () => {
    const j = new Journal(dir, () => true)
    j.add(day, { k: 'asked', about: 'phone', answer: 'Tablet' })
    j.add(day + 1000, { k: 'click', want: 'a', got: 'b', cm: 1.23456789, used: true, g: [0.123456], at: [0.5, 0.5] })
    j.flush(day + 2000)
    expect(readdirSync(dir)).toEqual(['2026-12-25.jsonl'])
    const rows = readFileSync(join(dir, '2026-12-25.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as unknown)
    expect(rows).toEqual([{ t: day, k: 'asked', about: 'phone', answer: 'Tablet' }, { t: day + 1000, k: 'click', want: 'a', got: 'b', cm: 1.2346, used: true, g: [0.1235], at: [0.5, 0.5] }])
  })
  it('writes nothing when it is off', () => {
    const j = new Journal(dir, () => false)
    j.add(day, { k: 'end' })
    j.flush(day)
    expect(readdirSync(dir)).toEqual([])
  })
  it('keeps 45 days and never touches other files', () => {
    for (let i = 0; i < 50; i++) writeFileSync(join(dir, `2026-${i < 25 ? '08' : '09'}-${String((i % 25) + 1).padStart(2, '0')}.jsonl`), 'x\n')
    writeFileSync(join(dir, 'notes.txt'), 'x')
    const j = new Journal(dir, () => true)
    j.add(day, { k: 'end' })
    j.flush(day)
    const left = readdirSync(dir)
    expect(left.filter((f) => f.endsWith('.jsonl'))).toHaveLength(45)
    expect(left).toContain('notes.txt')
    expect(left).toContain('2026-12-25.jsonl')
  })
})

describe('calm things', () => {
  const box: ThingBox = [0.5, 0.5, 0.2, 0.2]
  const cup = (score: number, b = box, held = false) => ({ kind: 'drink' as const, score, held, box: b })
  it('waits for a second look unless it is clear', () => {
    const t = new ThingTracker<'drink' | 'remote'>()
    expect(t.add([cup(0.4)], null, 0)).toEqual([])
    expect(t.add([cup(0.4)], null, 300)).toHaveLength(1)
    expect(new ThingTracker<'drink'>().add([cup(0.8)], null, 0)).toHaveLength(1)
  })
  it('survives a missed look and a closer look at another place, and then goes', () => {
    const t = new ThingTracker<'drink' | 'remote'>()
    t.add([cup(0.8)], null, 0)
    for (let i = 1; i < 9; i++) expect(t.add([], [1.2, 0, 0.4, 0.4], i * 300)).toHaveLength(1)
    expect(t.add([], null, 3000)).toHaveLength(1)
    t.add([], null, 3300)
    expect(t.add([], null, 3600)).toEqual([])
  })
  it('gives one place one name', () => {
    const t = new ThingTracker<'drink' | 'remote'>()
    for (let i = 0; i < 4; i++) t.add([cup(0.7)], null, i * 300)
    const now = t.add([{ kind: 'remote', score: 0.65, held: false, box }], null, 1200)
    expect(now.map((x) => x.kind)).toEqual(['remote'])
    expect(t.add([cup(0.7)], null, 1500).map((x) => x.kind)).toEqual(['drink'])
  })
  it('follows a moving thing and remembers for a second that it was held', () => {
    const t = new ThingTracker<'drink' | 'remote'>()
    t.add([cup(0.7, box, true)], null, 0)
    const [x] = t.add([cup(0.7, [0.55, 0.5, 0.2, 0.2])], null, 500)
    expect(x).toMatchObject({ held: true })
    expect(x!.box[0]).toBeGreaterThan(0.5)
    expect(x!.box[0]).toBeLessThan(0.55)
    expect(t.add([cup(0.7)], null, 1700)[0]!.held).toBe(false)
  })
})
