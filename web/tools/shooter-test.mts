// M7 verification: run the shooter stage headlessly — init, spawn waves, fire,
// collisions, render — without crashing; dump an action frame to PNG.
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
import { runShooter } from '../src/shooter/shooter.ts'
import { generateExplosions } from '../src/shooter/explosions.ts'
import { key, KEY } from '../src/engine/input.ts'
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

const checks: [string, boolean][] = []

// explosion frame generation is deterministic + non-empty
{
  const frames = generateExplosions()
  const nonEmpty = frames.filter((f) => f.data.some((v) => v !== 0)).length
  checks.push(['explosion frames generate (32, mostly non-empty)', frames.length === 32 && nonEmpty > 10])
}

let threw = false
let ticks = 0
let ended = false
try {
  const gen = runShooter(swap, a, { hiScore: function* () {} })
  key.fill(false)
  for (let i = 0; i < 8000; i++) {
    // drive the ship in from the left and hold fire; bob vertically
    key[KEY.RIGHT] = i < 120
    key[KEY.ALT] = true
    key[KEY.DOWN] = (i % 200) < 60
    key[KEY.UP] = (i % 200) >= 120 && (i % 200) < 180
    tick()
    const r = gen.next()
    ticks++
    if (i === 900) dump('/tmp/alex_shooter.png')
    if (r.done) { ended = true; break }
  }
  // it should run a real game (waves, combat) then end cleanly at game-over
  checks.push(['shooter ran a real game (1000+ ticks of waves/combat)', ticks >= 1000])
  checks.push(['shooter reached game-over and returned cleanly', ended && ticks < 8000])
} catch (e) {
  threw = true
  console.log('shooter threw:', (e as Error).message, '\n', (e as Error).stack)
}
checks.push(['shooter ran without throwing', !threw])

console.log(`ran ${ticks} ticks`)
console.log('\n--- results ---')
let ok = true
for (const [name, pass] of checks) { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`); if (!pass) ok = false }
console.log(ok ? '\nALL PASS' : '\nSOME FAILED')
process.exit(ok ? 0 : 1)
