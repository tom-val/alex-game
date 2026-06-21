// Actor system (actor.c): enemy/boss AI, animation, draw. The player is
// actor[0]; enemies are actor[1..63]. Frames are datafile object indices.
import type { BITMAP } from '../engine/bitmap'
import { drawSprite, drawSpriteHFlip, drawSpriteVFlip, drawSpriteVHFlip } from '../engine/blit'
import { timer } from '../engine/timer'
import { rand } from '../engine/rand'
import {
  playSoundId, adjustSoundIdEx, stopSoundId,
  SMPL_E_DIE, SMPL_CRUSH, SMPL_CRUSH_LAND, SMPL_SHOOT,
} from '../engine/sound'
import {
  Tmap, isGround, mapPos, typeAt, setTile, setMask, setType, adjustYpos,
  MAP_ENEMY2, MAP_ENEMY3, MAP_ENEMY4, MAP_ENEMY5, MAP_ENEMY6, MAP_GUARD1, MAP_GUARD2, MAP_BRK, MAP_WIN_KILL_GUARDIAN,
} from './map'
import { getFreeBullet, setBullet } from './bullet'
import { getFreeParticle, setParticle, createBurst } from './particle'
import { D } from './data-index'
import { game } from './state'

// exclusive actor modes
export const AC_NORM = 1, AC_EAT = 2, AC_FULL = 3, AC_SPIT = 4
export const AC_DEAD = 5, AC_BALL = 6, AC_FLAT = 7

// actor attribute flags
export const ACF_JUMPABLE = 0x01, ACF_FLATABLE = 0x02, ACF_HURTS = 0x04
export const ACF_SHOOTABLE = 0x08, ACF_BOUNCEABLE = 0x10
export const ACF_ROLLABLE = 0x20, ACF_ROLLABLE_BACK = 0x40

export const MAX_ACTORS = 64
const PARTICLE_DUST = D.PARTICLE_DUST

export interface Tactor {
  active: number
  status: number
  type: number
  x: number; y: number; dy: number; dx: number
  w: number; h: number; ox: number; oy: number; tx: number
  direction: number
  frames: number[] // datafile object indices
  flat_frame: number
  frame: number
  num_frames: number
  anim_counter: number
  anim_max: number
  hit_offset: number
  counter: number
  flags: number
  mode: number
  toggle: number
  ymax: number
  energy: number
  is_hit: number
  sound: number
  data: (BITMAP | undefined)[] // datafile-index sprite table
}

export function makeActorObj(data: (BITMAP | undefined)[]): Tactor {
  return {
    active: 0, status: AC_NORM, type: 0,
    x: 0, y: 0, dy: 0, dx: 0,
    w: 16, h: 16, ox: 0, oy: 0, tx: 0,
    direction: 1, frames: [], flat_frame: 0, frame: 0, num_frames: 0,
    anim_counter: 0, anim_max: 4, hit_offset: 0, counter: 0, flags: 0,
    mode: 0, toggle: 0, ymax: 0, energy: 1, is_hit: 0, sound: -1, data,
  }
}

// make_actor: claim a free slot (1..63), init defaults; returns it or null.
export function makeActor(a: Tactor[], x: number, y: number, data: (BITMAP | undefined)[]): Tactor | null {
  let i = 0
  while (i < MAX_ACTORS && a[i].active) i++
  if (i >= MAX_ACTORS) return null
  const o = a[i]
  o.active = 1
  o.status = AC_NORM
  o.x = x; o.y = y
  o.direction = 0
  o.data = data
  o.frame = 0
  o.anim_counter = 0
  o.anim_max = 4
  o.dy = o.dx = o.tx = 0
  o.mode = o.toggle = 0
  o.counter = 0
  o.energy = 1
  o.is_hit = 0
  o.sound = -1
  return o
}

export function animateActor(a: Tactor): void {
  a.anim_counter++
  if (a.anim_counter > a.anim_max) {
    a.anim_counter = 0
    a.frame++
    if (a.frame >= a.num_frames) a.frame = 0
  }
}

