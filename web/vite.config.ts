import { defineConfig } from 'vite'

// Relative base so the build can be served from any subpath (e.g. GitHub Pages).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
})
