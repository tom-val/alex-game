// Sound effect ids (main.h) + playback. Audio wiring lands in M8; for now
// playSound is a no-op so all gameplay call sites can be in place.
export const SMPL_STARTUP = 0
export const SMPL_POINT = 1
export const SMPL_JUMP = 2
export const SMPL_MASH = 3
export const SMPL_EAT = 4
export const SMPL_SPIT = 5
export const SMPL_A_DIE = 6
export const SMPL_HIT = 7
export const SMPL_CRUSH = 8
export const SMPL_E_DIE = 10
export const SMPL_HEART = 11
export const SMPL_HURT = 12
export const SMPL_XTRALIFE = 13
export const SMPL_CHERRY = 14
export const SMPL_MENU = 15
export const SMPL_SHOOT = 16
export const SMPL_SPIN = 17
export const SMPL_STAR = 18
export const SMPL_CRUSH_LAND = 19
export const SMPL_PAUSE = 20
export const SMPL_ENGINE = 21
export const SMPL_CHOPPER = 22
export const SMPL_SHIP = 23
export const SMPL_TALK = 24
export const SMPL_BEAM = 25

export function playSound(_id: number): void {
  // M8: route to WebAudio sample playback.
}

// Positional / looping SFX variants (M8). No-ops for now so call sites are in place.
export function playSoundId(_id: number): void {}
export function playSoundIdEx(_id: number, _vol: number, _freq: number, _loop: number): void {}
export function adjustSoundIdEx(_id: number, _x: number): void {}
export function stopSoundId(_id: number): void {}