const getAlex = () => game.player.actor

// spike crusher guardian jump (lands -> mode++)
function crushJump(a: Tactor, m: Tmap): void {
  a.y += a.dy >> 2
  a.dy++
  if (a.x < a.tx) a.x++
  if (a.x > a.tx) a.x--
  if (isGround(m, a.x, a.y - 1)) a.x++
  if (isGround(m, a.x + 31, a.y - 1)) a.x--
  const land = (probe: number) => {
    a.y += adjustYpos(m, a.x + probe, a.y - 1, 1, -1)
    createBurst(game.particles, a.x + 8, a.y, 8, 10, 25, PARTICLE_DUST)
    createBurst(game.particles, a.x + 16, a.y, 8, 10, 25, PARTICLE_DUST)
    createBurst(game.particles, a.x + 24, a.y, 8, 10, 25, PARTICLE_DUST)
    playSoundId(SMPL_CRUSH_LAND)
    a.mode++
  }
  if (isGround(m, a.x + 1, a.y)) land(1)
  else if (isGround(m, a.x + 15, a.y)) land(15)
  else if (isGround(m, a.x + 30, a.y)) land(30)
}

// spike-on jump: breaks MAP_BRK tiles under it, then toggle=1 (stop crushing)
function spikeJump(a: Tactor, m: Tmap): void {
  a.y += a.dy >> 2
  a.dy++
  if (a.x < a.tx) a.x++
  if (a.x > a.tx) a.x--
  if (isGround(m, a.x, a.y - 1)) a.x++
  if (isGround(m, a.x + 31, a.y - 1)) a.x--
  const hit = (probe: number) => {
    const tx = (a.x + probe) >> 4
    const ty = a.y >> 4
    const mp = mapPos(m, tx, ty)
    if (mp >= 0 && typeAt(m, mp) === MAP_BRK) {
      setTile(m, mp, 0); setType(m, mp, 0); setMask(m, mp, 0)
      createBurst(game.particles, (tx << 4) + 7, (ty << 4) + 7, 32, 64, 0, -1)
      createBurst(game.particles, (tx << 4) + 7, (ty << 4) + 7, 32, 64, 0, -1)
      playSoundId(SMPL_CRUSH)
    }
    createBurst(game.particles, a.x + 16, a.y, 8, 6, 25, PARTICLE_DUST)
    playSoundId(SMPL_CRUSH_LAND)
    a.toggle = 1
  }
  if (isGround(m, a.x + 1, a.y)) hit(1)
  if (isGround(m, a.x + 15, a.y)) hit(15)
  if (isGround(m, a.x + 30, a.y)) hit(30)
}

