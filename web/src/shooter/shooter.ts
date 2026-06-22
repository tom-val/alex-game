// The shooter bonus stage (shooter.c). A self-contained vertical shoot-em-up
// run as a generator screen. Entered via the F1 secret in level-select.
import { BITMAP, createBitmap } from '../engine/bitmap'
import { blit, drawSprite, drawSpriteHFlip, drawSpriteTinted } from '../engine/blit'
import { circle, clearToColor, putpixel, rectfill } from '../engine/primitives'
import { textout, textoutRight, textLength, type Font } from '../engine/text'
import { itofix, ftofix, fixtof, fmul, fixtoiRound, fsin, fcos } from '../engine/fixed'
import { timer } from '../engine/timer'
import { key, KEY, keypressed, clearKeybuf } from '../engine/input'
import { rand } from '../engine/rand'
import {
  playSound, playSoundId, playSoundIdEx, startSpaceMusic, stopMusic, setMusicVolume, MUSIC_VOLUME,
  SMPL_SPIT, SMPL_SHOOT, SMPL_HIT, SMPL_E_DIE, SMPL_STAR, SMPL_HEART, SMPL_MENU, SMPL_PAUSE,
} from '../engine/sound'
import { fadeInPal, fadeOutPalBlack, fadeInPalBlack } from '../game/fades'
import { transformBitmap } from '../engine/primitives'
import { pollControl, isUp, isDown, isLeft, isRight, isFire, isJump } from '../game/control'
import { game } from '../game/state'
import type { Assets } from '../engine/assets'
import { A45 } from '../game/data-index'
import {
  type TspaceObject, type TspaceStar, type TshooterData, type TshooterEvent, newObject,
  SO_PLAYER, SO_POWERUP, SO_ENEMY, SO_PLAYER_BULLET, SO_ENEMY_BULLET, SO_EXPLOSION, SO_SIGN,
  SF_NORMAL, SF_ION, SF_WAVE, SM_STRAIGHT, SM_GO_DELAY, SM_SIN_WAVE, SM_COS_WAVE, SM_BOSS_1,
} from './types'
import { s_level } from './level'
import { generateExplosions, drawTransSpriteBlend } from './explosions'

// ---- state ----
const s_var: TshooterData = {
  level_offset: 0, level_counter: 0, event_counter: 0, guardian_active: 0, difficulty: 1,
  score: 0, show_score: 0, lives: 3, power_gauge: 0, power_level: 1, player_wait: 0, ctrl: game.ctrl,
}
const s_player = newObject()
const s_sign = newObject()
const s_powerup = Array.from({ length: 32 }, newObject)
const s_enemy = Array.from({ length: 32 }, newObject)
const s_p_bullet = Array.from({ length: 32 }, newObject)
const s_e_bullet = Array.from({ length: 32 }, newObject)
const s_explosion = Array.from({ length: 32 }, newObject)
const s_star: TspaceStar[] = Array.from({ length: 64 }, () => ({ x: 0, y: 0, dx: 0, color: 0 }))
let s_expl_frame: BITMAP[] = []
let s_music_vol = 1
let s_fade_music = false

// asset refs
let s_data: (BITMAP | undefined)[] = []
let spaceFont: Font
let theFont: Font
let signLetsGo: BITMAP
let signGameOver: BITMAP
const spr = (i: number) => s_data[i]!

// ---- helpers ----
function getFreeObject(arr: TspaceObject[]): TspaceObject | null {
  for (const o of arr) if (!o.alive) { o.hit = 0; o.fire_counter = -1; o.movement_type = 0; return o }
  return null
}

function makeRandomStar(s: TspaceStar): void {
  s.x = rand() % 160
  s.y = rand() % 120
  s.color = (rand() % 2) + 2
  s.dx = s.color === 2 ? -2 : -3
}

function setupPlayer(): void {
  s_player.x = -30; s_player.y = 30; s_player.vx = 0; s_player.vy = 0; s_player.alive = 1
}

