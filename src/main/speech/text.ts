/** A plain "um" is also a German word, so it only goes when a pause follows it. */
const FILLERS = /(^|[\s,])(?:u+h+m*|u{2,}m+|u+m{2,}|um(?=[,.…])|e+r+m+|h+m+|mhm|ä+h+m*|ö+h+m*|e+hm+)(?=[\s,.!?…]|$),?/giu

/** Only as words of their own between two pauses, so "a new line of work" stays. */
const BREAKS: [RegExp, string][] = [[/(^|[.,!?;:])\s*(?:new paragraph|neuer absatz)(?:[.,!?;:]\s*|$)/giu, '\n\n'], [/(^|[.,!?;:])\s*(?:new line|neue zeile)(?:[.,!?;:]\s*|$)/giu, '\n']]

/** Only punctuation, spacing, filler sounds and spoken line breaks. Other words are never touched. */
export function cleanUp(text: string): string {
  let t = text.replace(/\s+/g, ' ').trim()
  t = t.replace(FILLERS, '$1').replace(/\s+/g, ' ').replace(/\s+([,.!?;:])/g, '$1').replace(/,{2,}/g, ',').replace(/([.!?]),/g, '$1').replace(/^[\s,]+/, '').replace(/,\s*$/, '').trim()
  if (!t) return ''
  for (const [spoken, mark] of BREAKS) t = t.replace(spoken, (_, a: string) => (a === ',' ? '' : a) + mark)
  t = t.replace(/^\n+/, '')
  if (!t) return ''
  t = t[0]!.toUpperCase() + t.slice(1)
  t = t.replace(/((?:[.!?]\s+)|\n)(\p{Ll})/gu, (_, a: string, b: string) => a + b.toUpperCase())
  return /[.!?…:;)"“”\n]$/.test(t) ? t : `${t}.`
}
