// Pins model files (revision, size, SHA-256) into src/shared/models.json.
// Run by hand when a model is added or updated: node scripts/model-manifest.mjs
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const VLM = /^onnx\/(decoder_model_merged|embed_tokens|vision_encoder)_q4f16\.onnx/
const models = [
  { id: 'qwen3.5-2b', kind: 'judge', label: 'Qwen3.5 2B', repo: 'onnx-community/Qwen3.5-2B-ONNX-OPT', onnx: VLM },
  { id: 'lfm3-vl-2b', kind: 'judge', label: 'LFM3-VL 2B', repo: 'onnx-community/LFM3-VL-2B-ONNX', onnx: VLM },
  { id: 'qwen3.5-0.8b', kind: 'judge', label: 'Qwen3.5 0.8B', repo: 'onnx-community/Qwen3.5-0.8B-ONNX-OPT', onnx: VLM },
  { id: 'parakeet-v3', kind: 'speech', label: 'Parakeet v3', repo: 'istupakov/parakeet-tdt-0.6b-v3-onnx', onnx: /^(encoder-model|decoder_joint-model)\.int8\.onnx$|^nemo128\.onnx$/ },
  // It needs the same small file that turns sound into bands, which its own page does not offer.
  { id: 'canary-1b-v2', kind: 'speech', label: 'Canary 1B v2', repo: 'istupakov/canary-1b-v2-onnx', onnx: /^(encoder|decoder)-model\.int8\.onnx$/, borrow: ['parakeet-v3', 'nemo128.onnx'] }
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
  models.map(async ({ onnx, borrow, ...m }) => {
    const { sha } = await json(`https://huggingface.co/api/models/${m.repo}`)
    const tree = await json(`https://huggingface.co/api/models/${m.repo}/tree/${sha}?recursive=true`)
    if (verbose) console.log(m.repo, tree.filter((f) => f.path.startsWith('onnx/')).map((f) => `${f.path}:${Math.round(f.size / 1e6)}`).join(' '))
    const files = tree
      .filter((f) => f.type === 'file' && (onnx.test(f.path) || /^[^/]+\.(json|jinja|txt)$/.test(f.path)))
      .map((f) => ({ path: f.path, size: f.size, sha256: f.lfs?.oid ?? null }))
    return { ...m, revision: sha, borrow, files }
  })
)
for (const m of out) {
  if (m.borrow) {
    const other = out.find((o) => o.id === m.borrow[0])
    m.files.push({ ...other.files.find((f) => f.path === m.borrow[1]), from: { repo: other.repo, revision: other.revision } })
  }
  delete m.borrow
  m.size = m.files.reduce((n, f) => n + f.size, 0)
}
writeFileSync(join(import.meta.dirname, '..', 'src', 'shared', 'models.json'), JSON.stringify(out, null, 2) + '\n')
for (const m of out) console.log(m.id, (m.size / 1e6).toFixed(0) + ' MB', m.files.map((f) => f.path).join(' '))
