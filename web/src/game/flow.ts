// Top-level game flow (main.c::do_main_menu + screens): title menu, level
// select, the per-level play loop with pause, end-of-level tally, game over,
// campaign progression and persistence. Editor/shooter/highscore/outro-script
// are handled elsewhere or deferred (M7/M9/M10).
import { BITMAP, createBitmap } from '../engine/bitmap'
import { blit, drawSprite, drawSpriteHFlip, stretchSprite } from '../engine/blit'
import { clearToColor, clearBitmap, rectfill, transformBitmap } from '../engine/primitives'
import { textout, textoutCentre, textLength, type Font } from '../engine/text'
import { fcos, fsin, itofix, fixtoi } from '../engine/fixed'
import { key, KEY, keypressed, readkey, clearKeybuf } from '../engine/input'
import { timer } from '../engine/timer'
import {
  playSound, playSoundId, startMusic, stopMusic, pauseMusic, resumeMusic,
  SMPL_MENU, SMPL_PAUSE, SMPL_A_DIE, SMPL_POINT,
  MOD_MENU_SONG, MOD_LEVEL_SONG, MOD_BOSS_SONG, MOD_PLAYER_DIES, MOD_GAME_OVER, MOD_LEVEL_DONE, MOD_OUTRO_SONG,
} from '../engine/sound'
import type { Assets } from '../engine/assets'
import { D } from './data-index'
import { game } from './state'
import { newGame, initPlayer, countCollectibles, updatePlayer, killPlayer } from './player'
import { parseMap } from './map'
import { AC_DEAD, updateActorWithMap, MAX_ACTORS } from './actor'
import { MAP_GUARD1, MAP_GUARD2 } from './map'
import { initMap, checkBulletsWithEnemies, checkAlexWithEnemies, checkBulletsWithAlex, updateWinConditions } from './combat'
import { resetBullets, updateBulletWithMap } from './bullet'
import { resetParticles, updateParticle } from './particle'
import { calculateCameraPos, resetCamera } from './camera'
import { drawFrame, drawStatusBar, drawBackdrop } from './render'
import { runScript, type ScriptDeps } from './script/script'
import type { Tmap } from './map'
import { Scroller } from './scroller'
import { fadeInPal, fadeOutPal, wipePal } from './fades'
import { runShooter } from '../shooter/shooter'
import { pollControl, isFire, isJump, isLeft, isRight, isUp, isDown, isAny } from './control'
import { type Toptions, loadOptions, saveOptions, MAX_LEVELS } from './options'
import {
  type Thisc, type Hiscores, loadHiscores, saveHiscores, qualify, enterTable, sortTable, drawHiscTable,
} from './hiscore'

// game status values (main.h)
export const GS_OK = 1, GS_GAMEOVER = 2, GS_QUIT_GAME = 3, GS_QUIT_MENU = 4
export const GS_PLAY = 5, GS_LEVEL_DONE = 6, GS_GAME_COMPLETE = 7, GS_GAME_DIED = 8
export const GS_SCORES = 9, GS_EDIT = 10

const MSG =
  'Free Lunch Design      presents      Alex the Allegator 4      ' +
  'Guide Alex to the exit of each level      Jump or shoot enemies picking up stars and cherries on the way      ' +
  'Use arrows to move Alex, ALT to jump and Left CTRL to shoot, or use a gamepad or joystick      ' +
  'Code and GFX by Johan Peitz      Music and SFX by Anders Svensson       '

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi))

let font: Font
let scroller: Scroller
let numLevels = 0
let menuChoice = 1
let gameStatus = GS_OK
export let options: Toptions
let hiscores: Hiscores

export function initFlow(a: Assets): void {
  font = a.fonts.get('data:THE_FONT')!
  scroller = new Scroller(font, MSG, 160, 10, true)
  numLevels = a.maps.length
  options = loadOptions()
  hiscores = loadHiscores()
}

