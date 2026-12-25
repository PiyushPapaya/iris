import { edits, plain, wordsOf } from './words'

/** Something that may be started by voice. Nothing outside this list can ever run. */
export interface Target { kind: 'answer' | 'guard' | 'command' | 'mode' | 'app'; id: string; label: string; says: string[] }
export type Understood = { kind: Target['kind']; id: string; label: string } | { kind: 'park'; text: string }

/** Words that change nothing about what is meant. */
const FILLER = new Set(['bitte', 'mal', 'please', 'den', 'die', 'das', 'der', 'dem', 'the', 'jetzt', 'now', 'ein', 'eine', 'einen', 'doch', 'app', 'programm', 'to', 'zum', 'zur'])
const bare = (s: string) => wordsOf(s).filter((w) => !FILLER.has(w)).join(' ')

/** What people say in German for the commands that Iris brings along. */
export const ALSO: Record<string, string[]> = {
  'next-tab': ['nächster Tab', 'nächsten Tab', 'Tab weiter'],
  'previous-tab': ['vorheriger Tab', 'voriger Tab', 'letzter Tab', 'Tab zurück'],
  'open-browser': ['öffne Browser', 'Browser öffnen'],
  'open-notion': ['öffne Notion'],
  'open-onenote': ['öffne OneNote'],
  'play-pause': ['Wiedergabe', 'Musik an', 'Musik aus', 'Musik stoppen', 'play music', 'stop music'],
  'volume-up': ['lauter', 'Lautstärke hoch', 'louder'],
  'volume-down': ['leiser', 'Lautstärke runter', 'quieter'],
  'scroll-down': ['nach unten', 'runter scrollen', 'scroll runter', 'weiter runter'],
  'go-back': ['geh zurück', 'eine Seite zurück', 'zurück'],
  minimize: ['minimieren', 'minimiere', 'Fenster minimieren', 'Fenster weg'],
  'start-session': ['Sitzung starten', 'starte Sitzung', 'starte eine Session', 'Session starten'],
  'take-break': ['Pause machen', 'mach Pause', 'ich brauche eine Pause', 'Pause', 'break'],
  'pause-iris': ['Iris Pause', 'Iris pausieren']
}
export const ANSWERS_SAID: Record<string, string[]> = {
  Good: ['gut', 'läuft', 'läuft gut', 'alles gut', 'passt', 'going well', 'fine'],
  Stuck: ['ich hänge', 'ich hänge fest', 'ich stecke fest', 'ich komme nicht weiter', "I'm stuck", 'schlecht'],
  'Need a break': ['Pause', 'ich brauche eine Pause', 'break', 'I need a break'],
  Yes: ['ja', 'genau', 'stimmt', 'yeah'],
  No: ['nein', 'nee', 'stimmt nicht', 'nope'],
  'Put it away': ['weg damit', 'mach es weg', 'minimieren'],
  'Leave it': ['lass es', 'lass offen', 'bleibt offen']
}

const PARK = /^\s*(?:iris[,.]?\s+)?(?:merk(?:e)? dir(?: bitte)?|notier(?:e)?(?: dir)?|notiz|gedanke|park(?:e)?(?: den| einen)? gedanken?|park(?: a| the| this)? thought|note(?: down)?|remember(?: this| that)?)\b[\s,.:;-]*(?:dass\s+)?/iu
const OPEN = /^(?:oeffnen?|starten?|open|start|launch|mache?|zeige?|gehe? zu|go to|wechsel zu)\s+(.+?)(?:\s+(?:auf|an))?$/
const OPEN_LAST = /^(.+)\s+(?:oeffnen|starten|aufmachen|anmachen)$/
const ENOUGH = 0.8
/** The second best must be clearly worse, or nothing happens. */
const CLEAR = 0.06

const alike = (a: string, b: string): number => {
  if (a === b) return 1
  const long = Math.max(a.length, b.length)
  // Short words are too close to each other to be guessed.
  return Math.min(a.length, b.length) < 5 ? 0 : 1 - edits(a, b) / long
}
/** "Outlook (classic)", "KiCad 10.0" and "Microsoft Teams" are called Outlook, KiCad and Teams. */
const called = (name: string): string[] => {
  const short = bare(name.replace(/\(.*?\)/g, ' ').replace(/\b\d+(?:\.\d+)+\b/g, ' '))
  return [...new Set([bare(name), short, short.replace(/^(?:microsoft|google) /, '')])].filter(Boolean)
}
/** Names match best as written, a little less in a short form, and as the beginning of a longer name. */
function app(said: string, name: string): number {
  const [full, ...short] = called(name)
  const joined = (s: string) => s.replace(/ /g, '')
  if (said === full || joined(said) === joined(full!)) return 1
  const best = Math.max(0, ...short.map((s) => alike(joined(said), joined(s)) - 0.02), alike(joined(said), joined(full!)) - 0.01)
  return Math.max(best, said.length >= 3 && [full!, ...short].some((s) => s.startsWith(`${said} `)) ? 0.85 : 0)
}

/** Finds what was meant, or nothing. `texts` are readings of the same sound, for example as German and as English. */
export function understand(texts: string[], targets: Target[]): Understood | null {
  for (const t of texts) {
    const m = PARK.exec(t)
    const rest = m ? t.slice(m[0].length).trim() : ''
    if (rest) return { kind: 'park', text: rest[0]!.toUpperCase() + rest.slice(1) }
  }
  const scores = new Map<string, { t: Target; score: number }>()
  for (const text of texts) {
    const whole = wordsOf(text).join(' ')
    const said = bare(text)
    if (!said) continue
    const name = (OPEN.exec(said) ?? OPEN_LAST.exec(said))?.[1]
    for (const t of targets) {
      const score = t.kind === 'app' ? (name ? app(name, t.label) : 0) : Math.max(0, ...t.says.map((s) => Math.max(alike(whole, plain(wordsOf(s).join(' '))), alike(said, bare(s)))))
      const key = `${t.kind}:${t.id}`
      if (score > (scores.get(key)?.score ?? 0)) scores.set(key, { t, score })
    }
  }
  const all = [...scores.values()].filter((s) => s.score >= ENOUGH).sort((a, b) => b.score - a.score)
  const best = all[0]
  if (!best) return null
  // An open question and the user's own list come before apps, when both fit equally well.
  const rank = ['answer', 'guard', 'command', 'mode', 'app']
  const close = all.filter((s) => best.score - s.score < CLEAR && !(best.score === 1 && s.score < 1))
  const first = Math.min(...close.map((s) => rank.indexOf(s.t.kind)))
  const left = close.filter((s) => rank.indexOf(s.t.kind) === first && s.score === Math.max(...close.filter((c) => rank.indexOf(c.t.kind) === first).map((c) => c.score)))
  if (left.length !== 1 || close.some((s) => s.t.kind === left[0]!.t.kind && s !== left[0] && left[0]!.score < 1)) return null
  const { kind, id, label } = left[0]!.t
  return { kind, id, label }
}
