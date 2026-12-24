// Pins model files (revision, size, SHA-256) into src/shared/models.json.
// Run by hand when a model is added or updated: node scripts/model-manifest.mjs
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const VLM = /^onnx\/(decoder_model_merged|embed_tokens|vision_encoder)_q4f16\.onnx/
const models = [
  { id: 'qwen3.5-2b', kind: 'judge', label: 'Qwen3.5 2B', repo: 'onnx-community/Qwen3.5-2B-ONNX-OPT', onnx: VLM },
  { id: 'lfm3-vl-2b', kind: 'judge', label: 'LFM3-VL 2B', repo: 'onnx-community/LFM3-VL-2B-ONNX', onnx: VLM },
  { id: 'qwen3.5-0.8b', kind: 'judge', label: 'Qwen3.5 0.8B', repo: 'onnx-community/Qwen3.5-0.8B-ONNX-OPT', onnx: VLM },
  { id: 'whisper-base', kind: 'whisper', label: 'Whisper base', repo: 'onnx-community/whisper-base', onnx: /^onnx\/(encoder_model|decoder_model_merged_q4)\.onnx/ },
  { id: 'whisper-small', kind: 'whisper', label: 'Whisper small', repo: 'onnx-community/whisper-small', onnx: /^onnx\/(encoder_model_fp16|decoder_model_merged_q4)\.onnx/ }
]
const verbose = process.argv.includes('-v')

async function json(url) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return await r.json()
    } catch (e) {
      if (i === 6) throw new Error(`${url}: ${e.message}`)
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)))
    }
  }
}

const out = await Promise.all(
  models.map(async ({ onnx, ...m }) => {
    const { sha } = await json(`https://huggingface.co/api/models/${m.repo}`)
    const tree = await json(`https://huggingface.co/api/models/${m.repo}/tree/${sha}?recursive=true`)
    if (verbose) console.log(m.repo, tree.filter((f) => f.path.startsWith('onnx/')).map((f) => `${f.path}:${Math.round(f.size / 1e6)}`).join(' '))
    const files = tree
      .filter((f) => f.type === 'file' && (onnx.test(f.path) || /^[^/]+\.(json|jinja|txt)$/.test(f.path)))
      .map((f) => ({ path: f.path, size: f.size, sha256: f.lfs?.oid ?? null }))
    return { ...m, revision: sha, size: files.reduce((n, f) => n + f.size, 0), files }
  })
)
writeFileSync(join(import.meta.dirname, '..', 'src', 'shared', 'models.json'), JSON.stringify(out, null, 2) + '\n')
for (const m of out) console.log(m.id, (m.size / 1e6).toFixed(0) + ' MB', m.files.map((f) => f.path).join(' '))