// --- text helpers (textout_outline) ---
function textoutOutline(bmp: BITMAP, txt: string, x: number, y: number): void {
  textout(bmp, font, txt, x + 1, y, 1)
  textout(bmp, font, txt, x - 1, y, 1)
  textout(bmp, font, txt, x, y + 1, 1)
  textout(bmp, font, txt, x, y - 1, 1)
  textout(bmp, font, txt, x, y, 4)
}
function textoutOutlineCenter(bmp: BITMAP, txt: string, cx: number, y: number): void {
  textoutOutline(bmp, txt, cx - (textLength(font, txt) >> 1), y)
}

// --- title screen ---
function drawTitle(bmp: BITMAP, a: Assets, tick: number): void {
  blit(a.data.get('ALEX_BG')!, bmp, 0, 0, 0, 0, 160, 112)
  rectfill(bmp, 0, 112, 160, 120, 2)
  const logo = a.data.get('ALEX_LOGO')!
  drawSprite(bmp, logo, 80 - (logo.w >> 1), 30 - (logo.h >> 1))
  scroller.draw(bmp, 0, 110)
  const x = 50, step = 12
  const items = ['START GAME', 'HIGH SCORES', 'EDITOR', 'QUIT']
  let y = 60
  for (const it of items) {
    textout(bmp, font, it, x + 1, y + 1, 1)
    textout(bmp, font, it, x, y, 4)
    y += step
  }
  const pointer = a.data.get('POINTER')
  if (pointer) drawSprite(bmp, pointer, x - 25 + fixtoi(3 * fcos(itofix(tick << 2))), 44 + menuChoice * step)
}

function* titleMenu(swap: BITMAP, a: Assets): Generator<unknown, number, unknown> {
  let tick = 0
  startMusic(MOD_MENU_SONG)
  drawTitle(swap, a, tick)
  yield* fadeInPal(100)
  let prevUp = false, prevDown = false, armed = false
  for (;;) {
    scroller.scroll(-1)
    if (!scroller.visible()) scroller.restart()
    const up = key[KEY.UP], down = key[KEY.DOWN]
    if (up && !prevUp) { menuChoice = menuChoice === 1 ? 4 : menuChoice - 1; playSound(SMPL_MENU) }
    if (down && !prevDown) { menuChoice = menuChoice === 4 ? 1 : menuChoice + 1; playSound(SMPL_MENU) }
    prevUp = up; prevDown = down

    const act = key[KEY.ALT] || key[KEY.LCONTROL] || key[KEY.SPACE] || key[KEY.ENTER]
    if (!act && !key[KEY.ESC]) armed = true
    if (armed && (act || key[KEY.ESC])) {
      if (key[KEY.ESC]) menuChoice = 4
      playSound(SMPL_MENU)
      yield* fadeOutPal(100)
      return [GS_PLAY, GS_SCORES, GS_EDIT, GS_QUIT_MENU][menuChoice - 1]
    }
    drawTitle(swap, a, tick)
    tick++
    yield
  }
}

// --- "let's go" level intro banner ---
function* showLetsGo(swap: BITMAP, a: Assets): Generator {
  const go = a.data.get('LETSGO')!
  let x = -go.w, mode = 0, wait = 0, y = 120, ty = 60, dy = 0
  while (mode !== 3) {
    if (mode === 0 || mode === 2) x += 4
    if (x >= 80 - (go.w >> 1)) mode = 1
    if (x > 160) mode = 3
    if (mode === 1) wait++
    if (wait > 50 && mode === 1) { mode = 2; ty = 130 }
    if (y > ty) y -= ((y - ty) / 8) | 0
    if (y < ty) y += dy++
    drawFrame(swap, true, font)
    drawSprite(swap, go, x, 35)
    textoutOutlineCenter(swap, game.map!.name, 80, y)
    yield
  }
}