export function updateActorWithMap(a: Tactor, m: Tmap): void {
  if (a.energy <= 0 && a.status === AC_NORM) {
    a.status = AC_DEAD
    playSoundId(SMPL_E_DIE)
    a.dy = -8
    if (a.type === MAP_GUARD1) a.dy = -16
  }

  if (a.status === AC_DEAD) {
    a.x += a.direction ? -1 : 1
    a.dy++
    a.y += a.dy >> 2
    if (a.type === MAP_GUARD1) {
      const p = getFreeParticle(game.particles)
      if (p) setParticle(p, a.x + 8 + (rand() % 16), a.y - 8 - (rand() % 16), 0, 0, -1, 16, D.SMOKE1)
    }
  } else if (a.status === AC_FLAT) {
    if (a.counter > 200) a.x += (a.counter % 3) - 1
    if (++a.counter > 250) a.status = AC_NORM
    if (!isGround(m, a.x + 2, a.y) && !isGround(m, a.x + 13, a.y)) {
      a.dy++
      a.y += a.dy >> 2
      while (isGround(m, a.x + 13, a.y - 2)) { a.y--; a.dy = 0 }
      while (isGround(m, a.x + 2, a.y - 2)) { a.y--; a.dy = 0 }
    }
  } else if (a.type === MAP_ENEMY6) {
    // cannon: fires at the player periodically
    a.mode++
    if (a.mode >= 125) {
      const b = getFreeBullet(game.bullets)
      if (b) {
        const diff = (game.player.actor.x + 8) - (a.x + 8)
        setBullet(b, a.x + (diff > 0 ? 8 : -12), a.y - 16, diff > 0 ? 3 : -3, 0, a.data[D.ENEMY6]!, 1)
        createBurst(game.particles, a.x + (diff > 0 ? 18 : -2), a.y - 8, 8, 8, 25, PARTICLE_DUST)
        a.mode = 0
        playSoundId(SMPL_SHOOT)
      }
    }
  } else if (a.type === MAP_ENEMY4 || a.type === MAP_ENEMY5) {
    // fish: leap out of the water in an arc
    if (a.mode === 0) {
      const b = [8, 14, 18, 21, 23, 26, 28]
      a.ymax = a.y
      a.y = 120
      a.mode++
      a.dy = -b[Math.min(Math.max((Math.abs(a.ymax - a.y) / 16) | 0, 0), 7)]
      a.ymax = a.dy
    } else if (a.mode === 1) {
      a.dy++
      a.y += a.dy >> 2
      if (a.y >= 120) { a.y = 130; a.mode = 2 }
      if (a.type === MAP_ENEMY5) a.frames[0] = a.dy < 0 ? D.ENEMY5_02 : D.ENEMY5_01
    } else if (a.mode >= 2) {
      a.mode++
      if (a.mode > 40) { a.y = 120; a.dy = a.ymax; a.mode = 1 }
    }
  } else if (a.type === MAP_ENEMY3) {
    // stomper/crusher: drops when player is near, then rises back
    if (a.mode === 0) { a.ymax = a.y; a.mode++; a.dy = 0 }
    else if (a.mode === 1) {
      const diff = Math.abs((game.player.actor.x + 8) - (a.x + 16))
      if (diff < 32) { a.mode = 2; a.dy = -4 }
    } else if (a.mode === 2) {
      let hit = 0
      a.dy++
      a.y += a.dy >> 2
      while (isGround(m, a.x + 8, a.y - 1)) { a.y--; hit = 1 }
      while (isGround(m, a.x + 24, a.y - 1)) { a.y--; hit = 1 }
      if (hit) {
        a.dy = -1; a.mode = 3
        playSoundId(SMPL_CRUSH_LAND)
        createBurst(game.particles, a.x + 16, a.y, 8, 6, 25, PARTICLE_DUST)
      }
    } else if (a.mode >= 3) {
      a.mode++
      if (a.mode > 25) {
        if (timer.game_count & 1) a.y += a.dy
        if (a.y <= a.ymax) a.mode = 1
      }
    }
  } else if (a.type === MAP_GUARD2) {
    // ground pounder boss: 13-mode FSM
    const alex = getAlex()
    switch (a.mode) {
      case 0:
        a.frames[0] = D.GUARD2_1a; a.frames[1] = D.GUARD2_1b
        if (++a.counter > 60) { a.mode++; a.counter = 0 }
        break
      case 1:
        a.tx = alex.x - 8
        a.dy = -Math.min(Math.max((Math.abs(a.x - a.tx) / 2) | 0, 10), 30)
        a.mode++
        break
      case 2:
        a.frames[0] = a.frames[1] = D.GUARD2_2
        crushJump(a, m)
        break
      case 3:
        a.mode = 0
        break
      case 4:
        a.frames[0] = a.frames[1] = D.GUARD2_3
        if (++a.counter > 50) { a.mode++; a.counter = 0 }
        break
      case 5:
        a.tx = alex.x - 8
        a.dy = -Math.max((Math.abs(a.x - a.tx) / 2) | 0, 10)
        a.mode++
        a.toggle = 0
        break
      case 6:
        a.frames[0] = a.frames[1] = D.GUARD2_4
        if (a.toggle) crushJump(a, m); else spikeJump(a, m)
        break
      case 7:
        a.frames[0] = a.frames[1] = D.GUARD2_5
        if (++a.counter > 50) { a.mode++; a.counter = 0 }
        break
      case 8: {
        playSoundId(SMPL_SHOOT)
        for (let i = 0; i < 3; i++) {
          const b = getFreeBullet(game.bullets)
          if (b) {
            setBullet(b, a.x + 16, a.y - 32, (rand() % 5) - 2, -((rand() % 5) + 2), a.data[D.BULLET_1]!, 1)
            b.animate = 1; b.gravity = 1
            b.bmp2 = a.data[D.BULLET_2]!
          }
        }
        a.mode++
        break
      }
      case 9:
        if (++a.counter > 10) { a.mode++; a.counter = 0 }
        break
      case 10:
        a.frames[0] = a.frames[1] = D.GUARD2_6
        a.mode++
        break
      case 11:
        if (++a.counter > 10) { a.mode++; a.counter = 0 }
        break
      case 12:
        a.frames[0] = D.GUARD2_1a; a.frames[1] = D.GUARD2_1b
        a.mode = 0
        break
    }
    animateActor(a)
  } else if (a.status === AC_NORM) {
    // generic walker
    if (timer.game_count & 1) a.x += a.direction ? 1 : -1
    animateActor(a)
    if (a.type === MAP_ENEMY2 || a.type === MAP_GUARD1) {
      // turn at ledges (don't walk off)
      if (!isGround(m, a.x + (a.direction ? a.w - 1 : 0), a.y + 2)) a.direction = a.direction ? 0 : 1
    } else {
      // fall off ledges
      if (!isGround(m, a.x + 2, a.y) && !isGround(m, a.x + 13, a.y)) {
        a.dy++
        a.y += a.dy >> 2
        while (isGround(m, a.x + 13, a.y - 1)) { a.y--; a.dy = 0 }
        while (isGround(m, a.x + 2, a.y - 1)) { a.y--; a.dy = 0 }
      }
    }
    // turn at walls
    if (isGround(m, a.x + (a.direction ? a.w : -1), a.y - 2)) a.direction = a.direction ? 0 : 1
  }

  if (a.sound !== -1) adjustSoundIdEx(a.sound, a.x)

  if (a.y > 160 + (a.type === MAP_GUARD2 || a.type === MAP_GUARD1 ? 600 : 0)) {
    if (a.type === MAP_GUARD2 || a.type === MAP_GUARD1) {
      m.win_conditions_fullfilled |= m.win_conditions & MAP_WIN_KILL_GUARDIAN
    }
    a.active = 0
    if (a.sound !== -1) stopSoundId(a.sound)
    if (a.status !== AC_DEAD) m.num_enemies--
  }
}

export function killActor(a: Tactor): void {
  a.status = AC_DEAD
  a.dy = -10
}

export function drawActor(bmp: BITMAP, a: Tactor, x: number, y: number): void {
  if (!a.num_frames) return
  if (a.status === AC_NORM) {
    const spr = a.data[a.frames[a.frame] + (a.is_hit ? a.hit_offset : 0)]
    if (!spr) return
    if (a.direction) drawSpriteHFlip(bmp, spr, x, y - a.h - a.oy)
    else drawSprite(bmp, spr, x, y - a.h - a.oy)
  } else if (a.status === AC_DEAD) {
    const spr = a.data[a.frames[a.frame]]
    if (!spr) return
    if (a.direction) drawSpriteVHFlip(bmp, spr, x, y - a.h - a.oy)
    else drawSpriteVFlip(bmp, spr, x, y - a.h - a.oy)
  } else if (a.status === AC_FLAT) {
    const spr = a.data[a.flat_frame]
    if (!spr) return
    if (a.direction) drawSpriteHFlip(bmp, spr, x, y - a.h - a.oy)
    else drawSprite(bmp, spr, x, y - a.h - a.oy)
  }
}
