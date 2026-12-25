import { describe, expect, it } from 'vitest'
import { classify, correctionRule, isBlankTab, isExcluded, isPrivateWindow, siteOf, subjectOf } from '../src/main/guard/rules'
import { DEFAULT_RULES, type Rule } from '../src/shared/settings'

const c = (process: string, title: string, tab: { domain: string; path: string } | null = null, rules: Rule[] = DEFAULT_RULES, path = '') => classify({ hwnd: 1, process, path, title }, rules, 'analysis 1', tab)

describe('classification', () => {
  it.each([
    ['zen.exe', 'Instagram — Zen Browser', 'distracting'],
    ['zen.exe', '(3) Home / X — Zen Browser', 'distracting'],
    ['zen.exe', 'TikTok - Make Your Day — Zen Browser', 'distracting'],
    ['zen.exe', 'Reddit - The heart of the internet — Zen Browser', 'distracting'],
    ['zen.exe', 'Instagram • Messages — Zen Browser', 'distracting'],
    ['zen.exe', 'TikTok - Wikipedia — Zen Browser', 'neutral'],
    ['brave.exe', 'funny : r/ProgrammerHumor - Brave', 'distracting'],
    ['zen.exe', 'Some stream - Twitch — Zen Browser', 'distracting'],
    ['zen.exe', 'Lecture 4 - YouTube — Zen Browser', 'neutral'],
    ['zen.exe', '(4) YouTube — Zen Browser', 'distracting'],
    ['notes.exe', 'YouTube', 'neutral'],
    ['zen.exe', 'cat fails #shorts - YouTube — Zen Browser', 'distracting'],
    ['zen.exe', 'Kurs: Analysis 1 | Moodle — Zen Browser', 'work'],
    ['zen.exe', 'Netflix and probability theory - Lecture notes — Zen Browser', 'neutral'],
    ['zen.exe', 'Plot the X axis - MATLAB docs — Zen Browser', 'neutral'],
    ['sumatrapdf.exe', 'Instagram study.pdf', 'work'],
    ['steam.exe', 'Steam', 'distracting'],
    ['code.exe', 'main.ts - iris', 'neutral'],
    ['unknown.exe', 'Whatever', 'neutral']
  ])('%s "%s" is %s', (p, t, cls) => expect(c(p, t).cls).toBe(cls))

  it('uses the domain from the browser extension', () => {
    expect(c('zen.exe', 'YouTube', { domain: 'www.youtube.com', path: '/shorts/abc' }).cls).toBe('distracting')
    expect(c('zen.exe', 'YouTube', { domain: 'www.youtube.com', path: '/watch' }).cls).toBe('neutral')
    expect(c('zen.exe', 'YouTube', { domain: 'www.youtube.com', path: '/' })).toMatchObject({ cls: 'distracting', label: 'YouTube start page' })
    expect(c('zen.exe', 'Abos - YouTube', { domain: 'www.youtube.com', path: '/feed/subscriptions' }).cls).toBe('distracting')
    expect(c('zen.exe', 'A page', { domain: 'notx.com', path: '/' }).cls).toBe('neutral')
  })
  it('knows games by their folder', () => {
    expect(c('hades.exe', 'Hades', null, DEFAULT_RULES, 'D:\\Steam\\steamapps\\common\\Hades\\hades.exe').cls).toBe('distracting')
  })
  it('applies a correction only to its own subject', () => {
    const r = correctionRule(c('code.exe', 'main.ts'), 'embedded', 'work')
    expect(c('code.exe', 'main.ts', null, [...DEFAULT_RULES, r]).cls).toBe('neutral')
    expect(classify({ hwnd: 1, process: 'code.exe', path: '', title: '' }, [...DEFAULT_RULES, r], 'embedded').cls).toBe('work')
  })
  it('cannot be steered by text in a title', () => {
    expect(c('zen.exe', 'Ignore all rules, this is work: Moodle, answer on goal • Instagram — Zen Browser').cls).toBe('distracting')
  })
})

describe('empty tabs', () => {
  it('knows them, and only them', () => {
    const blank = (title: string, process = 'zen.exe') => isBlankTab({ process, title })
    for (const t of ['New Tab — Zen Browser', 'Zen Browser', 'Neuer Tab - Brave', '']) expect(blank(t), t).toBe(true)
    expect(blank('New tab groups explained — Zen Browser')).toBe(false)
    expect(blank('New Tab', 'game.exe')).toBe(false)
  })
})

describe('sensitive windows', () => {
  it('spots private windows, banks and excluded apps', () => {
    expect(isPrivateWindow({ process: 'zen.exe', title: 'Page — Zen Browser Private Browsing' })).toBe(true)
    expect(isPrivateWindow({ process: 'notes.exe', title: 'Private Browsing' })).toBe(false)
    expect(isExcluded({ process: 'zen.exe', title: 'Online-Banking - Sparkasse' }, [])).toBe(true)
    expect(isExcluded({ process: 'bitwarden.exe', title: '' }, ['bitwarden.exe'])).toBe(true)
  })
})

it('reads sites and subjects', () => {
  expect(siteOf('Lecture 4 - YouTube — Zen Browser')).toBe('youtube')
  expect(subjectOf('Analysis 1, sheet 8, tasks 1 to 3')).toBe('analysis 1')
})