// --- game over banner ---
function* showGameOver(swap: BITMAP, a: Assets): Generator {
  const go = a.data.get('GAME_OVER')!
  let x = -go.w, mode = 0, wait = 0
  while (mode !== 3) {
    if (mode === 0 || mode === 2) x += 4
    if (x >= 80 - (go.w >> 1)) mode = 1
    if (x > 160) mode = 3
    if (mode === 1) wait++
    if (wait > 120 && mode === 1) mode = 2
    if (key[KEY.ESC]) mode = 3
    drawFrame(swap, true, font)
    drawSprite(swap, go, x, 35)
    yield
  }
}

// --- end-of-level score tally ---
function drawCutscene(bmp: BITMAP, a: Assets, orgLevel: number, lvl: number, lives: number, stars: number, cherries: number): void {
  clearBitmap(bmp)
  const go = a.data.get('LEVELCOMPLETE')!
  drawSprite(bmp, go, 80 - (go.w >> 1), 10)
  const pad = (n: number, w: number) => String(n).padStart(w, ' ')
  textoutOutline(bmp, `Level    ${pad(orgLevel, 2)}*100 = ${pad(lvl, 4)}`, 3, 60)
  textoutOutline(bmp, `Lives    ${pad(game.player.lives, 2)}*100 = ${pad(lives, 4)}`, 3, 72)
  textoutOutline(bmp, `Stars    ${pad(game.player.stars_taken, 2)}*100 = ${pad(stars, 4)}`, 3, 84)
  textoutOutline(bmp, `Cherries ${pad(game.player.cherries_taken, 2)}* 10 = ${pad(cherries, 4)}`, 3, 96)
}

function* showCutscene(swap: BITMAP, a: Assets, level: number): Generator {
  let x = -160, mode = 0, myCounter = 0
  let lives = game.player.lives * 100
  let lvl = level * 100
  let cherries = game.player.cherries_taken * 10
  let stars = game.player.stars_taken * 100
  const bmp = createBitmap(160, 120)
  const swap2 = createBitmap(160, 120)
  startMusic(MOD_LEVEL_DONE)
  blit(swap, swap2, 0, 0, 0, 0, 160, 120)
  transformBitmap(swap2, -1)
  drawCutscene(bmp, a, level, lvl, lives, stars, cherries)
  clearKeybuf()
  while (mode !== 3) {
    myCounter++
    pollControl(game.ctrl)
    if ((mode === 1 && (keypressed() || isFire(game.ctrl) || isJump(game.ctrl))) || myCounter > 200) mode = 2
    if (mode === 0) x += 8
    if (x >= 0 && mode === 0) { x = 0; mode = 1; clearKeybuf() }
    if (mode === 2 && !(timer.game_count % 4)) {
      let acted = 0
      if (lvl) { game.player.score += 100; lvl -= 100; acted++ }
      if (lives) { game.player.score += 100; lives -= 100; acted++ }
      if (stars) { game.player.score += 100; stars -= 100; acted++ }
      if (cherries) { game.player.score += 10; cherries -= 10; acted++ }
      if (!acted) mode = 3
      playSound(SMPL_POINT)
      drawCutscene(bmp, a, level, lvl, lives, stars, cherries)
    }
    blit(swap2, swap, 0, 0, 0, 0, 160, 120)
    drawStatusBar(swap, 110, font)
    drawSprite(swap, bmp, x, 0)
    yield
  }
  for (let i = 0; i < 250; i++) { // wait_key(5)
    pollControl(game.ctrl)
    if (keypressed() || isFire(game.ctrl) || isJump(game.ctrl)) break
    yield
  }
  stopMusic()
}

