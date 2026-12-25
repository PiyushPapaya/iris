/** Compares and repairs words. Used after dictation, for spoken commands and to measure both. */
export const plain = (s: string): string => s.toLowerCase().replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').normalize('NFD').replace(/\p{M}/gu, '')
export const wordsOf = (s: string): string[] => plain(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean)

/** Fewest insertions, deletions and replacements between two lists or words. */
export function edits(a: ArrayLike<string>, b: ArrayLike<string>): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)))
    row = next
  }
  return row[b.length]!
}

const ONES = ['null', 'eins', 'zwei', 'drei', 'vier', 'fuenf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwoelf', 'dreizehn', 'vierzehn', 'fuenfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn']
const TENS = ['', '', 'zwanzig', 'dreissig', 'vierzig', 'fuenfzig', 'sechzig', 'siebzig', 'achtzig', 'neunzig']
/** 21 becomes einundzwanzig. */
export function numberWord(n: number): string {
  if (n < 20) return ONES[n]!
  if (n < 100) return (n % 10 ? `${n % 10 === 1 ? 'ein' : ONES[n % 10]!}und` : '') + TENS[Math.floor(n / 10)]!
  if (n < 1000) return `${n < 200 ? 'ein' : ONES[Math.floor(n / 100)]!}hundert${n % 100 ? numberWord(n % 100) : ''}`
  return `${n < 2000 ? 'ein' : numberWord(Math.floor(n / 1000))}tausend${n % 1000 ? numberWord(n % 1000) : ''}`
}
/** "10" and "zehn" are the same word, and so are "%" and "Prozent". */
const spoken = (s: string) => wordsOf(s.replace(/%/g, ' Prozent ').replace(/\bdB\b/g, 'Dezibel').replace(/(\d)\.(?=\d{3}\b)/g, '$1')).map((w) => (/^\d{1,6}$/.test(w) ? numberWord(Number(w)) : w))

/** Word errors against what should have been written. */
export function wordErrors(want: string, got: string): { errors: number; words: number } {
  const [a, b] = [spoken(want), spoken(got)]
  return { errors: edits(a, b), words: a.length }
}

/** Names and technical words that came out as something else, for the user to choose from. */
export function misheard(want: string, got: string): OwnWord[] {
  const a = want.split(/\s+/).map((w) => w.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, ''))
  const b = got.split(/\s+/).map((w) => w.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, ''))
  // The cheapest way to turn one into the other says which words belong together.
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_x, j) => (i === 0 ? j : j === 0 ? i : 0)))
  const cost = (i: number, j: number) => { const [x, y] = [plain(a[i - 1]!), plain(b[j - 1]!)]; return x === y ? 0 : 0.5 + edits(x, y) / Math.max(x.length, y.length, 1) }
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost(i, j))
  const out: OwnWord[] = []
  for (let i = a.length, j = b.length; i > 0 && j > 0;) {
    const c = cost(i, j)
    if (d[i]![j] === d[i - 1]![j - 1]! + c) {
      if (c > 0 && a[i - 1]!.length >= 5 && /^\p{Lu}/u.test(a[i - 1]!) && b[j - 1]!.length >= 4) out.unshift({ word: a[i - 1]!, heard: b[j - 1]! })
      i--
      j--
    } else if (d[i]![j] === d[i - 1]![j]! + 1) i--
    else j--
  }
  return out
}

export interface OwnWord { word: string; heard: string }
/** Shorter words look too much like others to be guessed. */
const SHORTEST = 5

/** Puts the user's own words where the model wrote something that is nearly the same. */
export function correct(text: string, own: OwnWord[]): string {
  if (own.length === 0) return text
  const parts = text.split(/([\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*)/u)
  // Odd places are words, even places what stands between them.
  for (let i = 1; i < parts.length; i += 2) {
    let hit: { word: string; n: number; d: number } | null = null
    for (const n of [3, 2, 1]) {
      if (i + 2 * (n - 1) >= parts.length || !Array.from({ length: n - 1 }, (_, k) => parts[i + 2 * k + 1]).every((gap) => gap === ' ')) continue
      const said = Array.from({ length: n }, (_, k) => plain(parts[i + 2 * k]!)).join('').replace(/[^\p{L}\p{N}]/gu, '')
      for (const o of own) {
        const d = distance(said, o, n)
        if (d !== null && (!hit || d < hit.d)) hit = { word: o.word, n, d }
      }
    }
    if (!hit) continue
    // The ending of a compound or a genitive stays as it was said.
    parts.splice(i, 2 * hit.n - 1, hit.word)
  }
  return parts.join('')
}
function distance(said: string, o: OwnWord, n: number): number | null {
  const tight = (s: string) => plain(s).replace(/[^\p{L}\p{N}]/gu, '')
  if (o.heard.split(',').some((h) => h.trim() && tight(h) === said)) return 0
  const want = tight(o.word)
  if (said === want) return 0
  if (want.length < SHORTEST || said[0] !== want[0]) return null
  const d = edits(said, want)
  // One letter in six may differ. Words that were torn apart must fit better.
  return d <= Math.floor(want.length / (n > 1 ? 8 : 6)) || sounds(said) === sounds(want) && d <= want.length / 3 ? d : null
}
/** How a word roughly sounds in German: letters that sound alike become one, vowels only count at the start. */
export function sounds(s: string): string {
  return s.replace(/ph/g, 'f').replace(/th|dt|d/g, 't').replace(/sch|sh/g, '8').replace(/ck|qu|x|g|q|c/g, 'k').replace(/[wv]/g, 'f').replace(/b/g, 'p').replace(/z/g, 's').replace(/m/g, 'n').replace(/h/g, '').replace(/(?!^)[aeiouyj]/g, '').replace(/(.)\1+/g, '$1')
}
