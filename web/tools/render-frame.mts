// Render an in-game frame (with enemies) to a PNG headlessly, to visually verify
// the actor system draws correctly. No browser involved.
import fs from 'node:fs'
import zlib from 'node:zlib'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BITMAP, createBitmap } from '../src/engine/bitmap.ts'
import type { Font, Glyph } from '../src/engine/text.ts'
import { parseMap, MAP_GUARD1, MAP_GUARD2 } from '../src/game/map.ts'
import { makePlayer, newGame, initPlayer, updatePlayer, countCollectibles } from '../src/game/player.ts'
import { initControl } from '../src/game/control.ts'
import { makeBullets, updateBulletWithMap } from '../src/game/bullet.ts'
import { makeParticles, updateParticle } from '../src/game/particle.ts'
import { makeActorObj, updateActorWithMap } from '../src/game/actor.ts'
import { initMap, checkBulletsWithEnemies, checkAlexWithEnemies, checkBulletsWithAlex } from '../src/game/combat.ts'
import { drawFrame } from '../src/game/render.ts'
import { calculateCameraPos, resetCamera } from '../src/game/camera.ts'
import { game } from '../src/game/state.ts'
import { key, KEY } from '../src/engine/input.ts'
import { tick } from '../src/engine/timer.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const A = path.resolve(__dirname, '..', 'public', 'assets')
const J = (f: string) => JSON.parse(fs.readFileSync(path.join(A, f), 'utf8'))

// palette (6-bit -> 8-bit + runtime patches)
const rawPal = J('palette.json') as [number, number, number][]
const s6 = (v: number) => Math.round((v * 255) / 63)
const pal = rawPal.map(([r, g, b]) => [s6(r), s6(g), s6(b)])
pal[0] = [0, 0, 0]; pal[254] = [255, 255, 255]; pal[255] = [0, 0, 0]

// dataByIndex
const frames = J('data.frames.json') as Record<string, { offset: number; w: number; h: number; index: number }>
const atlas = new Uint8Array(fs.readFileSync(path.join(A, 'data.atlas.bin')))
const dataByIndex: (BITMAP | undefined)[] = []
const dataByName = new Map<string, BITMAP>()
for (const [name, f] of Object.entries(frames)) {
  const b = new BITMAP(f.w, f.h, atlas.subarray(f.offset, f.offset + f.w * f.h))
  dataByIndex[f.index] = b; dataByName.set(name, b)
}

// font
const fontsJson = J('fonts.json') as Record<string, { kind: string; ranges?: { glyphs: { code: number; w: number; h: number; mono: number; bitmap?: number[][] }[] }[] }>
function buildFont(key: string): Font {
  const fdef = fontsJson[key]; const glyphs = new Map<number, Glyph>(); let height = 0
  for (const r of fdef.ranges ?? []) for (const g of r.glyphs) {
    height = Math.max(height, g.h)
    if (g.mono && g.bitmap) {
      const mono = new Uint8Array(g.w * g.h)
      for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) mono[y * g.w + x] = g.bitmap[y][x]
      glyphs.set(g.code, { w: g.w, h: g.h, mono })
    }
  }
  return { height, glyphs }
}
const font = buildFont('data:THE_FONT')

const maps = (J('maps.raw.json') as { type: string; data: string }[]).filter((o) => o.type === 'MAP ')

function setup(level: number) {
  const map = parseMap(Uint8Array.from(Buffer.from(maps[level].data, 'base64')))
  game.data = dataByName; game.dataByIndex = dataByIndex; game.map = map
  game.player = makePlayer(dataByIndex); game.ctrl = initControl()
  game.bullets = makeBullets(); game.particles = makeParticles()
  game.actors = Array.from({ length: 64 }, () => makeActorObj(dataByIndex))
  game.actors[0] = game.player.actor
  newGame(game.player, true); initPlayer(game.player, map); initMap(map); countCollectibles(game.player, map)
  resetCamera()
  return map
}
function step(map: ReturnType<typeof setup>) {
  tick(); updatePlayer(); calculateCameraPos(game.player, map)
  for (let i = 1; i < 64; i++) {
    const ac = game.actors[i]; if (!ac.active) continue
    if (ac.type === MAP_GUARD1 || ac.type === MAP_GUARD2) updateActorWithMap(ac, map)
    else if (ac.x > map.offset_x - 32 && ac.x < map.offset_x + 160 + 32) updateActorWithMap(ac, map)
  }
  if (game.player.dy) { game.player.actor.dy = game.player.dy; game.player.dy = 0 }
  for (const p of game.particles) if (p.life) updateParticle(p)
  for (const b of game.bullets) if (b.exist) updateBulletWithMap(b, map, game.particles)
  checkBulletsWithEnemies(); checkAlexWithEnemies(); checkBulletsWithAlex()
}

// PNG encoder (RGBA)
function crc32(b: Uint8Array) { let c = ~0; for (let i = 0; i < b.length; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)) } return ~c >>> 0 }
function chunk(t: string, d: Uint8Array) { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, cr]) }
function writePng(file: string, w: number, h: number, rgba: Buffer) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]); const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6
  const raw = Buffer.alloc((w * 4 + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4) }
  fs.writeFileSync(file, Buffer.concat([sig, chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]))
}
function dump(swap: BITMAP, file: string, scale = 4) {
  const W = 160 * scale, H = 120 * scale; const rgba = Buffer.alloc(W * H * 4)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const idx = swap.data[(y / scale | 0) * 160 + (x / scale | 0)]; const [r, g, b] = pal[idx]
    const o = (y * W + x) * 4; rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255
  }
  writePng(file, W, H, rgba)
}

// Walk through level 0 and snapshot when enemies are on screen.
const level = Number(process.argv[2] ?? 0)
const map = setup(level)
const swap = createBitmap(160, 120)
key[KEY.RIGHT] = true
let best = swap, bestCount = -1, bestT = 0
for (let t = 0; t < 600; t++) {
  step(map)
  // count on-screen active enemies
  let c = 0
  for (let i = 1; i < 64; i++) { const ac = game.actors[i]; if (ac.active && ac.num_frames && ac.x > map.offset_x && ac.x < map.offset_x + 160) c++ }
  if (c > bestCount) { bestCount = c; bestT = t; drawFrame(swap, true, font); dump(swap, '/tmp/alex_enemies.png') }
}
console.log(`level ${level}: best frame t=${bestT} with ${bestCount} on-screen enemies -> /tmp/alex_enemies.png`)