// --- level select ---
function drawSelectLevel(bmp: BITMAP, a: Assets, level: number, min: number, max: number): void {
  blit(a.data.get('ALEX_BG')!, bmp, 0, 0, 0, 0, 160, 112)
  rectfill(bmp, 0, 112, 160, 120, 2)
  const stuff = createBitmap(40, 10)
  const buf = `${level > min ? '<' : ' '} ${level} ${level < max ? '>' : ' '}`
  clearBitmap(stuff)
  textoutCentre(stuff, font, buf, (stuff.w >> 1) + 1, 1, 2)
  textoutCentre(stuff, font, buf, stuff.w >> 1, 0, 1)
  stretchSprite(bmp, stuff, 80 - 4 * (stuff.w >> 1), 30, 4 * stuff.w, 4 * stuff.h)
  textoutCentre(bmp, font, 'SELECT START LEVEL', 80, 90, 1)
  textoutCentre(bmp, font, 'SELECT START LEVEL', 79, 89, 4)
  let xpos = 2
  if (options.one_hundred) {
    if ((timer.game_count & 32) || (timer.game_count & 16)) { const s = a.data.get('SHIP100'); if (s) drawSprite(bmp, s, xpos, 2) }
  } else {
    if (options.stars[level - 1]) { drawSprite(bmp, a.data.get('STAR')!, xpos, 2); drawSprite(bmp, a.data.get('ALL100')!, xpos + 4, 14); xpos += 20 }
    if (options.cherries[level - 1]) { drawSprite(bmp, a.data.get('CHERRY')!, xpos, 2); drawSprite(bmp, a.data.get('ALL100')!, xpos + 4, 14) }
  }
}

function* selectStartingLevel(swap: BITMAP, a: Assets): Generator<unknown, number, unknown> {
  let startLevel = 1, counter = 0
  const max = options.max_levels + 1
  drawSelectLevel(swap, a, startLevel, 1, max)
  yield* fadeInPal(100)
  clearKeybuf()
  for (;;) {
    pollControl(game.ctrl)
    if (isRight(game.ctrl) && startLevel < max && !counter) { startLevel++; playSound(SMPL_MENU) }
    if (isLeft(game.ctrl) && startLevel > 1 && !counter) { startLevel--; playSound(SMPL_MENU) }
    if (isJump(game.ctrl) || isFire(game.ctrl)) { playSound(SMPL_MENU); return startLevel }
    if (key[KEY.F1]) { key[KEY.F1] = false; playSound(SMPL_MENU); return -100 } // secret: shooter
    if (keypressed()) {
      const c = readkey()
      if (c === 13 || c === 32) { playSound(SMPL_MENU); return startLevel }
      if (c === 27) { playSound(SMPL_MENU); return -1 }
    }
    counter = (isLeft(game.ctrl) || isRight(game.ctrl)) ? 10 : 0
    if (counter > 0) counter--
    drawSelectLevel(swap, a, startLevel, 1, max)
    yield
  }
}

// --- pause menu ---
function* doPauseMenu(swap: BITMAP): Generator {
  pauseMusic()
  playSoundId(SMPL_PAUSE)
  transformBitmap(swap, -1)
  textoutOutlineCenter(swap, '<<< GAME PAUSED >>>', 80, 40)
  textoutOutlineCenter(swap, 'esc to quit', 80, 60)
  textoutOutlineCenter(swap, 'any key to resume', 80, 70)
  while (key[KEY.ESC]) yield
  clearKeybuf()
  let done = 0
  while (!done) {
    pollControl(game.ctrl)
    if (isFire(game.ctrl) || isJump(game.ctrl)) done = 1
    if (keypressed()) done = 1
    if (key[KEY.ESC]) done = -1
    yield
  }
  if (done === -1) { gameStatus = GS_QUIT_GAME; playSoundId(SMPL_MENU) }
  else playSoundId(SMPL_PAUSE)
  resumeMusic()
}

