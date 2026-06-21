// Player: struct, init, the full per-tick update_player(), and draw_player().
// Faithful port of player.c + main.c::update_player().
import { BITMAP } from '../engine/bitmap'
import { drawSprite, drawSpriteHFlip, drawSpriteVFlip, rotateSprite } from '../engine/blit'
import { itofix } from '../engine/fixed'
import { timer } from '../engine/timer'
import {
  playSound, SMPL_SPIT, SMPL_HIT, SMPL_JUMP, SMPL_EAT, SMPL_HEART, SMPL_STAR,
  SMPL_CHERRY, SMPL_XTRALIFE, SMPL_A_DIE, SMPL_CRUSH, SMPL_SPIN,
} from '../engine/sound'
import {
  Tactor, makeActorObj, animateActor, AC_NORM, AC_EAT, AC_FULL, AC_SPIT, AC_DEAD, AC_BALL,
} from './actor'
import { D } from './data-index'
import {
  Tmap, isGround, mapPos, itemAt, typeAt, maskAt, setItem,
  setTile, setMask, setType,
  MAP_EGG, MAP_HEART, MAP_STAR, MAP_CHERRY, MAP_1UP, MAP_DEAD, MAP_EXIT, MAP_BRK, MAP_SPIN, MAP_WIN_EXIT,
} from './map'
import { getFreeBullet, setBullet } from './bullet'
import { getFreeParticle, setParticle, createBurst } from './particle'
import { pollControl, isLeft, isRight, isFire, isJump } from './control'
import { game } from './state'

export interface Tplayer {
  actor: Tactor
  score: number
  jumping: number
  jump_pressed: number
  eat_pressed: number
  eat_counter: number
  angle: number
  ammo: number
  lives: number
  health: number
  wounded: number
  dy: number // deferred velocity override (enemy stomps; set by collisions)
  cherries: number
  stars: number
  cherries_taken: number
  stars_taken: number
}

export function makePlayer(data: (BITMAP | undefined)[]): Tplayer {
  const actor = makeActorObj(data)
  actor.active = 1
  return {
    actor, score: 0, jumping: 0, jump_pressed: 0, eat_pressed: 0, eat_counter: 0,
    angle: 0, ammo: 0, lives: 2, health: 1, wounded: 0, dy: 0,
    cherries: 0, stars: 0, cherries_taken: 0, stars_taken: 0,
  }
}

// new_game(reset): set player defaults + walk animation frames.
export function newGame(p: Tplayer, reset: boolean): void {
  if (reset) { p.ammo = 0; p.lives = 2; p.score = 0; p.health = 1 }
  p.eat_counter = 0
  const a = p.actor
  a.active = 1
  a.frames = [D.HERO000, D.HERO001, D.HERO002, D.HERO003, D.HERO_NORM]
  a.num_frames = 4
  a.frame = 0
  a.anim_counter = 0
  a.anim_max = 4
}

// init_player(p, m): place player at the map's start, per level.
export function initPlayer(p: Tplayer, m: Tmap): void {
  const a = p.actor
  a.direction = 1
  let sx = m.start_x
  if (sx < 0) { a.direction = 0; sx = -sx }
  a.x = sx << 4
  a.dy = 0
  a.y = (m.start_y << 4) + 16
  p.jumping = 0
  p.wounded = 0
  p.dy = 0
  p.ammo = 0
  p.eat_counter = 0
  a.status = p.ammo ? AC_FULL : AC_NORM
  p.health = Math.max(p.health, 1)
}

// Count stars/cherries on the map and reset the per-level taken counters.
export function countCollectibles(p: Tplayer, m: Tmap): void {
  let stars = 0, cherries = 0
  for (let i = 0; i < m.width * m.height; i++) {
    if (m.dat[i * 4 + 3] === MAP_STAR) stars++
    if (m.dat[i * 4 + 3] === MAP_CHERRY) cherries++
  }
  p.stars = stars
  p.cherries = cherries
  p.stars_taken = 0
  p.cherries_taken = 0
}

export function killPlayer(p: Tplayer): void {
  p.lives--
  p.ammo = 0
  p.wounded = 0
  p.health = 0
  p.actor.status = AC_DEAD
  p.actor.dy = -15
}

export function woundPlayer(p: Tplayer): void {
  if (p.wounded) return
  p.health--
  p.wounded = 100
  if (p.health <= 0) killPlayer(p)
}