function makeEnemyBullet(x: number, y: number, vx: number, vy: number): void {
  const b = getFreeObject(s_e_bullet)
  if (!b) return
  b.type = SO_ENEMY_BULLET; b.alive = 1; b.vx = vx; b.vy = vy
  b.image = A45.BULLET04; b.flags = SF_NORMAL; b.energy = 1
  b.bx = b.by = 2
  b.bw = spr(b.image).w - 5; b.bh = spr(b.image).h - 5
  b.x = x - b.bw / 2; b.y = y - b.bh / 2
}

function makePowerup(x: number, y: number): void {
  const o = getFreeObject(s_powerup)
  if (!o) return
  o.type = SO_POWERUP; o.alive = 1; o.vx = -0.5; o.vy = 0
  o.x = x - 8; o.y = y - 8; o.image = A45.POWERUP
  o.bx = o.by = 3; o.bw = spr(o.image).w - 7; o.bh = spr(o.image).h - 7
}

function makeExplosion(x: number, y: number): void {
  const o = getFreeObject(s_explosion)
  if (!o) return
  o.type = SO_EXPLOSION; o.alive = 1; o.vx = -0.5; o.vy = 0
  o.x = x - 16; o.y = y - 16; o.image = 0; o.energy = 32
  o.bx = o.by = 0; o.bw = spr(0).w - 1; o.bh = spr(0).h - 1
}

function makeEnemy(type: number, y: number): TspaceObject | null {
  const o = getFreeObject(s_enemy)
  if (!o) return null
  o.type = SO_ENEMY; o.alive = 1; o.vx = -0.5; o.vy = 0; o.x = 160; o.image = type; o.fire_counter = -1
  o.bx = o.by = 0; o.bw = spr(o.image).w - 1; o.bh = spr(o.image).h - 1
  switch (type) {
    case A45.ENEMY01: o.energy = 20; o.flags = SF_WAVE; break
    case A45.ENEMY02: o.energy = 30; o.flags = SF_WAVE; break
    case A45.ENEMY03: o.energy = 3; o.flags = SF_NORMAL | SF_ION | SF_WAVE; break
    case A45.ENEMY04: o.energy = 16; o.flags = SF_ION | SF_WAVE; o.fire_counter = 20; o.bx += 5; o.bw -= 5; break
    case A45.ENEMY05: o.energy = 6; o.flags = SF_NORMAL | SF_ION | SF_WAVE; o.fire_counter = 20; break
    case A45.ENEMY06: o.energy = 6; o.flags = SF_NORMAL | SF_ION | SF_WAVE; o.fire_counter = 20; break
    case A45.ENEMY07: o.energy = 10; o.flags = SF_NORMAL | SF_ION | SF_WAVE; o.fire_counter = 20; o.bx += 5; o.bw -= 5; break
    case A45.ENEMY08: o.energy = 12; o.flags = SF_ION | SF_WAVE; o.bx += 3; o.bw -= 6; o.by += 3; o.bh -= 6; break
    case A45.ENEMY09: o.energy = 4; o.flags = SF_NORMAL | SF_ION | SF_WAVE; o.bx += 2; o.bw -= 4; o.by += 2; o.bh -= 4; break
    case A45.ENEMY10: o.energy = 4; o.flags = SF_NORMAL | SF_ION | SF_WAVE; o.bx += 2; o.bw -= 4; o.by += 2; o.bh -= 4; break
    case A45.ENEMY11: o.energy = 4; o.flags = 0; break
    case A45.ENEMY12: o.energy = 4; o.flags = 0; break
    case A45.ENEMY13: o.energy = 8; o.flags = SF_ION | SF_WAVE; break
    case A45.ENEMY14: o.energy = 4; o.flags = SF_NORMAL | SF_ION | SF_WAVE; break
    case A45.ENEMY15: o.energy = 100; o.flags = SF_NORMAL | SF_ION | SF_WAVE; o.fire_counter = 40; break
    case A45.ENEMY16: o.energy = 80; o.flags = SF_ION | SF_WAVE; o.fire_counter = 20; break
  }
  o.energy = o.energy * s_var.difficulty
  o.score = o.energy * o.energy * 1000
  o.y = y
  return o
}

