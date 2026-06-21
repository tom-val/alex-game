// Actor struct + shared helpers (actor.h / actor.c). The full enemy AI lands in
// M4; this provides the Tactor the player (actor[0]) needs plus animate_actor.
import type { BITMAP } from '../engine/bitmap'

// exclusive actor modes
export const AC_NORM = 1, AC_EAT = 2, AC_FULL = 3, AC_SPIT = 4
export const AC_DEAD = 5, AC_BALL = 6, AC_FLAT = 7

// actor attribute flags
export const ACF_JUMPABLE = 0x01, ACF_FLATABLE = 0x02, ACF_HURTS = 0x04
export const ACF_SHOOTABLE = 0x08, ACF_BOUNCEABLE = 0x10
export const ACF_ROLLABLE = 0x20, ACF_ROLLABLE_BACK = 0x40

export const MAX_ACTORS = 64

export interface Tactor {
  active: number
  status: number
  type: number
  x: number; y: number; dy: number; dx: number
  w: number; h: number; ox: number; oy: number; tx: number
  direction: number
  // sprite NAMES for animation frames (the C used datafile indices)
  frames: string[]
  flat_frame: string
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
  data: Map<string, BITMAP>
}

export function makeActor(data: Map<string, BITMAP>): Tactor {
  return {
    active: 0, status: AC_NORM, type: 0,
    x: 0, y: 0, dy: 0, dx: 0,
    w: 16, h: 16, ox: 0, oy: 0, tx: 0,
    direction: 1, frames: [], flat_frame: '', frame: 0, num_frames: 0,
    anim_counter: 0, anim_max: 4, hit_offset: 0, counter: 0, flags: 0,
    mode: 0, toggle: 0, ymax: 0, energy: 0, is_hit: 0, sound: -1, data,
  }
}

export function animateActor(a: Tactor): void {
  a.anim_counter++
  if (a.anim_counter > a.anim_max) {
    a.anim_counter = 0
    a.frame++
    if (a.frame >= a.num_frames) a.frame = 0
  }
}
