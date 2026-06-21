// Deterministic, headless verification of player physics + collision against a
// real level — no browser. Runs update_player for N ticks and asserts behavior.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseMap } from '../src/game/map.ts'
import { makePlayer, newGame, initPlayer, countCollectibles, updatePlayer } from '../src/game/player.ts'
import { initControl } from '../src/game/control.ts'
import { makeBullets } from '../src/game/bullet.ts'
import { makeParticles } from '../src/game/particle.ts'
import { makeActorObj } from '../src/game/actor.ts'
import { game } from '../src/game/state.ts'
import { key, KEY } from '../src/engine/input.ts'
import { tick } from '../src/engine/timer.ts'
import { BITMAP } from '../src/engine/bitmap.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const A = path.resolve(__dirname, '..', 'public', 'assets')

const maps = JSON.parse(fs.readFileSync(path.join(A, 'maps.raw.json'), 'utf8'))
  .filter((o: { type: string }) => o.type === 'MAP ')
const mapBytes = Uint8Array.from(Buffer.from(maps[0].data, 'base64'))

// minimal sprite map so any incidental lookups don't crash (we never draw here)
const data = new Map<string, BITMAP>()

const dataByIndex: (BITMAP | undefined)[] = []
const map = parseMap(mapBytes)
game.data = data
game.dataByIndex = dataByIndex
game.map = map
game.player = makePlayer(dataByIndex)
game.ctrl = initControl()
game.bullets = makeBullets()
game.particles = makeParticles()
game.actors = Array.from({ length: 64 }, () => makeActorObj(dataByIndex))
game.actors[0] = game.player.actor

newGame(game.player, true)
initPlayer(game.player, map)
countCollectibles(game.player, map)

const a = game.player.actor
console.log(`spawn: x=${a.x} y=${a.y} status=${a.status} jumping=${game.player.jumping}`)
console.log(`stars=${game.player.stars} cherries=${game.player.cherries}`)

function snap(t: number) {
  console.log(`t=${String(t).padStart(3)} x=${a.x} y=${a.y} dy=${a.dy} jump=${game.player.jumping} status=${a.status} frame=${a.frame}`)
}

// Phase 1: stand still 10 ticks -> must stay grounded at y=96.
snap(0)
for (let t = 1; t <= 10; t++) { tick(); updatePlayer(); }
snap(10)
const groundedY = a.y
const stoodStill = game.player.jumping === 0 && a.y === 96

// Phase 2: walk right 60 ticks -> x increases, stays grounded.
key[KEY.RIGHT] = true
for (let t = 11; t <= 70; t++) { tick(); updatePlayer(); if (t % 15 === 0) snap(t) }
key[KEY.RIGHT] = false
const walked = a.x > 16
const stayedGrounded = game.player.jumping === 0 && a.y === 96

// Phase 3: jump -> goes airborne (jumping=1, y decreases), then lands back.
key[KEY.ALT] = true
tick(); updatePlayer()
const launched = game.player.jumping === 1 && a.dy < 0
let minY = a.y
for (let t = 0; t < 8; t++) { tick(); updatePlayer(); minY = Math.min(minY, a.y) }
key[KEY.ALT] = false
for (let t = 0; t < 60; t++) { tick(); updatePlayer() } // fall + land
const rose = minY < groundedY
const landed = game.player.jumping === 0 && a.y === 96
snap(999)

console.log('\n--- results ---')
const checks: [string, boolean][] = [
  ['spawns grounded at y=96', stoodStill],
  ['walks right', walked],
  ['stays grounded while walking', stayedGrounded],
  ['jump launches upward', launched],
  ['rises during jump', rose],
  ['lands back on ground', landed],
]
let ok = true
for (const [name, pass] of checks) { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`); if (!pass) ok = false }
console.log(ok ? '\nALL PASS' : '\nSOME FAILED')
process.exit(ok ? 0 : 1)