// --- bye-bye / credits ---
function* byeBye(swap: BITMAP, a: Assets): Generator {
  stopMusic()
  yield* fadeOutPal(100)
  const bg = a.data.get('INTRO_BG')
  if (bg) blit(bg, swap, 0, 0, 0, 0, 160, 120); else clearToColor(swap, 4)
  transformBitmap(swap, -1)
  textoutOutlineCenter(swap, 'Thanks for playing!', 80, 20)
  textoutOutlineCenter(swap, 'Design, Code, GFX:', 80, 48)
  textoutOutlineCenter(swap, 'Johan Peitz', 80, 60)
  textoutOutlineCenter(swap, 'MUSIC, SFX:', 80, 78)
  textoutOutlineCenter(swap, 'Anders Svensson', 80, 90)
  yield* fadeInPal(100)
  let t = 0
  while (!key[KEY.ESC] && t < 200) { t++; yield }
  yield* fadeOutPal(100)
}


// --- high-score name entry (get_player_name + get_string) ---
function* getPlayerName(swap: BITMAP, a: Assets, useFont: Font = font, bg = a.data.get('INTRO_BG'), space = false): Generator<unknown, string, unknown> {
  if (space) clearToColor(swap, 1)
  if (bg) blit(bg, swap, 0, 0, 0, 0, 160, 120); else if (!space) clearToColor(swap, 4)
  if (!space) transformBitmap(swap, -1)
  textoutOutlineCenter(swap, 'Congratulations,', 80, 8)
  textoutOutlineCenter(swap, "You've got", 80, 19)
  textoutOutlineCenter(swap, 'a high score!', 80, 30)
  textoutOutlineCenter(swap, 'Enter your name:', 80, 55)
  const base = createBitmap(160, 120)
  blit(swap, base, 0, 0, 0, 0, 160, 120)
  yield* fadeInPal(100)

  const letters = '_abcdefghijklmnopqrstuvwxyz {}'
  const maxLetter = letters.length - 1
  const maxSize = 10
  let s = ''
  let i = 0
  let cur = 0
  let printDelay = 0
  clearKeybuf()
  for (;;) {
    blit(base, swap, 0, 0, 0, 0, 160, 120)
    textout(swap, useFont, s + letters[cur], 50, 80, 4)

    pollControl(game.ctrl)
    if (printDelay > 0) printDelay--
    if (!isAny(game.ctrl)) printDelay = 0

    if (keypressed()) {
      const c = readkey()
      if (c === 8) { i = Math.max(0, i - 1); s = s.slice(0, i) }
      else if (c === 13) return s
      else if (i < maxSize - 2 && c >= 32 && c < 127) { s += String.fromCharCode(c); i++; cur = 0 }
    } else if (!printDelay) {
      if (isUp(game.ctrl) || isRight(game.ctrl)) { cur = cur >= maxLetter ? 0 : cur + 1; printDelay = 8 }
      if (isDown(game.ctrl) || isLeft(game.ctrl)) { cur = cur <= 0 ? maxLetter : cur - 1; printDelay = 8 }
      if (isJump(game.ctrl) || isFire(game.ctrl)) {
        printDelay = 50
        const L = letters[cur]
        if (L === '{') { i = Math.max(0, i - 1); s = s.slice(0, i) }
        else if (L === '}') return s
        else if (i < maxSize - 2) { s += L; i++ }
      }
    }
    yield
  }
}

// --- high-score table display (show_scores) ---
function* showScores(swap: BITMAP, a: Assets, space: boolean, table: Thisc[]): Generator {
  const bg = space ? a.a45.get('BG1') : a.data.get('INTRO_BG')
  if (space) { clearToColor(swap, 1); if (bg) blit(bg, swap, 0, 0, 0, 0, 160, 120) }
  else if (bg) blit(bg, swap, 0, 0, 0, 0, 160, 120)
  else clearToColor(swap, 4)
  textoutOutlineCenter(swap, 'High scores', 80, 8)
  textoutOutlineCenter(swap, 'Press any key', 80, 100)
  drawHiscTable(swap, font, table, 10, 30, space ? 4 : 1, !space)
  yield* fadeInPal(100)
  clearKeybuf()
  for (;;) {
    pollControl(game.ctrl)
    if (isJump(game.ctrl) || keypressed()) break
    yield
  }
  playSound(SMPL_MENU)
  yield* fadeOutPal(100)
}

