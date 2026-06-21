// Drive the campaign flow headlessly and dump key screens (let's-go banner,
// end-of-level tally) to PNGs for visual verification.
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
import { MAP_EXIT } from '../src/game/map.ts'
import { key, KEY } from '../src/engine/input.ts'
import { tick } from '../src/engine/timer.ts'

const a = loadNodeAssets()
{ // EXIT at level 0 spawn
  const m = a.maps[0]; const dv = new DataView(m.buffer, m.byteOffset, m.byteLength)
  const sx = dv.getInt32(6 + 88, true), sy = dv.getInt32(6 + 92, true)
  const cell = sx + sy * dv.getInt32(6 + 64, true)
  m[6 + 96 + cell * 4 + 2] = MAP_EXIT
}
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
const gen = doMainMenu(swap, a)

function crc32(b: Uint8Array) { let c = ~0; for (let i = 0; i < b.length; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)) } return ~c >>> 0 }
function chunk(t: string, d: Uint8Array) { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, cr]) }
function dump(file: string, scale = 4) {
  const W = 160 * scale, H = 120 * scale, rgba = Buffer.alloc(W * H * 4)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const idx = swap.data[(y / scale | 0) * 160 + (x / scale | 0)]; const [r, g, b] = pal[idx]; const o = (y * W + x) * 4; rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255 }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]); const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 6
  const raw = Buffer.alloc((W * 4 + 1) * H); for (let y = 0; y < H; y++) { raw[y * (W * 4 + 1)] = 0; rgba.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4) }
  fs.writeFileSync(file, Buffer.concat([sig, chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]))
}

let frames = 0
function pump(n: number, inject?: (i: number) => void) { for (let i = 0; i < n; i++) { inject?.(i); tick(); gen.next(); frames++ } }

key.fill(false)
pump(30, () => key.fill(false))            // fade-in + arm
pump(8, () => { key.fill(false); key[KEY.ALT] = true })  // select START GAME
pump(60, () => key.fill(false))            // fade-out + let's-go banner begins
dump('/tmp/alex_letsgo.png'); console.log(`let's-go @${frames}`)
pump(140, () => key.fill(false))           // finish let's-go, win at spawn, cutscene scrolls in
dump('/tmp/alex_cutscene.png'); console.log(`cutscene @${frames} score=${game.player.score}`)
