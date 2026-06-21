// Boot + title menu + playable level (M1–M3). Faithful vertical slice of the
// original top-level flow; the full state machine (cutscenes, scores, …) lands
// in later milestones.
import { initScreen, present } from './engine/screen'
import { createBitmap, BITMAP } from './engine/bitmap'
import { loadAssets, type Assets } from './engine/assets'
import { setPalette, setOrgPal, type RGB } from './engine/palette'
import { runLoop } from './engine/loop'
import { installKeyboard, key, KEY } from './engine/input'
import { blit, drawSprite, drawSpriteTinted } from './engine/blit'
import { clearToColor, rectfill } from './engine/primitives'
import { textout, type Font } from './engine/text'
import { fcos, itofix, fixtoi } from './engine/fixed'
import {
  playSound, SMPL_MENU, SMPL_A_DIE,
  startMusic, stopMusic, MOD_MENU_SONG, MOD_LEVEL_SONG, MOD_BOSS_SONG, MOD_PLAYER_DIES, MOD_GAME_OVER, MOD_LEVEL_DONE,
} from './engine/sound'
import { initAudio } from './engine/audio'
import { Scroller } from './game/scroller'
import { fadeInPal, fadeOutPal } from './game/fades'
import { game } from './game/state'
import { makePlayer, newGame, initPlayer, countCollectibles, updatePlayer, killPlayer } from './game/player'
import { initControl } from './game/control'
import { makeBullets, resetBullets, updateBulletWithMap } from './game/bullet'
import { makeParticles, resetParticles, updateParticle } from './game/particle'
import { makeActorObj, updateActorWithMap, AC_DEAD } from './game/actor'
import { initMap, checkBulletsWithEnemies, checkAlexWithEnemies, checkBulletsWithAlex, updateWinConditions } from './game/combat'
import { parseMap, MAP_GUARD1, MAP_GUARD2 } from './game/map'
import { calculateCameraPos, resetCamera } from './game/camera'
import { drawFrame } from './game/render'

const MSG =
  'Free Lunch Design      presents      Alex the Allegator 4      ' +
  'Guide Alex to the exit of each level      Jump or shoot enemies picking up stars and cherries on the way      ' +
  'Use arrows to move Alex, ALT to jump and Left CTRL to shoot, or use a gamepad or joystick      ' +
  'Code and GFX by Johan Peitz      Music and SFX by Anders Svensson       '

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi))

let menuChoice = 1 // 1=Play 2=Scores 3=Editor 4=Quit
let theFont: Font
let scroller: Scroller

async function main(): Promise<void> {
  const canvas = document.getElementById('screen') as HTMLCanvasElement
  initScreen(canvas)
  installKeyboard()
  canvas.focus()
  window.addEventListener('pointerdown', () => canvas.focus())
  // browsers require a user gesture before audio can start
  const startAudio = () => { void initAudio() }
  window.addEventListener('keydown', startAudio, { once: true })
  window.addEventListener('pointerdown', startAudio, { once: true })

  const a = await loadAssets()
  theFont = a.fonts.get('data:THE_FONT')!

  // palette: org_pal = canonical; live = canonical + runtime patches
  setOrgPal(a.palette)
  const live: RGB[] = a.palette.map((c) => [c[0], c[1], c[2]] as RGB)
  live[0] = [0, 0, 0]
  live[254] = [63, 63, 63]
  live[255] = [0, 0, 0]
  setPalette(live)

  setupGame(a)
  if (import.meta.env.DEV) (window as unknown as { __alex: unknown }).__alex = { game, key, KEY }
  scroller = new Scroller(theFont, MSG, 160, 10, true)

  const swap = createBitmap(160, 120)
  runLoop(boot(swap, a), () => present(swap))
}

function setupGame(a: Assets): void {
  game.data = a.data
  game.dataByIndex = a.dataByIndex
  game.map = null
  game.player = makePlayer(a.dataByIndex)
  game.ctrl = initControl()
  game.bullets = makeBullets()
  game.particles = makeParticles()
  game.actors = Array.from({ length: 64 }, () => makeActorObj(a.dataByIndex))
  game.actors[0] = game.player.actor // the player IS actor[0]
}

function* boot(swap: BITMAP, a: Assets): Generator {
  const params = new URLSearchParams(location.search)
  const fast = params.has('fast')

  // debug: jump straight into gameplay (?level=N or ?demo)
  if (params.has('level') || params.has('demo')) {
    for (;;) yield* playLevel(swap, a, Number(params.get('level')) || 0)
  }

  const fld = a.data.get('FLD_LOGO')!

  // splash
  clearToColor(swap, 3)
  const fx = 80 - (fld.w >> 1)
  drawSpriteTinted(swap, fld, fx + 1, 51, 1)
  drawSprite(swap, fld, fx, 50)
  for (let i = 0; i < (fast ? 5 : 100); i++) {
    if (key[KEY.SPACE] || key[KEY.ALT] || key[KEY.LCONTROL] || key[KEY.ENTER]) break
    yield
  }
  yield* fadeOutPal(fast ? 20 : 100)

  // menu loop
  for (;;) {
    const choice = yield* titleMenu(swap, a)
    if (choice === 1) {
      yield* playLevel(swap, a, 0)
    }
    // other choices (scores/editor/quit) handled in later milestones
  }
}

