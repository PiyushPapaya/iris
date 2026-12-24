// npm run bench:judge -- qwen3.5-2b [width]
import { spawnSync } from 'node:child_process'
import electron from 'electron'
const env = { ...process.env, IRIS_BENCH: process.argv[2] ?? 'qwen3.5-2b', IRIS_BENCH_WIDTH: process.argv[3] ?? '1280' }
if (!process.argv.includes('--no-build')) spawnSync('npx', ['electron-vite', 'build', '--logLevel', 'error'], { env, stdio: 'inherit', shell: true })
process.exit(spawnSync(electron, ['out/main/bench.js'], { env, stdio: 'inherit' }).status ?? 1)
