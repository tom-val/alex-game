// M10 verification: high-score table logic (qualify/sort/enter/reset) + render
// the scores screen by driving the menu to it.
import fs from 'node:fs'
import zlib from 'node:zlib'
import { loadNodeAssets } from './node-assets.mts'
import { createBitmap, type BITMAP } from '../src/engine/bitmap.ts'
import { setOrgPal, setPalette, type RGB } from '../src/engine/palette.ts'
import { game } from '../src/game/state.ts'
import { makePlayer } from '../src/game/player.ts'
import { makeActorObj } from '../src/game/actor.ts'
import { initControl } from '../src/game/control.ts'
import { makeBullets } from '../src/game/bullet.ts'
import { makeParticles } from '../src/game/particle.ts'
import { initFlow, doMainMenu } from '../src/game/flow.ts'
import { makeTable, resetTable, sortTable, qualify, enterTable, type Thisc } from '../src/game/hiscore.ts'
import { key, KEY } from '../src/engine/input.ts'
import { tick } from '../src/engine/timer.ts'

const checks: [string, boolean][] = []

// --- pure logic ---
{
  const t = makeTable()
  resetTable(t, 'alex', 25000, 5000)
  sortTable(t)
  checks.push(['reset+sort: top is highest (25000), bottom lowest (5000)', t[0].score === 25000 && t[4].score === 5000])
  checks.push(['reset: descending order', t.every((e, i) => i === 0 || t[i - 1].score >= e.score)])
  checks.push(['qualify: a 30000 score qualifies', qualify(t, { name: 'X', score: 30000, level: 9 })])
  checks.push(['qualify: a 0 score never qualifies', !qualify(t, { name: 'X', score: 0, level: 1 })])
  checks.push(['qualify: below the lowest does not qualify', !qualify(t, { name: 'X', score: 100, level: 1 })])
  const post: Thisc = { name: 'NEO', score: 99999, level: 12 }
  enterTable(t, post)
  sortTable(t)
  checks.push(['enter: new top score lands at #1', t[0].name === 'NEO' && t[0].score === 99999])
  checks.push(['enter: table still 5 entries', t.length === 5])
}

// --- render the scores screen via the menu ---
const a = loadNodeAssets()
const rawPal = a.palette as [number, number, number][]
const s6 = (v: number) => Math.round((v * 255) / 63)
const pal = rawPal.map(([r, g, b]) => [s6(r), s6(g), s6(b)]); pal[0] = [0, 0, 0]; pal[254] = [255, 255, 255]; pal[255] = [0, 0, 0]
setOrgPal(a.palette)
const live: RGB[] = a.palette.map((c) => [c[0], c[1], c[2]] as RGB); live[0] = [0, 0, 0]; live[254] = [63, 63, 63]; live[255] = [0, 0, 0]
setPalette(live)
game.data = a.data; game.dataByIndex = a.dataByIndex; game.map = null
game.player = makePlayer(a.dataByIndex); game.ctrl = initControl()
game.bullets = makeBullets(); game.particles = makeParticles()
game.actors = Array.from({ length: 64 }, () => makeActorObj(a.dataByIndex)); game.actors[0] = game.player.actor
initFlow(a)

const swap = createBitmap(160, 120)
function dump(file: string, scale = 4) {
  const W = 160 * scale, H = 120 * scale, rgba = Buffer.alloc(W * H * 4)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const idx = swap.data[(y / scale | 0) * 160 + (x / scale | 0)]; const [r, g, b] = pal[idx]; const o = (y * W + x) * 4; rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255 }
  const crc32 = (b: Uint8Array) => { let c = ~0; for (let i = 0; i < b.length; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)) } return ~c >>> 0 }
  const chunk = (t: string, d: Uint8Array) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, cr]) }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]); const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 6
  const raw = Buffer.alloc((W * 4 + 1) * H); for (let y = 0; y < H; y++) { raw[y * (W * 4 + 1)] = 0; rgba.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4) }
  fs.writeFileSync(file, Buffer.concat([sig, chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]))
}

const gen = doMainMenu(swap, a)
let threw = false
try {
  const pump = (n: number, inj?: (i: number) => void) => { for (let i = 0; i < n; i++) { inj?.(i); tick(); gen.next() } }
  key.fill(false)
  pump(30, () => key.fill(false))                    // fade-in + arm
  pump(2, () => { key.fill(false); key[KEY.DOWN] = true })  // move to HIGH SCORES
  pump(6, () => key.fill(false))                     // release + re-arm
  pump(4, () => { key.fill(false); key[KEY.ALT] = true })   // select -> GS_SCORES
  pump(60, () => key.fill(false))                    // fade out + scores fade in
  dump('/tmp/alex_scores.png')
  checks.push(['reached scores screen via menu (no crash)', true])
} catch (e) {
  threw = true
  console.log('threw:', (e as Error).message, '\n', (e as Error).stack)
  checks.push(['reached scores screen via menu (no crash)', false])
}

console.log('\n--- results ---')
let ok = true
for (const [name, pass] of checks) { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`); if (!pass) ok = false }
console.log(ok ? '\nALL PASS' : '\nSOME FAILED')
process.exit(ok && !threw ? 0 : 1)
