/** A plain "um" is also a German word, so it only goes when a pause follows it. */
const FILLERS = /(^|[\s,])(?:u+h+m*|u{2,}m+|u+m{2,}|um(?=[,.…])|e+r+m+|h+m+|mhm|ä+h+m*|ö+h+m*|e+hm+)(?=[\s,.!?…]|$),?/giu

/** Only punctuation, spacing and filler sounds. Words that carry meaning are never touched. */
export function cleanUp(text: string): string {
  let t = text.replace(/\s+/g, ' ').trim()
  t = t.replace(FILLERS, '$1').replace(/\s+/g, ' ').replace(/\s+([,.!?;:])/g, '$1').replace(/,{2,}/g, ',').replace(/([.!?]),/g, '$1').replace(/^[\s,]+/, '').replace(/,\s*$/, '').trim()
  if (!t) return ''
  t = t[0]!.toUpperCase() + t.slice(1)
  t = t.replace(/([.!?]\s+)(\p{Ll})/gu, (_, a: string, b: string) => a + b.toUpperCase())
  return /[.!?…:;)"“”]$/.test(t) ? t : `${t}.`
}
