// Camera follow logic (main.c::calculate_camera_pos). Walk camera (type 1) and
// roll camera (type 2), with the original's dead-zone + eased panning.
import { AC_BALL } from './actor'
import type { Tmap } from './map'
import type { Tplayer } from './player'

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi))
const sgn = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0)

// persistent state across ticks (the C statics)
let side = 1
let dStep = 0
let count = 0

export function resetCamera(): void {
  side = 1
  dStep = 0
  count = 0
}

export function calculateCameraPos(p: Tplayer, m: Tmap): void {
  const a = p.actor
  const maxOff = m.width * 16 - 160
  const roll = a.status === AC_BALL
  const x = a.x - m.offset_x
  let pan = 1

  if (!roll) {
    // walk camera dead-zone
    if (side) { if (x < 60 && x > 40) pan = 0 }
    else { if (x < 105 && x > 85) pan = 0 }
  } else {
    if (side) { if (x < 34 && x > 8) pan = 0 }
    else { if (x < 136 && x > 111) pan = 0 }
  }

  if (pan) { side = a.direction; count = 0 }
  else { dStep = 0; if (++count > 50) pan = 1 }

  if (pan) {
    let tox: number
    if (!roll) {
      tox = a.direction ? clamp(a.x - 60, 0, maxOff) : clamp(a.x - 85, 0, maxOff)
    } else {
      tox = a.direction ? clamp(a.x - 34, 0, maxOff) : clamp(a.x - 112, 0, maxOff)
    }
    const dTox = tox - m.offset_x
    const ad = Math.abs(dTox)
    let step: number
    if (!roll) {
      if (ad > 1) step = 2; else if (ad > 0) step = 1; else step = 0
    } else {
      if (ad > 70) step = 8
      else if (ad > 60) step = 7
      else if (ad > 50) step = 6
      else if (ad > 40) step = 5
      else if (ad > 30) step = 4
      else if (ad > 20) step = 3
      else if (ad > 1) step = 2
      else if (ad > 0) step = 1
      else step = 0
    }
    if (a.status !== AC_BALL) step = Math.min(step, 3)
    step *= sgn(dTox)
    if (dStep > step) dStep--
    if (dStep < step) dStep++
    m.offset_x = clamp(m.offset_x + dStep, 0, maxOff)
  }
}