function makeEnemyWave(e: TshooterEvent): void {
  for (let i = 0; i < e.num; i++) {
    const o = makeEnemy(e.enemy_type, e.y)
    if (!o) continue
    o.movement_type = e.movement_type
    switch (o.movement_type) {
      case SM_STRAIGHT:
        o.x = e.x + i * e.d2; o.vx = e.vx; o.vy = e.vy; break
      case SM_GO_DELAY:
        o.x = e.x + i * e.d2; o.vx = e.vx; o.vy = e.vy; o.d1 = e.d1; o.d2 = e.d2; break
      case SM_SIN_WAVE:
      case SM_COS_WAVE:
        o.x = e.x + i * e.d2; o.y = e.y; o.vx = e.vx; o.vy = e.vy
        o.t = 2 * i * spr(o.image).w; o.d2 = e.y; o.d1 = e.d1; break
      case SM_BOSS_1:
        o.x = e.x; o.vx = e.vx; o.vy = e.vy; o.d1 = e.d1; o.d2 = e.d2; s_var.guardian_active++; break
    }
  }
}

function makePlayerBullet(type: number): void {
  const b = getFreeObject(s_p_bullet)
  if (!b) return
  b.alive = 1; b.type = SO_PLAYER_BULLET; b.image = type
  switch (type) {
    case A45.BULLET01: b.flags = SF_NORMAL; b.vx = 3; b.vy = 0; b.energy = 1; break
    case A45.BULLET05: b.flags = SF_NORMAL; b.vx = 2; b.vy = -1.5; b.energy = 1; break
    case A45.BULLET06: b.flags = SF_NORMAL; b.vx = 2; b.vy = 1.5; b.energy = 1; break
    case A45.BULLET02: b.flags = SF_ION; b.vx = 3; b.vy = 0; b.energy = 2; break
    case A45.BULLET07: b.flags = SF_ION; b.vx = 2; b.vy = -2; b.energy = 2; break
    case A45.BULLET08: b.flags = SF_ION; b.vx = 2; b.vy = 2; b.energy = 2; break
    case A45.BULLET03: b.flags = SF_WAVE; b.energy = 3; b.vx = 3; b.vy = 0; break
  }
  b.bx = b.by = 0; b.bw = spr(b.image).w - 1; b.bh = spr(b.image).h - 1
  b.x = s_player.x + 6; b.y = s_player.y + 20 - b.bh / 2
}

function moveStars(): void {
  for (const s of s_star) {
    s.x += s.dx
    if (s.x < 0) { makeRandomStar(s); s.x = 159 }
  }
}

let shootDelay = 0
function updatePlayer(): void {
  const bx1 = 0, by1 = -6, bx2 = 130, by2 = 85
  const c = s_var.ctrl
  pollControl(c)
  if (isUp(c) && s_player.y > by1) s_player.vy = -1
  if (isDown(c) && s_player.y < by2) s_player.vy = 1
  if (isLeft(c) && s_player.x > bx1) s_player.vx = -1
  if (isRight(c) && s_player.x < bx2) s_player.vx = 1
  if ((isFire(c) || isJump(c)) && shootDelay === 0) {
    const B = A45
    switch (s_var.power_level) {
      case 1: makePlayerBullet(B.BULLET01); break
      case 2: makePlayerBullet(B.BULLET02); break
      case 3: makePlayerBullet(B.BULLET02); makePlayerBullet(B.BULLET06); break
      case 4: makePlayerBullet(B.BULLET02); makePlayerBullet(B.BULLET05); makePlayerBullet(B.BULLET06); break
      case 5: makePlayerBullet(B.BULLET03); makePlayerBullet(B.BULLET05); makePlayerBullet(B.BULLET06); break
      case 6: makePlayerBullet(B.BULLET03); makePlayerBullet(B.BULLET05); makePlayerBullet(B.BULLET08); break
      default: makePlayerBullet(B.BULLET03); makePlayerBullet(B.BULLET07); makePlayerBullet(B.BULLET08); break
    }
    shootDelay = 20
    playSoundId(SMPL_SPIT)
  }
  if (shootDelay) shootDelay--
  if (!isFire(c) && !isJump(c)) shootDelay = 0
  s_player.x += s_player.vx; s_player.y += s_player.vy
  if (s_player.x < bx1) s_player.vx = 1
  if (s_player.x > bx2) { s_player.x = bx2; s_player.vx = 0 }
  if (s_player.y < by1) { s_player.y = by1; s_player.vy = 0 }
  if (s_player.y > by2) { s_player.y = by2; s_player.vy = 0 }
  s_player.vx *= 0.8; s_player.vy *= 0.8
}

