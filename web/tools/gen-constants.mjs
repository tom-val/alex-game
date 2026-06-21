#!/usr/bin/env node
// Generate src/game/data-index.ts from the original data.h / a45.h so the port
// can reference datafile objects by index exactly like the C (data[ENEMY1_01],
// data[frames[frame] + hit_offset], ...).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DATA = path.resolve(ROOT, '..', 'alex4src', 'data')

function parse(file) {
  const out = []
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^#define\s+([A-Za-z_][A-Za-z0-9_]*)\s+(\d+)/)
    if (m) out.push([m[1], Number(m[2])])
  }
  return out
}

function emit(name, entries) {
  const body = entries.map(([k, v]) => `  ${k}: ${v},`).join('\n')
  return `export const ${name} = {\n${body}\n} as const\n`
}

const data = parse(path.join(DATA, 'data.h'))
const a45 = parse(path.join(DATA, 'a45.h'))

const header = `// AUTO-GENERATED from alex4src/data/{data,a45}.h by tools/gen-constants.mjs.
// Datafile object indices, used to reference sprites/objects like the original C.
`
fs.writeFileSync(
  path.join(ROOT, 'src', 'game', 'data-index.ts'),
  header + '\n' + emit('D', data) + '\n' + emit('A45', a45),
)
console.log(`data-index.ts: ${data.length} D constants, ${a45.length} A45 constants`)
