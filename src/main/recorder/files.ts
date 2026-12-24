import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Recording } from '../../shared/recording'

/** One JSON file per step in the app data folder. Numbers and labels only; the frame schema lets nothing else through. */
export class RecordingFiles {
  constructor(private readonly dir: string) {}
  done(): Set<string> {
    return new Set(existsSync(this.dir) ? readdirSync(this.dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : [])
  }
  save(r: Recording): void {
    if (!/^[\w-]+$/.test(r.step.id)) throw new Error('bad step name')
    mkdirSync(this.dir, { recursive: true })
    const file = join(this.dir, `${r.step.id}.json`)
    writeFileSync(`${file}.tmp`, JSON.stringify(r))
    renameSync(`${file}.tmp`, file)
  }
  clear(): void {
    rmSync(this.dir, { recursive: true, force: true })
  }
}
