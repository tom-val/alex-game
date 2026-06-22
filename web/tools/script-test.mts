// Headless verification of M9: run the real intro + outro cutscene scripts
// through the VM to completion (no crash), and dump a frame to PNG.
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
import { initFlow, playScript } from '../src/game/flow.ts'
import { key } from '../src/engine/input.ts'
import { tick } from '../src/engine/timer.ts'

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

function crc32(b: Uint8Array) { let c = ~0; for (let i = 0; i < b.length; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)) } return ~c >>> 0 }
function chunk(t: string, d: Uint8Array) { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, cr]) }
function dump(file: string, scale = 4) {
  const W = 160 * scale, H = 120 * scale, rgba = Buffer.alloc(W * H * 4)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const idx = swap.data[(y / scale | 0) * 160 + (x / scale | 0)]; const [r, g, b] = pal[idx]; const o = (y * W + x) * 4; rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255 }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]); const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 6
  const raw = Buffer.alloc((W * 4 + 1) * H); for (let y = 0; y < H; y++) { raw[y * (W * 4 + 1)] = 0; rgba.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4) }
  fs.writeFileSync(file, Buffer.concat([sig, chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]))
}

// Run a whole script, capturing the frame at `snapAt` ticks. Returns {ticks, ret}.
function runWhole(text: string, snap?: { at: number; file: string }) {
  key.fill(false)
  const gen = playScript(swap, a, text)
  let ticks = 0, ret: number | undefined
  for (;;) {
    if (snap && ticks === snap.at) dump(snap.file)
    tick()
    const r = gen.next()
    ticks++
    if (r.done) { ret = r.value as number; break }
    if (ticks > 100000) { ret = -999; break } // safety
  }
  return { ticks, ret }
}

const checks: [string, boolean][] = []
let threw = false
try {
  const intro = runWhole(a.scripts.intro, { at: 120, file: '/tmp/alex_intro.png' })
  console.log(`intro: ${intro.ticks} ticks, ret=${intro.ret}`)
  checks.push(['intro runs to completion (ret 0)', intro.ret === 0])
  checks.push(['intro consumed a sensible number of ticks (50..30000)', intro.ticks > 50 && intro.ticks < 30000])

  const outro = runWhole(a.scripts.outro, { at: 200, file: '/tmp/alex_outro.png' })
  console.log(`outro: ${outro.ticks} ticks, ret=${outro.ret}`)
  checks.push(['outro runs to completion (ret 0)', outro.ret === 0])
} catch (e) {
  threw = true
  console.log('script VM threw:', (e as Error).message, '\n', (e as Error).stack)
}
checks.push(['script VM ran without throwing', !threw])

console.log('\n--- results ---')
let ok = true
for (const [name, pass] of checks) { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`); if (!pass) ok = false }
console.log(ok ? '\nALL PASS' : '\nSOME FAILED')
process.exit(ok ? 0 : 1)
