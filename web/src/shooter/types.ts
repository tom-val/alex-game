// Shooter bonus-stage types & constants (shooter.h).
import type { Tcontrol } from '../game/control'

// object types
export const SO_PLAYER = 1, SO_POWERUP = 2, SO_ENEMY = 3, SO_PLAYER_BULLET = 4
export const SO_ENEMY_BULLET = 5, SO_EXPLOSION = 6, SO_SIGN = 7
// bullet/enemy damage flags
export const SF_NORMAL = 0x01, SF_ION = 0x02, SF_WAVE = 0x04
// movement types
export const SM_STRAIGHT = 1, SM_GO_DELAY = 2, SM_SIN_WAVE = 3, SM_COS_WAVE = 4, SM_BOSS_1 = 5

export interface TspaceObject {
  type: number
  energy: number
  image: number
  flags: number
  alive: number
  hit: number
  fire_counter: number
  score: number
  movement_type: number
  x: number; y: number; vx: number; vy: number
  t: number; d1: number; d2: number; tx: number; ty: number
  bx: number; by: number; bw: number; bh: number
}

export interface TspaceStar { x: number; y: number; dx: number; color: number }

export interface TshooterData {
  level_offset: number
  level_counter: number
  event_counter: number
  guardian_active: number
  difficulty: number
  score: number
  show_score: number
  lives: number
  power_gauge: number
  power_level: number
  player_wait: number
  ctrl: Tcontrol
}

export interface TshooterEvent {
  when: number
  enemy_type: number
  movement_type: number
  num: number
  x: number; y: number; vx: number; vy: number
  d1: number; d2: number
}

export function newObject(): TspaceObject {
  return {
    type: 0, energy: 0, image: 0, flags: 0, alive: 0, hit: 0, fire_counter: -1, score: 0,
    movement_type: 0, x: 0, y: 0, vx: 0, vy: 0, t: 0, d1: 0, d2: 0, tx: 0, ty: 0,
    bx: 0, by: 0, bw: 0, bh: 0,
  }
}
