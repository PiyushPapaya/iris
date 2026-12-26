import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

/** Checks build beside the program that may be running, see scripts/sim.mjs. */
const outDir = (part: string) => resolve(process.env['IRIS_OUT'] ?? 'out', part)

export default defineConfig({
  main: { build: { outDir: outDir('main'), rollupOptions: { input: { index: resolve('src/main/index.ts'), watchdog: resolve('src/main/win32/watchdog.ts'), speech: resolve('src/main/speech/worker.ts'), tabs: resolve('src/main/tabs/worker.ts'), ...(process.env['IRIS_BENCH'] ? { bench: resolve('bench/main.ts') } : {}) } } } },
  preload: { build: { outDir: outDir('preload'), rollupOptions: { input: { index: resolve('src/preload/index.ts') }, output: { format: 'cjs', entryFileNames: '[name].cjs' } } } },
  renderer: { root: 'src/renderer', plugins: [react()], build: { outDir: outDir('renderer'), emptyOutDir: true, target: 'chrome140', chunkSizeWarningLimit: 4000, rollupOptions: { input: { index: resolve('src/renderer/index.html') } } } }
})
