// Enemy spawning (init_map) + collision resolution (bullets<->enemies,
// alex<->enemies, enemy-bullets<->alex). Faithful port of main.c.
import {
  Tactor, makeActor, killActor,
  AC_NORM, AC_DEAD, AC_BALL, AC_FLAT, AC_EAT,
  ACF_JUMPABLE, ACF_FLATABLE, ACF_HURTS, ACF_SHOOTABLE, ACF_BOUNCEABLE, ACF_ROLLABLE, ACF_ROLLABLE_BACK,
  MAX_ACTORS,
} from './actor'
import {
  Tmap, typeAt, mapPos,
  MAP_ENEMY1, MAP_ENEMY2, MAP_ENEMY3, MAP_ENEMY4, MAP_ENEMY5, MAP_ENEMY6, MAP_GUARD1, MAP_GUARD2, MAP_WIN_KILL_ALL,
} from './map'
import { D } from './data-index'
import { getFreeParticle, setParticle, createBurst } from './particle'
import { woundPlayer } from './player'
import {
  playSound, playSoundId, playSoundIdEx,
  SMPL_JUMP, SMPL_MASH, SMPL_HURT, SMPL_A_DIE, SMPL_E_DIE, SMPL_HIT, SMPL_EAT, SMPL_ENGINE,
} from '../engine/sound'
import { isJump } from './control'
import { game } from './state'

// AABB overlap (check_bb_collision)
function bb(x1: number, y1: number, w1: number, h1: number, x2: number, y2: number, w2: number, h2: number): boolean {
  return !(x1 >= x2 + w2 || x2 >= x1 + w1 || y1 >= y2 + h2 || y2 >= y1 + h1)
}

// init_map: scan the map and spawn one actor per enemy/boss marker.
export function initMap(m: Tmap): void {
  m.win_conditions_fullfilled = 0
  m.num_enemies = 0
  for (let i = 1; i < MAX_ACTORS; i++) game.actors[i].active = 0

  const ENEMY_TYPES = new Set([
    MAP_ENEMY1, MAP_ENEMY2, MAP_ENEMY3, MAP_ENEMY4, MAP_ENEMY5, MAP_ENEMY6, MAP_GUARD1, MAP_GUARD2,
  ])
  const data = game.dataByIndex
  for (let x = 0; x < m.width; x++) {
    for (let y = 0; y < m.height; y++) {
      const p = mapPos(m, x, y)
      const t = typeAt(m, p)
      if (!ENEMY_TYPES.has(t)) continue
      const a = makeActor(game.actors, x << 4, (y << 4) + 16, data)
      if (!a) continue
      switch (t) {
        case MAP_ENEMY1:
          a.type = MAP_ENEMY1; a.num_frames = 4
          a.frames = [D.ENEMY1_01, D.ENEMY1_02, D.ENEMY1_03, D.ENEMY1_04]
          a.flat_frame = D.ENEMY1_05
          a.w = 12; a.h = 14; a.ox = 2; a.oy = 2
          a.flags = ACF_JUMPABLE | ACF_FLATABLE | ACF_HURTS | ACF_SHOOTABLE | ACF_ROLLABLE
          m.num_enemies++
          break
        case MAP_ENEMY2:
          a.type = MAP_ENEMY2; a.num_frames = 4
          a.frames = [D.ENEMY2_01, D.ENEMY2_02, D.ENEMY2_03, D.ENEMY2_04]
          a.flat_frame = D.ENEMY2_05
          a.w = 12; a.h = 19; a.ox = 2; a.oy = 5
          a.flags = ACF_JUMPABLE | ACF_FLATABLE | ACF_HURTS | ACF_SHOOTABLE | ACF_ROLLABLE
          m.num_enemies++
          break
        case MAP_ENEMY3:
          a.type = MAP_ENEMY3; a.num_frames = 1
          a.frames = [D.ENEMY3]
          a.w = 30; a.h = 16; a.ox = 1; a.oy = 112 - 16
          a.flags = ACF_HURTS
          break
        case MAP_ENEMY4:
          a.type = MAP_ENEMY4; a.num_frames = 1
          a.frames = [D.ENEMY4]
          a.w = 12; a.h = 14; a.ox = 2; a.oy = 2
          a.flags = ACF_HURTS | ACF_SHOOTABLE | ACF_ROLLABLE
          m.num_enemies++
          break
        case MAP_ENEMY5:
          a.type = MAP_ENEMY5; a.num_frames = 1
          a.frames = [D.ENEMY5_01]
          a.w = 12; a.h = 14; a.ox = 2; a.oy = 2
          a.flags = ACF_JUMPABLE | ACF_HURTS | ACF_SHOOTABLE | ACF_ROLLABLE
          m.num_enemies++
          break
        case MAP_ENEMY6:
          a.type = MAP_ENEMY6; a.num_frames = 0; a.flags = 0
          break
        case MAP_GUARD1:
          a.type = MAP_GUARD1; a.energy = 100; a.num_frames = 4; a.hit_offset = 4
          a.frames = [D.GUARD1_1, D.GUARD1_2, D.GUARD1_3, D.GUARD1_4]
          a.w = 32; a.h = 32; a.ox = 0; a.oy = 0
          a.flags = ACF_HURTS | ACF_ROLLABLE_BACK
          m.num_enemies++
          a.sound = SMPL_ENGINE
          playSoundIdEx(a.sound, 100, 1000, 1)
          break
        case MAP_GUARD2:
          a.type = MAP_GUARD2; a.energy = 150; a.num_frames = 2
          a.frames = [D.GUARD2_1a, D.GUARD2_1b]
          a.w = 32; a.h = 32; a.ox = 0; a.oy = 16
          a.flags = ACF_HURTS | ACF_JUMPABLE | ACF_BOUNCEABLE
          m.num_enemies++
          break
      }
    }
  }
}