// shooter end-of-game high score (the "space" table; uses SPACE_FONT + a45 bg)
export function* shooterHiScore(swap: BITMAP, a: Assets, score: number): Generator<unknown, void, unknown> {
  const post: Thisc = { level: 0, name: '', score }
  if (!qualify(hiscores.space, post)) return
  const spaceFont = a.fonts.get('a45:SPACE_FONT') ?? font
  post.name = yield* getPlayerName(swap, a, spaceFont, a.a45.get('BG1'), true)
  enterTable(hiscores.space, post)
  sortTable(hiscores.space)
  saveHiscores(hiscores)
  yield* showScores(swap, a, true, hiscores.space)
}

// Run a cutscene script (intro/outro) as a tick-yielding generator.
export function* playScript(swap: BITMAP, a: Assets, text: string): Generator<unknown, number, unknown> {
  let cutsceneMap: Tmap | null = null
  const deps: ScriptDeps = {
    data: a.data,
    font,
    loadMap: (idx) => { cutsceneMap = parseMap(a.scriptMaps[idx]); cutsceneMap.offset_x = 0 },
    drawCutsceneMap: (dst) => {
      if (!cutsceneMap) return
      const saved = game.map
      game.map = cutsceneMap
      drawBackdrop(dst)
      game.map = saved
    },
  }
  return yield* runScript(text, deps, swap)
}

// load a level's map + spawn (new_level, without the file/script branches)
function newLevel(a: Assets, level: number): void {
  const map = parseMap(a.maps[level])
  game.map = map
  initPlayer(game.player, map)
  const maxOff = map.width * 16 - 160
  const px = game.player.actor.x
  map.offset_x = game.player.actor.direction ? clamp(px - 60, 0, maxOff) : clamp(px - 85, 0, maxOff)
  initMap(map)
  resetParticles(game.particles)
  resetBullets(game.bullets)
  resetCamera()
  countCollectibles(game.player, map)
}

function deinitMap(): void {
  for (let i = 1; i < MAX_ACTORS; i++) {
    const ac = game.actors[i]
    if (ac.active && ac.sound !== -1) { /* stopSoundId handled by audio */ }
  }
}

