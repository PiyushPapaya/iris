/**
 * Zen and Firefox save their open tabs every few seconds. Iris reads the address and title of each tab from there.
 * The file also holds cookies and form data. They are never looked at and never leave this function.
 */
export interface OpenTab { domain: string; path: string; title: string; usedAt: number }

const MAGIC = 'mozLz40\0'
const MAX = 200_000_000

/** Mozilla's header, the unpacked size, then one LZ4 block. */
export function unpack(src: Buffer): Buffer {
  if (src.length < 12 || src.toString('latin1', 0, 8) !== MAGIC) throw new Error('not a session file')
  const size = src.readUInt32LE(8)
  if (size > MAX) throw new Error('session file too large')
  const out = Buffer.alloc(size)
  let i = 12
  let o = 0
  const more = () => {
    let n = 15
    let b: number
    do {
      if (i >= src.length) throw new Error('session file cut off')
      b = src[i++]!
      n += b
    } while (b === 255)
    return n
  }
  while (i < src.length) {
    const token = src[i++]!
    const literal = token >> 4 === 15 ? more() : token >> 4
    if (i + literal > src.length || o + literal > size) throw new Error('session file damaged')
    src.copy(out, o, i, i + literal)
    i += literal
    o += literal
    if (i >= src.length) break
    if (i + 2 > src.length) throw new Error('session file cut off')
    const back = src.readUInt16LE(i)
    i += 2
    const match = ((token & 15) === 15 ? more() : token & 15) + 4
    if (back === 0 || back > o || o + match > size) throw new Error('session file damaged')
    // A match may overlap what it writes, so this goes byte by byte.
    for (let k = 0; k < match; k++, o++) out[o] = out[o - back]!
  }
  if (o !== size) throw new Error('session file cut off')
  return out
}

interface SavedTab { entries?: { url?: string; title?: string }[]; index?: number; lastAccessed?: number }
export function openTabs(file: Buffer): OpenTab[] {
  const saved = JSON.parse(unpack(file).toString('utf8')) as { windows?: { isPrivate?: boolean; tabs?: SavedTab[] }[] }
  return (saved.windows ?? []).filter((w) => !w.isPrivate).flatMap((w) => w.tabs ?? []).flatMap((t): OpenTab[] => {
    const e = t.entries?.[(t.index ?? t.entries.length) - 1]
    if (!e?.url || !/^https?:/.test(e.url)) return []
    try {
      const u = new URL(e.url)
      return [{ domain: u.hostname.toLowerCase(), path: u.pathname, title: (e.title ?? '').trim(), usedAt: t.lastAccessed ?? 0 }]
    } catch {
      return []
    }
  })
}
