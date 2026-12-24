// Downloads models into the app data folder from the command line: node scripts/get-model.mjs qwen3.5-2b
import { join } from 'node:path'
import { download, MODELS } from '../src/main/models/store.ts'

const dir = join(process.env.APPDATA, 'Iris', 'models')
await Promise.all(
  process.argv.slice(2).map(async (id) => {
    await download(dir, MODELS.find((m) => m.id === id), () => {}, new AbortController().signal)
    console.log('ready', id)
  })
)
