import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import manifest from '../../shared/models.json' with { type: 'json' }

export interface ModelFile {
  path: string
  size: number
  sha256: string | null
  /** For a small file that only another model's page offers. */
  from?: { repo: string; revision: string }
}
export interface ModelInfo {
  id: string
  kind: string
  label: string
  repo: string
  revision: string
  size: number
  files: ModelFile[]
}
/** Finds the language itself. The other one is told which language it hears. */
export const SPEECH_MODEL = 'parakeet-v3'
export const FIXED_SPEECH_MODEL = 'canary-1b-v2'
export const MODELS = manifest as ModelInfo[]

const sizeOf = (p: string) => stat(p).then((s) => s.size, () => 0)

export async function isInstalled(dir: string, m: ModelInfo): Promise<boolean> {
  for (const f of m.files) if ((await sizeOf(join(dir, m.id, f.path))) !== f.size) return false
  return true
}

async function sha256(path: string): Promise<string> {
  const h = createHash('sha256')
  for await (const chunk of createReadStream(path)) h.update(chunk as Buffer)
  return h.digest('hex')
}

/** Downloads missing files with resume, and verifies checksums before a file gets its final name. */
export async function download(dir: string, m: ModelInfo, onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<void> {
  let finished = 0
  for (const f of m.files) {
    const out = join(dir, m.id, f.path)
    if ((await sizeOf(out)) === f.size) {
      finished += f.size
      onProgress(finished, m.size)
      continue
    }
    await mkdir(dirname(out), { recursive: true })
    const part = out + '.part'
    for (let attempt = 0; ; attempt++) {
      try {
        const have = await sizeOf(part)
        if (have > f.size) await rm(part)
        else if (have < f.size) {
          const res = await fetch(`https://huggingface.co/${(f.from ?? m).repo}/resolve/${(f.from ?? m).revision}/${f.path}`, {
            headers: have ? { Range: `bytes=${have}-` } : {},
            signal
          })
          if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
          const append = have > 0 && res.status === 206
          let got = append ? have : 0
          const body = Readable.fromWeb(res.body as import('node:stream/web').ReadableStream)
          body.on('data', (c: Buffer) => onProgress(finished + (got += c.length), m.size))
          await pipeline(body, createWriteStream(part, { flags: append ? 'a' : 'w' }), { signal })
        }
        if ((await sizeOf(part)) !== f.size) throw new Error('incomplete download')
        if (f.sha256 && (await sha256(part)) !== f.sha256) {
          await rm(part)
          throw new Error('checksum mismatch')
        }
        await rename(part, out)
        break
      } catch (e) {
        if (signal.aborted || attempt >= 8) throw e
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)))
      }
    }
    finished += f.size
    onProgress(finished, m.size)
  }
}
