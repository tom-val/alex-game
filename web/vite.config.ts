import { defineConfig, type Plugin } from 'vite'
import { copyFileSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

// The chiptune3 AudioWorklet (emitted by Vite) does `import './libopenmpt.worklet.js'`,
// but Vite doesn't follow that internal worklet import — copy the 1.5MB libopenmpt
// worklet next to the emitted chiptune3 worklet so music works in the build.
function copyLibopenmptWorklet(): Plugin {
  return {
    name: 'copy-libopenmpt-worklet',
    apply: 'build',
    closeBundle() {
      const src = resolve(here, 'node_modules/chiptune3/libopenmpt.worklet.js')
      const dst = resolve(here, 'dist/assets/libopenmpt.worklet.js')
      mkdirSync(dirname(dst), { recursive: true })
      copyFileSync(src, dst)
    },
  }
}

// Relative base so the build can be served from any subpath (e.g. GitHub Pages).
export default defineConfig({
  base: './',
  plugins: [copyLibopenmptWorklet()],
  // chiptune3 loads an AudioWorklet via new URL(..., import.meta.url); excluding
  // it from pre-bundling keeps that resolution working in dev.
  optimizeDeps: { exclude: ['chiptune3'] },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
})