function killPlayer(): void {
  s_player.alive = 0
  makeExplosion((s_player.x | 0) + s_player.bx + (s_player.bw / 2 | 0), (s_player.y | 0) + s_player.by + (s_player.bh / 2 | 0))
  s_var.player_wait = 100
  playSoundIdEx(SMPL_SHOOT, 100, 600, 0)
}

function updateObject(o: TspaceObject): void {
  switch (o.movement_type) {
    case SM_STRAIGHT: o.x += o.vx; o.y += o.vy; break
    case SM_GO_DELAY:
      if (o.x > o.d1 || o.d2 === 0) { o.x += o.vx; o.y += o.vy } else o.d2--
      break
    case SM_SIN_WAVE:
      o.x += o.vx; o.y = o.d2 + fixtoiRound(fmul(ftofix(o.vy), fsin(itofix(o.t)))); o.t += o.d1; break
    case SM_COS_WAVE:
      o.x += o.vx; o.y = o.d2 + fixtoiRound(fmul(ftofix(o.vy), fcos(itofix(o.t)))); o.t += o.d1; break
    case SM_BOSS_1:
      if (o.x > o.d1) { o.x += o.vx; o.t = 0; o.ty = o.y; o.tx = o.x }
      else {
        o.y = o.ty + fixtoiRound(fmul(ftofix(o.vy), fsin(itofix(o.t))))
        o.x = o.tx - fixtoiRound(10 * fsin(itofix(o.t >> 1)))
        o.t++
      }
      break
    default: o.x += o.vx; o.y += o.vy
  }

  if (o.x > 160 && o.vx > 0) o.alive = 0
  else if (o.y > 120 && o.vy > 0) o.alive = 0
  else if (o.x < -40 && o.vx < 0) o.alive = 0
  else if (o.y < -40 && o.vy < 0) o.alive = 0
  if (o.alive === 0 && o.movement_type === SM_BOSS_1) s_var.guardian_active--

  if (o.hit) { o.hit = 0; if (o.type === SO_PLAYER_BULLET) o.alive = 0 }

  if (o.fire_counter > 0) o.fire_counter--
  else if (o.fire_counter === 0) {
    o.fire_counter = 100 + (rand() % 50)
    const x = o.x | 0, y = o.y | 0, bh2 = o.bh / 2 | 0, bw2 = o.bw / 2 | 0
    if (o.image === A45.ENEMY07) makeEnemyBullet(x, y + bh2 + 2, -1.8, 0)
    else if (o.image === A45.ENEMY04) {
      makeEnemyBullet(x, y + bh2, -1.5, -0.3); makeEnemyBullet(x, y + bh2 + 2, -1.8, 0); makeEnemyBullet(x, y + bh2 + 4, -1.5, 0.3)
    } else if (o.image === A45.ENEMY05) makeEnemyBullet(x + bw2, y, -0.5, -1.8)
    else if (o.image === A45.ENEMY06) makeEnemyBullet(x + bw2, y + o.bh, -0.5, 1.8)
    else if (o.image === A45.ENEMY16) {
      makeEnemyBullet(x - 3, y + o.bh - 16, -0.9, -0.5); makeEnemyBullet(x - 3, y + o.bh - 16, -1.2, 0); makeEnemyBullet(x - 3, y + o.bh - 16, -0.9, 0.5)
    } else if (o.image === A45.ENEMY15) {
      for (let i = 0; i < 256; i += 32)
        makeEnemyBullet(x + bw2, y + o.bh, fixtof(1 * fcos(itofix(i - 6))), fixtof(1 * fsin(itofix(i - 6))))
      o.fire_counter = 200 + (rand() % 50)
    }
  }

  if (o.type === SO_EXPLOSION) { o.image++; o.energy--; if (o.energy <= 0) o.alive = 0 }
}

