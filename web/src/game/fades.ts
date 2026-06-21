// Palette fade routines (faithful port of main.c). The visible art uses palette
// indices 1..4; fades reassign live entries 1..4 from org_pal in 3 discrete
// steps. As generators, each `yield` advances one 50 Hz tick.
import { setColor, orgPal } from '../engine/palette'

export function* fadeRest(msec: number): Generator {
  const n = Math.floor(msec / 20)
  for (let i = 0; i < n; i++) yield
}

// white -> 4-color
export function* fadeInPal(delay = 100): Generator {
  setColor(1, orgPal[3])
  yield* fadeRest(delay)
  setColor(1, orgPal[2]); setColor(2, orgPal[3])
  yield* fadeRest(delay)
  setColor(1, orgPal[1]); setColor(2, orgPal[2]); setColor(3, orgPal[3])
  yield* fadeRest(delay)
}

// 4-color -> white
export function* fadeOutPal(delay = 100): Generator {
  setColor(1, orgPal[2]); setColor(2, orgPal[3]); setColor(3, orgPal[4])
  yield* fadeRest(delay)
  setColor(1, orgPal[3]); setColor(2, orgPal[4])
  yield* fadeRest(delay)
  setColor(1, orgPal[4])
  yield* fadeRest(delay)
}

// black -> 4-color
export function* fadeInPalBlack(delay = 100): Generator {
  setColor(4, orgPal[2])
  yield* fadeRest(delay)
  setColor(3, orgPal[2]); setColor(4, orgPal[3])
  yield* fadeRest(delay)
  setColor(2, orgPal[2]); setColor(3, orgPal[3]); setColor(4, orgPal[4])
  yield* fadeRest(delay)
}

// 4-color -> black
export function* fadeOutPalBlack(delay = 100): Generator {
  setColor(2, orgPal[1]); setColor(3, orgPal[2]); setColor(4, orgPal[3])
  yield* fadeRest(delay)
  setColor(3, orgPal[1]); setColor(4, orgPal[2])
  yield* fadeRest(delay)
  setColor(4, orgPal[1])
  yield* fadeRest(delay)
}

// set all art colors to white (lightest)
export function wipePal(): void {
  setColor(1, orgPal[4]); setColor(2, orgPal[4]); setColor(3, orgPal[4]); setColor(4, orgPal[4])
}
