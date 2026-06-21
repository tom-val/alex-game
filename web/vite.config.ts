import { defineConfig } from 'vite'

// Relative base so the build can be served from any subpath (e.g. GitHub Pages).
export default defineConfig({
  base: './',
  // chiptune3 loads an AudioWorklet via new URL(..., import.meta.url); excluding
  // it from pre-bundling keeps that resolution working in dev.
  optimizeDeps: { exclude: ['chiptune3'] },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
})