function* titleMenu(swap: BITMAP, a: Assets): Generator<unknown, number, unknown> {
  let tick = 0
  startMusic(MOD_MENU_SONG)
  drawTitle(swap, a, tick)
  yield* fadeInPal(100)

  let prevUp = false, prevDown = false
  let armed = false
  for (;;) {
    scroller.scroll(-1)
    if (!scroller.visible()) scroller.restart()

    const up = key[KEY.UP], down = key[KEY.DOWN]
    if (up && !prevUp) menuChoice = menuChoice === 1 ? 4 : menuChoice - 1
    if (down && !prevDown) menuChoice = menuChoice === 4 ? 1 : menuChoice + 1
    prevUp = up; prevDown = down

    const act = key[KEY.ALT] || key[KEY.LCONTROL] || key[KEY.SPACE] || key[KEY.ENTER]
    if (!act) armed = true
    if (armed && act) {
      playSound(SMPL_MENU)
      yield* fadeOutPal(100)
      return menuChoice
    }

    drawTitle(swap, a, tick)
    tick++
    yield
  }
}

function drawTitle(bmp: BITMAP, a: Assets, tick: number): void {
  blit(a.data.get('ALEX_BG')!, bmp, 0, 0, 0, 0, 160, 112)
  rectfill(bmp, 0, 112, 160, 120, 2)

  const logo = a.data.get('ALEX_LOGO')!
  drawSprite(bmp, logo, 80 - (logo.w >> 1), 30 - (logo.h >> 1))

  scroller.draw(bmp, 0, 110)

  const x = 50
  const step = 12
  const items = ['START GAME', 'HIGH SCORES', 'EDITOR', 'QUIT']
  let y = 60
  for (const it of items) {
    textout(bmp, theFont, it, x + 1, y + 1, 1)
    textout(bmp, theFont, it, x, y, 4)
    y += step
  }

  const pointer = a.data.get('POINTER')
  if (pointer) drawSprite(bmp, pointer, x - 25 + fixtoi(3 * fcos(itofix(tick << 2))), 44 + menuChoice * step)
}

function* playLevel(swap: BITMAP, a: Assets, level: number): Generator {
  const map = parseMap(a.maps[level])
  game.map = map
  resetBullets(game.bullets)
  resetParticles(game.particles)

  newGame(game.player, true)
  initPlayer(game.player, map)
  initMap(map)                     // spawn enemies, set num_enemies/win flags
  countCollectibles(game.player, map)

  const maxOff = map.width * 16 - 160
  const px = game.player.actor.x
  map.offset_x = game.player.actor.direction ? clamp(px - 60, 0, maxOff) : clamp(px - 85, 0, maxOff)
  resetCamera()

  startMusic(map.boss_level ? MOD_BOSS_SONG : MOD_LEVEL_SONG)

  drawFrame(swap, true, theFont)
  yield* fadeInPal(100)

  // ?demo auto-drives Alex (walk right + periodic hops) for quick visual checks
  const demo = new URLSearchParams(location.search).has('demo')
  let frame = 0
  let deathMusic = false
  const a0 = game.player.actor
  for (;;) {
    if (demo) {
      key[KEY.RIGHT] = true
      key[KEY.ALT] = (frame % 130) < 3
      frame++
    }

    updatePlayer()

    // death stinger / game-over music (once)
    if (a0.status === AC_DEAD && !deathMusic) {
      startMusic(game.player.lives ? MOD_PLAYER_DIES : MOD_GAME_OVER)
      deathMusic = true
    }

    // pit death
    if (a0.y > 160) {
      if (a0.status !== AC_DEAD) {
        killPlayer(game.player)
        a0.y = 150
        a0.dy = -20
        playSound(SMPL_A_DIE)
      } else {
        yield* fadeOutPal(100)
        return
      }
    }

    calculateCameraPos(game.player, map)

    // actors: guards always update; others only when on-screen
    for (let i = 1; i < game.actors.length; i++) {
      const ac = game.actors[i]
      if (!ac.active) continue
      if (ac.type === MAP_GUARD1 || ac.type === MAP_GUARD2) updateActorWithMap(ac, map)
      else if (ac.x > map.offset_x - 32 && ac.x < map.offset_x + 160 + 32) updateActorWithMap(ac, map)
    }

    // deferred velocity injection from collisions (stomps/bounces)
    if (game.player.dy) { a0.dy = game.player.dy; game.player.dy = 0 }

    for (const p of game.particles) if (p.life) updateParticle(p)
    for (const b of game.bullets) if (b.exist) updateBulletWithMap(b, map, game.particles)

    checkBulletsWithEnemies()
    checkAlexWithEnemies()
    checkBulletsWithAlex()

    const won = updateWinConditions(map)
    drawFrame(swap, true, theFont)

    // quit to menu
    if (key[KEY.ESC]) { key[KEY.ESC] = false; yield* fadeOutPal(100); return }
    if (won) {
      startMusic(MOD_LEVEL_DONE)
      for (let i = 0; i < 40; i++) yield
      yield* fadeOutPal(100)
      return
    }
    yield
  }
}

main().catch((e) => {
  console.error(e)
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f44;position:fixed;top:0;left:0">${e}\n${e.stack ?? ''}</pre>`)
})
