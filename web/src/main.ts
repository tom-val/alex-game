// Entry point: boot the engine, load assets, run the splash, then hand off to
// the campaign flow (game/flow.ts).
import { initScreen, present } from './engine/screen'
import { createBitmap, BITMAP } from './engine/bitmap'
import { loadAssets, type Assets } from './engine/assets'
import { setPalette, setOrgPal, type RGB } from './engine/palette'
import { runLoop } from './engine/loop'
import { installKeyboard, key, KEY } from './engine/input'
import { installTouch } from './engine/touch'
import { drawSprite, drawSpriteTinted } from './engine/blit'
import { clearToColor } from './engine/primitives'
import { fadeOutPal } from './game/fades'
import { initAudio } from './engine/audio'
import { startMusic, stopMusic, MOD_INTRO_SONG } from './engine/sound'
import { game } from './game/state'
import { makePlayer } from './game/player'
import { makeActorObj } from './game/actor'
import { initControl } from './game/control'
import { makeBullets } from './game/bullet'
import { makeParticles } from './game/particle'
import { initFlow, doMainMenu, debugLevel, playScript, shooterHiScore } from './game/flow'
import { runShooter } from './shooter/shooter'

async function main(): Promise<void> {
  const canvas = document.getElementById('screen') as HTMLCanvasElement
  initScreen(canvas)
  installKeyboard()
  installTouch()
  canvas.focus()
  window.addEventListener('pointerdown', () => canvas.focus())
  // browsers require a user gesture before audio can start
  const startAudio = () => { void initAudio() }
  window.addEventListener('keydown', startAudio, { once: true })
  window.addEventListener('pointerdown', startAudio, { once: true })

  const a = await loadAssets()

  // org_pal = canonical; live = canonical + runtime patches
  setOrgPal(a.palette)
  const live: RGB[] = a.palette.map((c) => [c[0], c[1], c[2]] as RGB)
  live[0] = [0, 0, 0]
  live[254] = [63, 63, 63]
  live[255] = [0, 0, 0]
  setPalette(live)

  setupGame(a)
  initFlow(a)
  if (import.meta.env.DEV) (window as unknown as { __alex: unknown }).__alex = { game, key, KEY }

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
  // debug: jump straight into gameplay (?level=N or ?demo)
  if (params.has('level') || params.has('demo')) {
    yield* debugLevel(swap, a, Number(params.get('level')) || 0)
    return
  }
  // debug: jump straight into the shooter bonus stage (?shooter)
  if (params.has('shooter')) {
    for (;;) { yield* runShooter(swap, a, { hiScore: shooterHiScore }); yield* fadeOutPal(100) }
  }

  // splash: Free Lunch Design logo
  const fld = a.data.get('FLD_LOGO')!
  clearToColor(swap, 3)
  const fx = 80 - (fld.w >> 1)
  drawSpriteTinted(swap, fld, fx + 1, 51, 1)
  drawSprite(swap, fld, fx, 50)
  for (let i = 0; i < 100; i++) {
    if (key[KEY.SPACE] || key[KEY.ALT] || key[KEY.LCONTROL] || key[KEY.ENTER]) break
    yield
  }
  yield* fadeOutPal(100)

  // intro cutscene (skippable with ESC), once per launch, over the intro song
  if (!params.has('nointro')) {
    startMusic(MOD_INTRO_SONG)
    yield* playScript(swap, a, a.scripts.intro)
    stopMusic()
  }

  // the menu/campaign loops forever
  for (;;) yield* doMainMenu(swap, a)
}

main().catch((e) => {
  console.error(e)
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f44;position:fixed;top:0;left:0">${e}\n${e.stack ?? ''}</pre>`)
})
