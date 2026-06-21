// Runtime singletons shared across gameplay (mirrors the C globals: data, map,
// player, ctrl, bullet[], particle[], actor[]).
import type { BITMAP } from '../engine/bitmap'
import type { Tmap } from './map'
import type { Tcontrol } from './control'
import type { Tbullet } from './bullet'
import type { Tparticle } from './particle'
import type { Tplayer } from './player'
import type { Tactor } from './actor'

export interface GameState {
  data: Map<string, BITMAP>
  dataByIndex: (BITMAP | undefined)[]
  map: Tmap | null
  player: Tplayer
  ctrl: Tcontrol
  bullets: Tbullet[]
  particles: Tparticle[]
  actors: Tactor[]
}

// Populated at boot (setupGame) before any level runs.
export const game = {} as GameState