// The full per-tick player update (main.c::update_player).
export function updatePlayer(): void {
  const p = game.player
  const a = p.actor
  const m = game.map!
  const ctrl = game.ctrl
  const oldX = a.x
  let x1: number, x2: number
  if (a.direction) { x1 = 2; x2 = 10 } else { x1 = 13; x2 = 6 }

  pollControl(ctrl)

  if (p.wounded) p.wounded--

  if (a.status !== AC_DEAD) {
    // eat animation
    if (a.status === AC_EAT) {
      p.eat_counter++
      if (p.eat_counter === 8) { a.status = AC_FULL; p.eat_counter = 0 }
    }
    // firing
    if (isFire(ctrl) && a.status === AC_FULL && !p.eat_pressed) {
      a.status = AC_SPIT
      p.eat_pressed = 1
      if (p.ammo) {
        const b = getFreeBullet(game.bullets)
        const egg2 = game.dataByIndex[D.EGG2]
        if (b && egg2) {
          setBullet(b, a.x + 7, a.y - 14, a.direction ? 4 : -4, 0, egg2, 0)
          p.ammo--
          playSound(SMPL_SPIT)
        }
      }
    }
    if (!isFire(ctrl)) {
      p.eat_pressed = 0
      if (p.eat_counter === 0 && a.status !== AC_BALL) {
        a.status = p.ammo ? AC_FULL : AC_NORM
      }
    }

    // horizontal movement
    if (isLeft(ctrl) && a.status !== AC_BALL) {
      a.x -= 1
      if (a.direction) a.x -= 3
      a.direction = 0
      animateActor(a)
    } else if (isRight(ctrl) && a.status !== AC_BALL) {
      a.x += 1
      if (!a.direction) a.x += 3
      a.direction = 1
      animateActor(a)
    }

    // rolling
    if (a.status === AC_BALL) {
      if (a.direction) { p.angle += 8; a.x += 2 } else { p.angle -= 8; a.x -= 2 }
    }

    // horizontal tile collision (4 probes)
    const wallHit = () => {
      a.x = oldX
      if (a.status === AC_BALL) playSound(SMPL_HIT)
      if (a.status === AC_BALL) a.status = AC_NORM
    }
    if (isGround(m, a.x + x1, a.y - 1)) wallHit()
    if (isGround(m, a.x + x2, a.y - 1)) wallHit()
    if (isGround(m, a.x + x1, a.y - 15)) wallHit()
    if (isGround(m, a.x + x2, a.y - 15)) wallHit()

    // gravity / grounding
    if (!isGround(m, a.x + x1, a.y) && !isGround(m, a.x + x2, a.y)) {
      a.dy++
      p.jumping = 1
    } else {
      p.jumping = 0
      a.dy = 0
    }

    // jump
    if (isJump(ctrl) && !p.jumping && !p.jump_pressed) {
      a.dy = -16
      p.jumping = 1
      p.jump_pressed = 1
      playSound(SMPL_JUMP)
    }
    if (!isJump(ctrl)) {
      if (a.dy < 0) a.dy >>= 1
      p.jump_pressed = 0
    }

    // apply vertical velocity
    a.y += a.dy >> 2

    // floor resolution
    while (isGround(m, a.x + x1, a.y - 1)) { a.y--; p.jumping = 0 }
    while (isGround(m, a.x + x2, a.y - 1)) { a.y--; p.jumping = 0 }
    // ceiling resolution
    while (isGround(m, a.x + x1, a.y - 15)) { a.y++; a.dy = 0 }
    while (isGround(m, a.x + x2, a.y - 15)) { a.y++; a.dy = 0 }

    // pickups / eats
    let tx = (a.x + (a.direction ? 10 : 6)) >> 4
    let ty = (a.y - 10) >> 4
    let mp = mapPos(m, tx, ty)
    if (mp >= 0) {
      const item = itemAt(m, mp)
      const ate = () => { setItem(m, mp, 0); if (a.status !== AC_BALL) a.status = AC_EAT; p.eat_counter = 0 }
      if (item === MAP_EGG) { ate(); p.ammo++; playSound(SMPL_EAT) }
      if (item === MAP_HEART) {
        ate()
        if (p.health >= 2) p.score += 100; else p.health++
        playSound(SMPL_HEART)
      }
      if (item === MAP_STAR) {
        ate(); p.score += 100; p.stars_taken++; playSound(SMPL_STAR)
        if (p.stars === p.stars_taken) {
          const pt = getFreeParticle(game.particles)
          if (pt) setParticle(pt, (tx << 4) + 4, ty << 4, 0, -0.5, 0, 50, D.ALL100)
        }
      }
      if (item === MAP_CHERRY) {
        ate(); p.score += 10; p.cherries_taken++; playSound(SMPL_CHERRY)
        if (p.cherries === p.cherries_taken) {
          const pt = getFreeParticle(game.particles)
          if (pt) setParticle(pt, (tx << 4) + 8, ty << 4, 0, -0.5, 0, 50, D.ALL100)
        }
      } else if (item === MAP_1UP) {
        createBurst(game.particles, (tx << 4) + 7, (ty << 4) + 7, 4, 32, 0, -1)
        setItem(m, mp, 0); if (a.status !== AC_BALL) a.status = AC_EAT; p.eat_counter = 0
        p.lives++; playSound(SMPL_XTRALIFE)
      }
    }

    // middle: death / exit
    tx = (a.x + 7) >> 4
    ty = (a.y - 7) >> 4
    mp = mapPos(m, tx, ty)
    m.win_conditions_fullfilled &= ~MAP_WIN_EXIT
    if (mp >= 0) {
      if (typeAt(m, mp) === MAP_DEAD) { killPlayer(p); playSound(SMPL_A_DIE) }
      if (typeAt(m, mp) === MAP_EXIT) m.win_conditions_fullfilled |= m.win_conditions & MAP_WIN_EXIT
    }

    // breakables (while rolling)
    tx = (a.x + (a.direction ? 15 : 0)) >> 4
    ty = (a.y - 7) >> 4
    mp = mapPos(m, tx, ty)
    if (mp >= 0 && typeAt(m, mp) === MAP_BRK && a.status === AC_BALL) {
      setTile(m, mp, 0); setType(m, mp, 0); setMask(m, mp, 0)
      createBurst(game.particles, (tx << 4) + 7, (ty << 4) + 7, 16, 64, 0, -1)
      createBurst(game.particles, (tx << 4) + 7, (ty << 4) + 7, 16, 64, 0, -1)
      playSound(SMPL_CRUSH)
    }

    // spin tile -> become ball
    tx = (a.x + 7) >> 4
    ty = (a.y + 4) >> 4
    mp = mapPos(m, tx, ty)
    if (mp >= 0 && typeAt(m, mp) === MAP_SPIN && a.status !== AC_BALL) {
      const m2 = mapPos(m, tx + (a.direction ? 1 : -1), ty - 1)
      if (m2 >= 0 && !maskAt(m, m2)) { a.status = AC_BALL; playSound(SMPL_SPIN) }
    }
  } else {
    // dead: ragdoll fall
    a.y += a.dy >> 2
    a.dy++
    a.x += a.direction ? 1 : -1
  }
}