// pixel-perfect collision (s_check_pp_collision). Transparent index = 0.
function checkPpCollision(s1: BITMAP, x1: number, y1: number, s2: BITMAP, x2: number, y2: number): boolean {
  if (x1 >= x2 + s2.w || x2 >= x1 + s1.w || y1 >= y2 + s2.h || y2 >= y1 + s1.h) return false
  let dx1: number, dx2: number, dy1: number, dy2: number
  if (x1 > x2) { dx1 = 0; dx2 = x1 - x2 } else { dx1 = x2 - x1; dx2 = 0 }
  if (y1 > y2) { dy1 = 0; dy2 = y1 - y2 } else { dy1 = y2 - y1; dy2 = 0 }
  const maxw = Math.min(s1.w - dx1, s2.w - dx2) - 1
  const maxh = Math.min(s1.h - dy1, s2.h - dy2) - 1
  for (let r = 0; r <= maxh; r++) {
    const l1 = s1.line[dy1 + r], l2 = s2.line[dy2 + r]
    for (let c = 0; c <= maxw; c++) if (l1[dx1 + c] !== 0 && l2[dx2 + c] !== 0) return true
  }
  return false
}

function checkCollision(arrA: TspaceObject[], arrB: TspaceObject[]): void {
  for (const a of arrA) {
    if (!a.alive) continue
    for (const b of arrB) {
      if (!b.alive || b.hit) continue
      if (!checkPpCollision(spr(a.image), a.x | 0, a.y | 0, spr(b.image), b.x | 0, b.y | 0)) continue
      if (a.type === SO_ENEMY && b.type === SO_PLAYER_BULLET) {
        b.image = A45.BULLET_HIT; b.hit = 1; b.y += -5 + (b.bh / 2 | 0); b.x += 3
        if (a.flags & b.flags) {
          a.energy -= b.energy; a.hit = 1
          if (a.energy <= 0) {
            const cx = (a.x | 0) + a.bx + (a.bw / 2 | 0), cy = (a.y | 0) + a.by + (a.bh / 2 | 0)
            a.alive = 0
            if (a.movement_type === SM_BOSS_1) { s_var.guardian_active--; playSoundId(SMPL_E_DIE) }
            playSoundIdEx(SMPL_SHOOT, 100, 600, 0)
            makeExplosion(cx, cy)
            if (rand() % 100 > 85 || a.image === A45.ENEMY14) makePowerup(cx, cy)
            s_var.score += a.score
            if (a.image === A45.ENEMY08) {
              const vx = a.vx
              makeEnemyBullet(cx, cy, vx - 1, -0.5); makeEnemyBullet(cx, cy, vx - 0.5, 1)
              makeEnemyBullet(cx, cy, vx + 0.5, -1); makeEnemyBullet(cx, cy, vx + 1, 0.5)
            }
          }
        } else playSoundId(SMPL_HIT)
      } else if (a.type === SO_PLAYER && b.type === SO_ENEMY) killPlayer()
      else if (a.type === SO_PLAYER && b.type === SO_ENEMY_BULLET) killPlayer()
      else if (a.type === SO_PLAYER && b.type === SO_POWERUP) {
        s_var.power_gauge++
        if (s_var.power_gauge >= 6) {
          s_var.power_gauge = 0
          if (s_var.power_level === 7) s_var.score += 1000000
          else s_var.power_level = Math.min(s_var.power_level + 1, 7)
          playSoundId(SMPL_HEART)
        } else playSoundId(SMPL_STAR)
        b.alive = 0
      }
    }
  }
}

function activateSign(gameOver: number, vy: number): void {
  s_sign.alive = 1; s_sign.type = SO_SIGN; s_sign.d1 = gameOver
  const b = gameOver ? signGameOver : signLetsGo
  s_sign.x = 80 - (b.w >> 1); s_sign.y = 120; s_sign.vx = 0; s_sign.vy = vy
}

function resetAllObjects(): void {
  for (const arr of [s_powerup, s_enemy, s_p_bullet, s_e_bullet, s_explosion]) for (const o of arr) o.alive = 0
  s_var.guardian_active = 0
}

// ---- rendering ----
function drawObject(bmp: BITMAP, o: TspaceObject): void {
  const x = o.x | 0, y = o.y | 0
  if (o.type !== SO_EXPLOSION) {
    if (!o.hit || o.type === SO_PLAYER_BULLET) drawSprite(bmp, spr(o.image), x, y)
    else drawSpriteTinted(bmp, spr(o.image), x, y, 4)
  } else {
    const c = (o.energy + 8) >> 3
    if (c > 1) circle(bmp, x + 15, y + 15, o.image + 9, c)
    if (c > 2) circle(bmp, x + 15, y + 15, o.image + 8, c - 1)
    if (c > 3) circle(bmp, x + 15, y + 15, o.image + 7, c - 2)
    drawTransSpriteBlend(bmp, s_expl_frame[o.image], x, y)
  }
}

