// Input abstraction (control.c). Samples the engine key[] array each tick into
// a K_* bitmask. Keyboard is always polled; an optional gamepad is OR-combined.
import { key, KEY } from '../engine/input'

export const K_LEFT = 0x01, K_RIGHT = 0x02, K_UP = 0x04, K_DOWN = 0x08
export const K_FIRE = 0x10, K_JUMP = 0x20

export interface Tcontrol {
  use_joy: number
  key_left: number; key_right: number; key_up: number; key_down: number
  key_fire: number; key_jump: number
  flags: number
}

export function initControl(): Tcontrol {
  return {
    use_joy: 0,
    key_up: KEY.UP, key_down: KEY.DOWN, key_left: KEY.LEFT, key_right: KEY.RIGHT,
    key_fire: KEY.LCONTROL, key_jump: KEY.ALT,
    flags: 0,
  }
}

export function pollControl(c: Tcontrol): void {
  let f = 0
  // optional gamepad (first connected pad): dpad/stick + two buttons
  const pads = navigator.getGamepads ? navigator.getGamepads() : []
  const gp = pads && pads[0]
  if (gp) {
    const ax = gp.axes[0] ?? 0, ay = gp.axes[1] ?? 0
    if (ay < -0.4 || gp.buttons[12]?.pressed) f |= K_UP
    if (ay > 0.4 || gp.buttons[13]?.pressed) f |= K_DOWN
    if (ax < -0.4 || gp.buttons[14]?.pressed) f |= K_LEFT
    if (ax > 0.4 || gp.buttons[15]?.pressed) f |= K_RIGHT
    if (gp.buttons[2]?.pressed || gp.buttons[3]?.pressed) f |= K_FIRE
    if (gp.buttons[0]?.pressed || gp.buttons[1]?.pressed) f |= K_JUMP
  }
  if (key[c.key_up]) f |= K_UP
  if (key[c.key_down]) f |= K_DOWN
  if (key[c.key_left]) f |= K_LEFT
  if (key[c.key_right]) f |= K_RIGHT
  if (key[c.key_fire]) f |= K_FIRE
  if (key[c.key_jump]) f |= K_JUMP
  c.flags = f
}

export const isUp = (c: Tcontrol) => (c.flags & K_UP) !== 0
export const isDown = (c: Tcontrol) => (c.flags & K_DOWN) !== 0
export const isLeft = (c: Tcontrol) => (c.flags & K_LEFT) !== 0
export const isRight = (c: Tcontrol) => (c.flags & K_RIGHT) !== 0
export const isFire = (c: Tcontrol) => (c.flags & K_FIRE) !== 0
export const isJump = (c: Tcontrol) => (c.flags & K_JUMP) !== 0
export const isAny = (c: Tcontrol) => c.flags !== 0
