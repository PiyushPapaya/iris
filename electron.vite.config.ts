import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: { build: { rollupOptions: { input: { index: resolve('src/main/index.ts'), watchdog: resolve('src/main/win32/watchdog.ts'), speech: resolve('src/main/speech/worker.ts'), tabs: resolve('src/main/tabs/worker.ts'), ...(process.env['IRIS_BENCH'] ? { bench: resolve('bench/main.ts') } : {}) } } } },
  preload: { build: { rollupOptions: { input: { index: resolve('src/preload/index.ts') }, output: { format: 'cjs', entryFileNames: '[name].cjs' } } } },
  renderer: { root: 'src/renderer', plugins: [react()], build: { target: 'chrome140', chunkSizeWarningLimit: 4000, rollupOptions: { input: { index: resolve('src/renderer/index.html') } } } }
})