function drawStatusBar(bmp: BITMAP, x: number, y: number): void {
  blit(spr(A45.STATUSBAR), bmp, 0, 0, 0, 109, 160, 11)
  for (let i = 0; i < s_var.lives; i++) drawSprite(bmp, spr(A45.ST_LIFE), x + 3 + i * 8, y + 3)
  for (let i = 0; i < 5; i++) drawSprite(bmp, spr(i < s_var.power_gauge ? A45.ST_STAR_ON : A45.ST_STAR_OFF), x + 36 + i * 8, y + 3)
  const scoreStr = `${s_var.show_score}`
  const padded = scoreStr.padStart(11, '0')
  textoutRight(bmp, spaceFont, padded, x + 160, y + 2, 3)
  if (s_var.score) textoutRight(bmp, spaceFont, scoreStr, x + 160, y + 2, 4)
}

function drawFrame(bmp: BITMAP): void {
  const g = timer.game_count % 160
  blit(spr(A45.BG1), bmp, 0, 0, -g, 0, 160, 120)
  blit(spr(A45.BG1), bmp, 0, 0, 160 - g, 0, 160, 120)
  for (const s of s_star) putpixel(bmp, s.x, s.y, s.color)
  for (const o of s_powerup) if (o.alive) drawObject(bmp, o)
  for (const o of s_enemy) if (o.alive) drawObject(bmp, o)
  if (s_player.alive) drawObject(bmp, s_player)
  for (const o of s_p_bullet) if (o.alive) drawObject(bmp, o)
  for (const o of s_e_bullet) if (o.alive) drawObject(bmp, o)
  if (s_sign.alive) drawSprite(bmp, s_sign.d1 ? signGameOver : signLetsGo, s_sign.x | 0, s_sign.y | 0)
  for (const o of s_explosion) if (o.alive) drawObject(bmp, o)
  drawStatusBar(bmp, 0, 109)
}

function animateScore(): void {
  const d = s_var.score - s_var.show_score
  if (d > 100000) s_var.show_score += 100000
  else if (d > 25000) s_var.show_score += 25000
  else if (d > 10000) s_var.show_score += 10000
  else if (d > 5000) s_var.show_score += 5000
  else if (s_var.show_score < s_var.score) s_var.show_score += 1000
}

function pumpLevel(): void {
  if (!s_var.guardian_active) s_var.level_counter++
  if (s_var.level_counter >= 80) {
    s_var.level_counter = 0
    while (s_level[s_var.event_counter].when === s_var.level_offset) {
      const e = s_level[s_var.event_counter]
      if (e.enemy_type < 0) { s_var.event_counter = 0; s_var.level_offset = 0; s_var.difficulty++ }
      else { makeEnemyWave(e); s_var.event_counter++ }
    }
    s_var.level_offset++
  }
}

function textoutOutlineCenter(bmp: BITMAP, txt: string, cx: number, y: number): void {
  const x = cx - (textLength(theFont, txt) >> 1)
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) textout(bmp, theFont, txt, x + dx, y + dy, 1)
  textout(bmp, theFont, txt, x, y, 4)
}

function* pauseShooter(swap: BITMAP): Generator<unknown, number, unknown> {
  playSoundId(SMPL_PAUSE)
  transformBitmap(swap, -1)
  textoutOutlineCenter(swap, '<<< GAME PAUSED >>>', 80, 40)
  textoutOutlineCenter(swap, 'esc to quit', 80, 60)
  textoutOutlineCenter(swap, 'any key to resume', 80, 70)
  while (key[KEY.ESC]) yield
  clearKeybuf()
  let done = 0
  while (!done) {
    pollControl(s_var.ctrl)
    if (isFire(s_var.ctrl) || isJump(s_var.ctrl) || keypressed()) done = 1
    if (key[KEY.ESC]) done = -1
    yield
  }
  playSoundId(done === -1 ? SMPL_MENU : SMPL_PAUSE)
  return done
}

