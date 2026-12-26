import type { ActivityClass, Rule } from '../../shared/settings'
import type { Rect } from '../../shared/signals'

export interface WindowInfo {
  hwnd: number
  pid: number
  process: string
  path: string
  title: string
  /** Visible frame in physical pixels. */
  rect: Rect
  state: 'front' | 'visible' | 'covered' | 'minimized'
  /** Share of the window that nothing else covers, 0 to 1. */
  visible: number
  maximized: boolean
  /** Set when the browser itself reports a private window. */
  private?: boolean
}
export interface TabInfo { domain: string; path: string }

export interface Classified {
  hwnd: number
  process: string
  title: string
  cls: ActivityClass
  /** Identifies the distraction across windows, e.g. "site:instagram". */
  key: string
  /** Short name for people, never a full title. */
  label: string
  rule: Rule | null
  site: string | null
  browser: boolean
}

export const BROWSERS = new Set(['zen.exe', 'firefox.exe', 'librewolf.exe', 'waterfox.exe', 'brave.exe', 'chrome.exe', 'msedge.exe', 'vivaldi.exe', 'opera.exe', 'arc.exe'])
const BROWSER_SUFFIX = /\s[-—–]\s(zen browser|zen|mozilla firefox|firefox|brave|google chrome|microsoft\W*edge|vivaldi|opera|arc|librewolf)( private browsing)?$/i
/** English, German, French, Spanish, Italian, Dutch and Portuguese browser wording. */
export const PRIVATE = /(private browsing|privater modus|inprivate|incognito|inkognito|navigation privée|navegación privada|navigazione anonima|navigazione in incognito|privénavigatie|navegação privativa|anônima|\(private\)|\(privat\)|\(privé\))/i
const BANKING = /\b(online[- ]?banking|sparkasse|comdirect|commerzbank|deutsche bank|dkb|ing-diba|volksbank|n26|paypal|trade republic|revolut)\b/i

export function pageTitle(title: string): string {
  return title.replace(BROWSER_SUFFIX, '').replace(/^\(\d+\+?\)\s*/, '').trim()
}

/** Start pages that put their name first and a slogan last. */
const SLOGAN = /^(?:(tiktok) - make your day|(reddit) - (?:the heart of the internet|dive into anything)|(instagram) • .*)$/i

/** The site name most pages put last: "Lecture 4 - YouTube" gives "youtube". */
export function siteOf(title: string): string {
  const page = pageTitle(title)
  const slogan = SLOGAN.exec(page)
  if (slogan) return (slogan[1] ?? slogan[2] ?? slogan[3])!.toLowerCase()
  const parts = page.split(/\s+[-—–|•·/:]\s+/)
  return (parts[parts.length - 1] ?? '').trim().toLowerCase()
}

/** An empty tab shows nothing that could be judged. */
export const isBlankTab = (w: { process: string; title: string }) => BROWSERS.has(w.process) && /^(new tab|neuer tab|new private tab|about:blank|startseite|start page|zen browser|mozilla firefox|brave|google chrome|)$/i.test(pageTitle(w.title))

export const isPrivateWindow = (w: { process: string; title: string; private?: boolean }) => w.private === true || (BROWSERS.has(w.process) && PRIVATE.test(w.title))

export function isExcluded(w: { process: string; title: string }, exclusions: string[]): boolean {
  const t = w.title.toLowerCase()
  return BANKING.test(w.title) || exclusions.some((e) => (e.toLowerCase().endsWith('.exe') ? w.process === e.toLowerCase() : wholeWord(t, e.toLowerCase())))
}

function wholeWord(text: string, word: string): boolean {
  const alnum = /[\p{L}\p{N}]/u
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1)) {
    const before = text[i - 1]
    const after = text[i + word.length]
    const open = !before || !alnum.test(before) || !alnum.test(word[0]!)
    const close = !after || !alnum.test(after) || !alnum.test(word[word.length - 1]!)
    if (open && close) return true
  }
  return false
}

function matches(r: Rule, w: { process: string; path: string; title: string }, site: string | null, tab: TabInfo | null): boolean {
  const p = r.pattern.toLowerCase()
  switch (r.field) {
    case 'process': return w.process === p
    case 'path': return w.path.toLowerCase().includes(p)
    // "=youtube" is the page with exactly this title, which is how start pages look.
    case 'title': return p[0] === '=' && p.length > 1 ? BROWSERS.has(w.process) && pageTitle(w.title).toLowerCase() === p.slice(1) : wholeWord(w.title.toLowerCase(), p)
    case 'site': return site !== null && (site === p || (p.length > 2 && site.startsWith(p + ' ')) || (p === 'reddit' && site.startsWith('r/')))
    case 'domain': {
      if (!tab) return false
      const slash = p.indexOf('/')
      const host = slash < 0 ? p : p.slice(0, slash)
      const path = slash < 0 ? '' : p.slice(slash)
      const at = tab.path.toLowerCase()
      // "youtube.com/$" is the start page alone.
      return (tab.domain === host || tab.domain.endsWith('.' + host)) && (path.endsWith('$') ? at === path.slice(0, -1) : at.startsWith(path))
    }
  }
}