// draw_player (player.c)
export function drawPlayer(bmp: BITMAP, p: Tplayer, x: number, y: number): void {
  const a = p.actor
  const spr = (idx: number) => a.data[idx]!
  if (p.wounded && (timer.game_count % 2)) return

  if (a.status === AC_DEAD) {
    drawSpriteVFlip(bmp, spr(D.HERO_JUMP), x, y - 32)
    drawSpriteVFlip(bmp, spr(D.HERO_NORM), x, y - 16)
  } else if (a.status === AC_BALL) {
    if (!a.direction) rotateSprite(bmp, spr(D.HERO_BALL), x, y - 16, itofix(p.angle))
    else rotateSprite(bmp, spr(D.HERO_BALL), x, y - 16, itofix(p.angle + 128), true)
  } else if (a.status !== AC_EAT) {
    let head: BITMAP
    if (a.status === AC_FULL) head = spr(D.HERO_FULL)
    else if (a.status === AC_SPIT) head = spr(D.HERO_SPIT)
    else head = spr(D.HERO_NORM)
    const body = p.jumping ? spr(D.HERO_JUMP) : spr(a.frames[a.frame])
    if (a.direction) {
      drawSpriteHFlip(bmp, body, x, y - 16)
      drawSpriteHFlip(bmp, head, x, y - 16)
    } else {
      drawSprite(bmp, body, x, y - 16)
      drawSprite(bmp, head, x, y - 16)
    }
  } else {
    if (!p.jumping) {
      if (a.direction) drawSpriteHFlip(bmp, spr(D.HERO_EAT), x, y - 16)
      else drawSprite(bmp, spr(D.HERO_EAT), x - 16, y - 16)
    } else {
      const head = spr(D.HERO_SPIT)
      const body = spr(D.HERO_JUMP)
      if (a.direction) {
        drawSpriteHFlip(bmp, body, x, y - 16)
        drawSpriteHFlip(bmp, head, x, y - 16)
      } else {
        drawSprite(bmp, body, x, y - 16)
        drawSprite(bmp, head, x, y - 16)
      }
    }
  }
}
