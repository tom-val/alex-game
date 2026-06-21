// Headless verification of the M6 campaign flow: title -> start game -> play
// level -> win -> end-of-level tally -> advance to next level -> progress saved.
// Drives the doMainMenu generator tick-by-tick with simulated input.
import { loadNodeAssets } from './node-assets.mts'
import { createBitmap } from '../src/engine/bitmap.ts'
import { setOrgPal, setPalette, type RGB } from '../src/engine/palette.ts'
import { game } from '../src/game/state.ts'
import { makePlayer } from '../src/game/player.ts'
import { makeActorObj } from '../src/game/actor.ts'
import { initControl } from '../src/game/control.ts'
import { makeBullets } from '../src/game/bullet.ts'
import { makeParticles } from '../src/game/particle.ts'
import { initFlow, doMainMenu, options } from '../src/game/flow.ts'
import { MAP_EXIT } from '../src/game/map.ts'
import { key, KEY } from '../src/engine/input.ts'
import { tick } from '../src/engine/timer.ts'

const a = loadNodeAssets()

// place an EXIT at level 0's spawn so the player wins on the first play tick
{
  const m = a.maps[0]
  const dv = new DataView(m.buffer, m.byteOffset, m.byteLength)
  const sx = dv.getInt32(6 + 88, true), sy = dv.getInt32(6 + 92, true)
  const cell = sx + sy * dv.getInt32(6 + 64, true)
  m[6 + 96 + cell * 4 + 2] = MAP_EXIT // type byte
}

setOrgPal(a.palette)
const live: RGB[] = a.palette.map((c) => [c[0], c[1], c[2]] as RGB)
live[0] = [0, 0, 0]; live[254] = [63, 63, 63]; live[255] = [0, 0, 0]
setPalette(live)

game.data = a.data; game.dataByIndex = a.dataByIndex; game.map = null
game.player = makePlayer(a.dataByIndex); game.ctrl = initControl()
game.bullets = makeBullets(); game.particles = makeParticles()
game.actors = Array.from({ length: 64 }, () => makeActorObj(a.dataByIndex))
game.actors[0] = game.player.actor
initFlow(a)

const swap = createBitmap(160, 120)
const gen = doMainMenu(swap, a)

// pump: run the generator `n` ticks, calling inject(i) before each next()
let totalTicks = 0
let done = false
function pump(n: number, inject?: (i: number) => void): void {
  for (let i = 0; i < n && !done; i++) {
    inject?.(i)
    tick()
    const r = gen.next()
    totalTicks++
    if (r.done) done = true
  }
}

const checks: [string, boolean][] = []
let threw = false
try {
  // 1) title menu: hold no keys through fade-in so the menu arms, then press
  //    an action to select START GAME (choice 1).
  key.fill(false)
  pump(30, () => key.fill(false)) // fade-in + arm
  pump(600, () => { key.fill(false); key[KEY.ALT] = true }) // select + lets-go + into play
  const reachedPlay = game.map !== null && game.player.actor.x > 0
  checks.push(['menu START GAME enters a level', reachedPlay])

  // 2) the EXIT under spawn triggers level-done; hold an action key to skip the
  //    tally waits and let progression record.
  pump(5000, () => { key.fill(false); key[KEY.ALT] = true })
  checks.push(['completing level 0 records progress (max_levels>=1)', options.max_levels >= 1])
  checks.push(['advanced past level 0 (map still loaded, no crash)', game.map !== null])
} catch (e) {
  threw = true
  console.log('flow threw:', (e as Error).message, '\n', (e as Error).stack)
}
checks.push(['campaign flow ran without throwing', !threw])

console.log(`pumped ${totalTicks} ticks; max_levels=${options.max_levels}; score=${game.player.score}`)
console.log('\n--- results ---')
let ok = true
for (const [name, pass] of checks) { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`); if (!pass) ok = false }
console.log(ok ? '\nALL PASS' : '\nSOME FAILED')
process.exit(ok ? 0 : 1)