function initShooter(a: Assets): boolean {
  s_data = a.a45ByIndex
  spaceFont = a.fonts.get('a45:SPACE_FONT')!
  theFont = a.fonts.get('data:THE_FONT')!
  signLetsGo = a.data.get('LETSGO')!
  signGameOver = a.data.get('GAME_OVER')!
  if (!s_data[A45.SHIP]) return false
  for (const s of s_star) makeRandomStar(s)
  s_expl_frame = generateExplosions()
  resetAllObjects()
  s_sign.alive = 0
  s_player.image = A45.SHIP; s_player.alive = 1; s_player.type = SO_PLAYER
  s_player.bx = 0; s_player.by = 6; s_player.bw = spr(s_player.image).w - 1; s_player.bh = spr(s_player.image).h - 10
  s_var.level_offset = 0; s_var.level_counter = 0; s_var.event_counter = 0
  s_var.lives = 3; s_var.power_gauge = 0; s_var.power_level = 1
  s_var.score = 0; s_var.show_score = 0; s_var.player_wait = 0; s_var.guardian_active = 0; s_var.difficulty = 1
  return true
}

export interface ShooterDeps {
  hiScore: (swap: BITMAP, a: Assets, score: number) => Generator<unknown, void, unknown>
}

// runs the shooter; returns 0 normally, -1 on init failure.
export function* runShooter(swap: BITMAP, a: Assets, deps: ShooterDeps): Generator<unknown, number, unknown> {
  if (!initShooter(a)) return -1
  s_var.ctrl = game.ctrl
  let playing = 1, quit = 0
  setupPlayer()
  startSpaceMusic(0)
  s_fade_music = false
  s_music_vol = MUSIC_VOLUME / 255
  drawFrame(swap)
  yield* fadeInPal(100)
  timer.game_count = 0
  activateSign(0, -1)

  while (playing || s_sign.alive) {
    if (s_fade_music) { s_music_vol *= 0.98; setMusicVolume(s_music_vol) }
    moveStars()
    if (s_player.alive) updatePlayer()
    for (const o of s_enemy) if (o.alive) updateObject(o)
    for (const o of s_p_bullet) if (o.alive) updateObject(o)
    for (const o of s_e_bullet) if (o.alive) updateObject(o)
    for (const o of s_powerup) if (o.alive) updateObject(o)
    for (const o of s_explosion) if (o.alive) updateObject(o)
    if (s_sign.alive) updateObject(s_sign)

    checkCollision(s_enemy, s_p_bullet)
    checkCollision([s_player], s_powerup)
    if (!key[KEY.SPACE]) checkCollision([s_player], s_e_bullet)
    checkCollision([s_player], s_enemy)

    pumpLevel()

    if (key[KEY.ESC]) {
      key[KEY.ESC] = false
      const r = yield* pauseShooter(swap)
      if (r < 0) { playing = 0; quit = 1; s_sign.alive = 0 }
    }

    animateScore()

    if (s_var.player_wait === 50) {
      s_var.lives--
      s_var.power_gauge = 0
      if (s_var.lives === 0) { activateSign(1, -1); s_fade_music = true; playing = 0; s_var.player_wait = 999999 }
      else {
        yield* fadeOutPalBlack(100)
        s_var.show_score = s_var.score
        resetAllObjects()
        s_var.level_counter = -40
        s_var.level_offset = Math.max(s_var.level_offset - 8, 0)
        while (s_level[s_var.event_counter].when >= s_var.level_offset && s_var.event_counter > 0) s_var.event_counter--
        if (s_level[s_var.event_counter].when < s_var.level_offset) s_var.event_counter++
        s_var.level_offset = s_level[s_var.event_counter].when
        drawFrame(swap)
        yield* fadeInPalBlack(100)
        activateSign(0, -1)
      }
    }
    if (s_var.player_wait === 1) setupPlayer()
    if (s_var.player_wait) s_var.player_wait--

    drawFrame(swap)
    yield
  }

  stopMusic()
  yield* fadeOutPalBlack(100)
  if (!quit) yield* deps.hiScore(swap, a, s_var.score)
  return 0
}
