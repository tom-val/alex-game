// Headless verification of M4: enemy spawning + collision/combat, using the
// real extracted sprites (built into a dataByIndex like the browser loader).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BITMAP } from '../src/engine/bitmap.ts'
import { parseMap, MAP_GUARD1, MAP_GUARD2 } from '../src/game/map.ts'
import { makePlayer, newGame, initPlayer, updatePlayer, countCollectibles } from '../src/game/player.ts'
import { initControl } from '../src/game/control.ts'
import { makeBullets, updateBulletWithMap } from '../src/game/bullet.ts'
import { makeParticles, updateParticle } from '../src/game/particle.ts'
import { makeActorObj, updateActorWithMap, AC_FLAT, AC_DEAD, AC_NORM } from '../src/game/actor.ts'
import { initMap, checkBulletsWithEnemies, checkAlexWithEnemies, checkBulletsWithAlex } from '../src/game/combat.ts'
import { game } from '../src/game/state.ts'
import { key, KEY } from '../src/engine/input.ts'
import { tick } from '../src/engine/timer.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const A = path.resolve(__dirname, '..', 'public', 'assets')

// build dataByIndex from atlas + frames (mirrors the browser asset loader)
const frames = JSON.parse(fs.readFileSync(path.join(A, 'data.frames.json'), 'utf8'))
const atlas = new Uint8Array(fs.readFileSync(path.join(A, 'data.atlas.bin')))
const dataByIndex: (BITMAP | undefined)[] = []
for (const f of Object.values(frames) as { offset: number; w: number; h: number; index: number }[]) {
  dataByIndex[f.index] = new BITMAP(f.w, f.h, atlas.subarray(f.offset, f.offset + f.w * f.h))
}

const maps = JSON.parse(fs.readFileSync(path.join(A, 'maps.raw.json'), 'utf8'))
  .filter((o: { type: string }) => o.type === 'MAP ')

function setup(level: number) {
  const map = parseMap(Uint8Array.from(Buffer.from(maps[level].data, 'base64')))
  game.data = new Map()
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
  initMap(map)
  countCollectibles(game.player, map)
  return map
}

function step(map: ReturnType<typeof setup>) {
  tick()
  updatePlayer()
  const a0 = game.player.actor
  if (a0.y > 160 && a0.status !== AC_DEAD) { /* pit */ }
  for (let i = 1; i < 64; i++) {
    const ac = game.actors[i]
    if (!ac.active) continue
    if (ac.type === MAP_GUARD1 || ac.type === MAP_GUARD2) updateActorWithMap(ac, map)
    else if (ac.x > map.offset_x - 32 && ac.x < map.offset_x + 160 + 32) updateActorWithMap(ac, map)
  }
  if (game.player.dy) { a0.dy = game.player.dy; game.player.dy = 0 }
  for (const p of game.particles) if (p.life) updateParticle(p)
  for (const b of game.bullets) if (b.exist) updateBulletWithMap(b, map, game.particles)
  checkBulletsWithEnemies()
  checkAlexWithEnemies()
  checkBulletsWithAlex()
}

const checks: [string, boolean][] = []

// --- Across all 12 levels: spawn + 200 ticks of simulation must not throw ---
let totalEnemies = 0
let ranAll = true
const typeHist: Record<number, number> = {}
for (let lvl = 0; lvl < maps.length; lvl++) {
  try {
    const map = setup(lvl)
    let active = 0
    for (let i = 1; i < 64; i++) if (game.actors[i].active) { active++; typeHist[game.actors[i].type] = (typeHist[game.actors[i].type] || 0) + 1 }
    totalEnemies += active
    key[KEY.RIGHT] = true
    for (let t = 0; t < 200; t++) step(map)
    key[KEY.RIGHT] = false
  } catch (e) {
    console.log(`level ${lvl} threw:`, (e as Error).message)
    ranAll = false
  }
}
console.log('enemy type histogram (type->count):', JSON.stringify(typeHist))
checks.push(['all 12 levels spawn + simulate 200 ticks without error', ranAll])
checks.push(['enemies spawn across levels', totalEnemies > 0])

// --- Targeted stomp test: drop the player onto a flat-able enemy ---
{
  const map = setup(0)
  // find a flatable/jumpable normal enemy
  let target = -1
  for (let i = 1; i < 64; i++) { const a = game.actors[i]; if (a.active && (a.flags & 0x02)) { target = i; break } }
  if (target >= 0) {
    const e = game.actors[target]
    const p = game.player.actor
    // place Alex just above the enemy, descending
    p.x = e.x
    p.y = e.y - e.h - 2
    p.dy = 4
    game.player.jumping = 1
    p.status = AC_NORM
    const before = e.status
    checkAlexWithEnemies()
    checks.push(['stomping a flat-able enemy flattens it', before === AC_NORM && e.status === AC_FLAT])
  } else {
    checks.push(['found a flat-able enemy on level 1', false])
  }
}

// --- Bullet kills a shootable enemy ---
{
  const map = setup(0)
  let target = -1
  for (let i = 1; i < 64; i++) { const a = game.actors[i]; if (a.active && (a.flags & 0x08)) { target = i; break } }
  if (target >= 0) {
    const e = game.actors[target]
    const b = game.bullets[0]
    b.exist = 160; b.bad = 0; b.dx = 4; b.dy = 0
    b.bmp = dataByIndex[29]! // EGG2
    b.x = e.x; b.y = e.y - e.h
    const enemiesBefore = map.num_enemies
    checkBulletsWithEnemies()
    checks.push(['a good bullet kills a shootable enemy', e.status === AC_DEAD && map.num_enemies === enemiesBefore - 1])
  } else {
    checks.push(['found a shootable enemy on level 1', false])
  }
}

console.log('\n--- results ---')
let ok = true
for (const [name, pass] of checks) { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`); if (!pass) ok = false }
console.log(ok ? '\nALL PASS' : '\nSOME FAILED')
process.exit(ok ? 0 : 1)
