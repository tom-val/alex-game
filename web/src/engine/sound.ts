// Sound effect ids (main.h) + a thin, Node-safe facade over an audio backend.
// The real WebAudio/chiptune backend (audio.ts) registers itself at runtime via
// setAudioBackend(); in headless tests the backend stays null and calls no-op.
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

// music module pattern orders (main.h MOD_*; into the MSC_GAME module)
export const MOD_INTRO_SONG = 0x00
export const MOD_MENU_SONG = 0x08
export const MOD_BOSS_SONG = 0x0c
export const MOD_OUTRO_SONG = 0x11
export const MOD_PLAYER_DIES = 0x1a
export const MOD_LEVEL_DONE = 0x1b
export const MOD_GAME_OVER = 0x1c
export const MOD_LEVEL_SONG = 0x1d

// volumes from alex4.ini (0..255)
export const SAMPLE_VOLUME = 50
export const MUSIC_VOLUME = 120

export interface AudioBackend {
  playSample(id: number, vol: number, pan: number, freq: number, loop: number): void
  stopSample(id: number): void
  adjustSampleByPos(id: number, x: number): void
  startMusic(order: number): void
  stopMusic(): void
  pauseMusic(): void
  resumeMusic(): void
  startSpaceMusic(order: number): void
  setMusicVolume(v: number): void
}

let backend: AudioBackend | null = null
let currentMusicOrder = -1

export function setAudioBackend(b: AudioBackend | null): void {
  backend = b
  // resume whatever music the current screen asked for before audio was ready
  if (b && currentMusicOrder >= 0) b.startMusic(currentMusicOrder)
}

// play_sound / play_sound_id: default settings (vol = sample_volume, centered).
export function playSound(id: number): void { backend?.playSample(id, SAMPLE_VOLUME, 128, 1000, 0) }
export function playSoundId(id: number): void { backend?.playSample(id, SAMPLE_VOLUME, 128, 1000, 0) }

// play_sound_id_ex: v = sample_volume * vol/100
export function playSoundIdEx(id: number, vol: number, freq: number, loop: number): void {
  backend?.playSample(id, (SAMPLE_VOLUME * vol) / 100, 128, freq, loop)
}

export function adjustSoundIdEx(id: number, x: number): void { backend?.adjustSampleByPos(id, x) }
export function stopSoundId(id: number): void { backend?.stopSample(id) }

export function startMusic(order: number): void { currentMusicOrder = order; backend?.startMusic(order) }
export function stopMusic(): void { currentMusicOrder = -1; backend?.stopMusic() }
export function pauseMusic(): void { backend?.pauseMusic() }
export function resumeMusic(): void { backend?.resumeMusic() }
// SPACEMOD (shooter). currentMusicOrder is cleared so the menu re-starts game music.
export function startSpaceMusic(order: number): void { currentMusicOrder = -1; backend?.startSpaceMusic(order) }
export function setMusicVolume(v: number): void { backend?.setMusicVolume(v) }
export function pollMusic(): void { /* the worklet runs on its own thread */ }