// play one level; returns the resulting GS_* status
function* play(swap: BITMAP, a: Assets, _level: number): Generator<unknown, number, unknown> {
  gameStatus = GS_OK
  const map = game.map!
  const a0 = game.player.actor
  drawFrame(swap, true, font)
  yield* fadeInPal(100)

  const demo = typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo')
  let frame = 0
  let deathMusic = false
  while (gameStatus === GS_OK) {
    if (demo) { key[KEY.RIGHT] = true; key[KEY.ALT] = (frame % 130) < 3; frame++ }

    updatePlayer()

    if (a0.status === AC_DEAD && !deathMusic) {
      startMusic(game.player.lives ? MOD_PLAYER_DIES : MOD_GAME_OVER)
      deathMusic = true
    }
    if (a0.y > 160) {
      if (a0.status !== AC_DEAD) { killPlayer(game.player); a0.y = 150; a0.dy = -20; playSound(SMPL_A_DIE) }
      else gameStatus = GS_GAME_DIED
    }

    calculateCameraPos(game.player, map)
    for (let i = 1; i < game.actors.length; i++) {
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

    const won = updateWinConditions(map)
    drawFrame(swap, true, font)

    if (key[KEY.ESC]) { key[KEY.ESC] = false; yield* doPauseMenu(swap) }
    if (won) gameStatus = GS_LEVEL_DONE
    yield
  }
  return gameStatus
}

// Debug entry (?level / ?demo): loop a single level directly.
export function* debugLevel(swap: BITMAP, a: Assets, level: number): Generator {
  newGame(game.player, true)
  for (;;) {
    newLevel(a, level)
    startMusic(game.map!.boss_level ? MOD_BOSS_SONG : MOD_LEVEL_SONG)
    const st = yield* play(swap, a, level)
    if (st === GS_GAME_DIED && game.player.lives === 0) newGame(game.player, true)
    yield* fadeOutPal(100)
  }
}

// The full menu + campaign, mirroring do_main_menu.
export function* doMainMenu(swap: BITMAP, a: Assets): Generator {
  let status = yield* titleMenu(swap, a)

  if (status === GS_PLAY) {
    let level = 0
    yield* fadeOutPal(100)
    gameStatus = GS_OK
    newGame(game.player, true)

    if (options.max_levels) {
      level = (yield* selectStartingLevel(swap, a)) - 1
      yield* fadeOutPal(100)
      if (level === -2) { gameStatus = status = GS_QUIT_GAME }
      else if (level === -101) {
        // the shooter bonus stage (F1 secret); self-contained, returns to menu
        yield* runShooter(swap, a, { hiScore: shooterHiScore })
        wipePal()
        startMusic(MOD_MENU_SONG)
        gameStatus = status = GS_QUIT_GAME
      }
    }

    while (gameStatus === GS_OK || gameStatus === GS_LEVEL_DONE) {
      newLevel(a, level)
      startMusic(game.map!.boss_level ? MOD_BOSS_SONG : MOD_LEVEL_SONG)
      yield* showLetsGo(swap, a)
      status = yield* play(swap, a, level)
      deinitMap()

      if (status === GS_GAME_DIED) {
        if (game.player.lives === 0) gameStatus = GS_GAMEOVER
        else { gameStatus = GS_OK; yield* fadeOutPal(200) }
      } else if (status === GS_QUIT_GAME) {
        stopMusic(); yield* fadeOutPal(100); startMusic(MOD_MENU_SONG)
      } else {
        stopMusic()
        if (level < MAX_LEVELS) {
          if (game.player.cherries === game.player.cherries_taken) options.cherries[level] = 100
          if (game.player.stars === game.player.stars_taken) options.stars[level] = 100
          let ace = 1
          for (let i = 0; i < numLevels; i++) { if (options.cherries[i] !== 100) ace = 0; if (options.stars[i] !== 100) ace = 0 }
          if (ace) options.one_hundred = 1
        }
        level++
        yield* showCutscene(swap, a, level)
        if (level === numLevels) gameStatus = GS_GAME_COMPLETE
        if (level > options.max_levels && gameStatus !== GS_GAME_COMPLETE) options.max_levels = level
        yield* fadeOutPal(100)
        saveOptions(options)
      }
    }

    if (gameStatus === GS_GAMEOVER || gameStatus === GS_GAME_COMPLETE) {
      if (gameStatus === GS_GAMEOVER) yield* showGameOver(swap, a)
      else { startMusic(MOD_OUTRO_SONG); yield* playScript(swap, a, a.scripts.outro) }
      stopMusic()
      // did the player earn a high score?
      const post: Thisc = { level: level + 1, score: game.player.score, name: '' }
      if (qualify(hiscores.main, post)) {
        yield* fadeOutPal(100)
        post.name = yield* getPlayerName(swap, a)
        enterTable(hiscores.main, post)
        sortTable(hiscores.main)
        saveHiscores(hiscores)
      }
      startMusic(MOD_MENU_SONG)
      status = GS_SCORES
    }
  }

  // high-score tables (from the menu, or after a game)
  if (status === GS_SCORES) {
    yield* fadeOutPal(100)
    yield* showScores(swap, a, false, hiscores.main)
    if (options.one_hundred) yield* showScores(swap, a, true, hiscores.space)
  }

  if (status === GS_QUIT_MENU) yield* byeBye(swap, a)
  return status
}