// bullets (good) vs enemies
export function checkBulletsWithEnemies(): void {
  const m = game.map!
  for (const b of game.bullets) {
    if (!b.exist || b.bad !== 0) continue
    for (let e = 1; e < MAX_ACTORS; e++) {
      const a = game.actors[e]
      if (a.active && a.status === AC_NORM && (a.flags & ACF_SHOOTABLE)) {
        if (bb(b.x, b.y, 7, 6, a.x, a.y - a.h, 16, a.h)) {
          killActor(a)
          m.num_enemies--
          a.direction = b.dx > 0 ? 0 : 1
          b.exist = 0
          createBurst(game.particles, (b.x | 0) + 4, (b.y | 0) + 3, 4, 8, 0, -1)
          playSoundId(SMPL_E_DIE)
        }
      }
    }
  }
}

// enemy bullets vs alex
export function checkBulletsWithAlex(): void {
  const p = game.player
  const alex = p.actor
  for (const b of game.bullets) {
    if (!b.exist || !b.bad || !b.bmp) continue
    if (alex.status === AC_DEAD) continue
    if (bb(b.x + 1, b.y + 1, b.bmp.w - 1, b.bmp.h - 1, alex.x + 4, alex.y - 16, 8, 16)) {
      if (!p.wounded) {
        woundPlayer(p)
        playSound(alex.status === AC_DEAD ? SMPL_A_DIE : SMPL_HURT)
      }
      b.exist = 0
      createBurst(game.particles, (b.x | 0) + 4, (b.y | 0) + 3, 4, 16, 0, -1)
    }
  }
}

// alex vs enemies (stomp / roll / hurt / eat)
export function checkAlexWithEnemies(): void {
  const p = game.player
  const alex = p.actor
  if (alex.status === AC_DEAD) return
  for (let e = 1; e < MAX_ACTORS; e++) {
    const a = game.actors[e]
    a.is_hit = 0
    if (!a.active || alex.status === AC_DEAD || !(a.flags & ACF_HURTS)) continue

    // stomp from above
    if (alex.dy >= 0 && a.status === AC_NORM && p.jumping && alex.status !== AC_BALL && (a.flags & ACF_JUMPABLE)) {
      if (bb(alex.x + 2, alex.y + 12 - 16, 12, 8, a.x, a.y - a.h, a.w, 4)) {
        const pt = getFreeParticle(game.particles)
        if (pt) setParticle(pt, a.x + (a.w >> 1), alex.y, 0, 0, 0, 5, D.PARTICLE_BOPP)

        if (a.flags & ACF_FLATABLE) { a.status = AC_FLAT; a.counter = 0 }
        else if (!(a.flags & ACF_BOUNCEABLE)) {
          killActor(a); game.map!.num_enemies--; a.direction = alex.direction ? 0 : 1
        }

        if (a.flags & ACF_BOUNCEABLE) {
          alex.y = a.y - a.h - 6
          p.dy = -15; p.jumping = 1
          playSound(SMPL_JUMP)
          if (a.mode === 0) { a.mode = 4; a.counter = 0 }
        } else {
          p.dy = -5
          playSound(SMPL_MASH)
          if (isJump(game.ctrl)) { p.dy = -20; p.jumping = 1; playSound(SMPL_JUMP) }
        }
      }
      continue
    }

    // side contact: hurt / knock / roll-kill
    if (a.status === AC_NORM || (a.status === AC_FLAT && alex.status === AC_BALL)) {
      if (bb(alex.x + (alex.direction ? 0 : 8), alex.y - 16, 8, 16, a.x + a.ox, a.y - a.h, a.w, a.h)) {
        let wounded = 0
        if (alex.status === AC_BALL) {
          if (a.flags & ACF_ROLLABLE) {
            killActor(a); game.map!.num_enemies--; a.direction = alex.direction ? 0 : 1; playSound(SMPL_E_DIE)
          } else if (a.flags & ACF_ROLLABLE_BACK) {
            if (a.direction === alex.direction) { a.energy--; a.is_hit = 1; playSound(SMPL_HIT) }
            else wounded = 1
          } else wounded = 1
        } else wounded = 1

        if (!p.wounded && wounded) {
          woundPlayer(p)
          if (alex.status === AC_DEAD) { alex.direction = a.direction; playSound(SMPL_A_DIE) }
          else playSound(SMPL_HURT)
        }
      }
    } else if (a.status === AC_FLAT && alex.status !== AC_BALL) {
      // eat a flattened enemy
      if (bb(alex.x + (alex.direction ? 16 : -8), alex.y, 8, 16, a.x + 2, a.y + 8, 12, 8)) {
        a.active = 0; game.map!.num_enemies--
        alex.status = AC_EAT; p.score += 50; p.eat_counter = 0
        playSound(SMPL_EAT)
      }
    }
  }
}

// win-condition update (called each tick after collisions)
export function updateWinConditions(m: Tmap): boolean {
  if (m.num_enemies === 0) m.win_conditions_fullfilled |= m.win_conditions & MAP_WIN_KILL_ALL
  return m.win_conditions !== 0 && m.win_conditions_fullfilled === m.win_conditions
}