const SOURCE_ORDER = { correction: 0, user: 1, default: 2 }
const FIELD_ORDER = { domain: 0, title: 1, site: 2, path: 3, process: 4 }
const NAMES: Record<string, string> = { x: 'X', tiktok: 'TikTok', onenote: 'OneNote', tumonline: 'TUMonline', youtube: 'YouTube', '=youtube': 'YouTube start page', 'youtube.com/$': 'YouTube start page', 'youtube.com/feed': 'YouTube start page', '#shorts': 'YouTube Shorts', 'youtube.com/shorts': 'YouTube Shorts', 'code.exe': 'VS Code', 'windowsterminal.exe': 'Terminal', 'steamwebhelper.exe': 'Steam', 'cmd.exe': 'Terminal', 'powershell.exe': 'Terminal', 'zen.exe': 'Zen', 'sumatrapdf.exe': 'SumatraPDF', 'acrord32.exe': 'Acrobat', 'onenoteim.exe': 'OneNote', 'winword.exe': 'Word', 'excel.exe': 'Excel', 'powerpnt.exe': 'PowerPoint', 'msedge.exe': 'Edge', 'epicgameslauncher.exe': 'Epic Games' }

export function nameOf(raw: string): string {
  const known = NAMES[raw]
  if (known) return known
  const s = raw.replace(/\.exe$/, '').replace(/\.(com|tv|org|net|de)(\/.*)?$/, '').replace(/^.*\./, '').trim()
  return NAMES[s] ?? (s ? s[0]!.toUpperCase() + s.slice(1) : raw)
}

/** More specific and more personal rules win. Unknown apps are neutral and left to the screenshot check. */
export function classify(w: Pick<WindowInfo, 'hwnd' | 'process' | 'path' | 'title'>, rules: Rule[], subject: string, tab: TabInfo | null = null): Classified {
  const browser = BROWSERS.has(w.process)
  const site = browser ? siteOf(w.title) : null
  const t = browser ? tab : null
  const rule = rules
    // A known address says more than a title, which a video shares with the start page while it loads.
    .filter((r) => (r.subject === undefined || r.subject === subject) && !(t && r.pattern[0] === '=') && matches(r, w, site, t))
    .sort((a, b) => SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source] || FIELD_ORDER[a.field] - FIELD_ORDER[b.field])[0] ?? null
  const byProcess = !rule || rule.field === 'process' || rule.field === 'path'
  // A browser window is known by its site, everything else by its app.
  const knownSite = site !== null && site.length > 0 && site.length <= 24 ? site : null
  const label = byProcess ? (browser && knownSite ? nameOf(knownSite) : nameOf(w.process)) : nameOf(rule.pattern)
  return {
    hwnd: w.hwnd, process: w.process, title: w.title,
    cls: rule?.cls ?? 'neutral',
    key: byProcess ? (browser && site ? `page:${site}` : `process:${w.process}`) : `${rule.field}:${rule.pattern}`,
    label, rule, site, browser
  }
}

/** Pages that never end. Whoever scrolls there for long is not looking for something. */
const FEEDS = /^(instagram|tiktok|reddit|x|twitter|facebook|threads|linkedin|pinterest|tumblr|bluesky|9gag|youtube shorts|youtube start page)$/i
export const isFeed = (c: Classified) => c.browser && (FEEDS.test(c.label) || (c.site !== null && (FEEDS.test(c.site) || c.site.startsWith('r/'))))

/** "Analysis 1, sheet 8" and "Analysis 1, sheet 9" share the subject "analysis 1". */
export const subjectOf = (goal: string) => goal.split(/[,;:–—]| - /)[0]!.trim().toLowerCase()

/** What a study mode counts as work, for the subject of its goal. */
export const modeRules = (work: string[], subject: string): Rule[] => work.map((w) => {
  const pattern = w.toLowerCase().replace(/^https?:\/\/(www\.)?/, '')
  const field = pattern.endsWith('.exe') ? 'process' : /^[\w-]+(\.[\w-]+)+(\/|$)/.test(pattern) ? 'domain' : 'title'
  return { id: `m:${pattern}`, field, pattern, cls: 'work', source: 'correction', subject }
})

/** Turns "this is part of my goal" into a rule that is as narrow as it can be. */
export function correctionRule(c: Classified, subject: string, cls: ActivityClass): Rule {
  const [field, pattern] = c.browser
    ? (['title', pageTitle(c.title).slice(0, 200) || c.process] as const)
    : (['process', c.process] as const)
  return { id: `c:${subject}:${field}:${pattern}`, field, pattern, cls, source: 'correction', subject }
}
