// Browser audio backend: WebAudio SFX + chiptune3 (libopenmpt) module music.
// Registers itself with sound.ts. Created lazily after a user gesture so the
// AudioContext is allowed to start.
import { ChiptuneJsPlayer } from 'chiptune3'
import {
  setAudioBackend, SAMPLE_VOLUME, MUSIC_VOLUME,
  SMPL_STARTUP, SMPL_POINT, SMPL_JUMP, SMPL_MASH, SMPL_EAT, SMPL_SPIT, SMPL_A_DIE,
  SMPL_HIT, SMPL_CRUSH, SMPL_E_DIE, SMPL_HEART, SMPL_HURT, SMPL_XTRALIFE, SMPL_CHERRY,
  SMPL_MENU, SMPL_SHOOT, SMPL_SPIN, SMPL_STAR, SMPL_CRUSH_LAND, SMPL_PAUSE, SMPL_ENGINE,
  SMPL_CHOPPER, SMPL_SHIP, SMPL_TALK, SMPL_BEAM,
} from './sound'
import { game } from '../game/state'

const BASE = import.meta.env.BASE_URL

// SMPL id -> object index in the sfx datafile (main.c sfx_data[i] assignments)
const SMPL_TO_OBJ: Record<number, number> = {
  [SMPL_CHERRY]: 0, [SMPL_CHOPPER]: 1, [SMPL_CRUSH]: 2, [SMPL_A_DIE]: 3, [SMPL_EAT]: 4,
  [SMPL_BEAM]: 5, [SMPL_ENGINE]: 6, [SMPL_HEART]: 7, [SMPL_HIT]: 8, [SMPL_HURT]: 9,
  [SMPL_CRUSH_LAND]: 10, [SMPL_JUMP]: 11, [SMPL_E_DIE]: 12, [SMPL_MENU]: 13, [SMPL_PAUSE]: 14,
  [SMPL_POINT]: 15, [SMPL_SHIP]: 16, [SMPL_SHOOT]: 17, [SMPL_SPIT]: 18, [SMPL_STAR]: 19,
  [SMPL_STARTUP]: 20, [SMPL_MASH]: 21, [SMPL_TALK]: 22, [SMPL_SPIN]: 23, [SMPL_XTRALIFE]: 24,
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi))

let ctx: AudioContext | null = null
const sfxBuf: (AudioBuffer | null)[] = []
interface LoopNode { src: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode }
const looping = new Map<number, LoopNode>()

let player: ChiptuneJsPlayer | null = null
let musicReady = false
const moduleBytes: { game: ArrayBuffer | null; space: ArrayBuffer | null } = { game: null, space: null }
let currentModule: 'game' | 'space' | null = null
let pending: { which: 'game' | 'space'; order: number } | null = null

let initialized = false

export async function initAudio(): Promise<void> {
  if (ctx) { await ctx.resume(); return }
  if (initialized) return
  initialized = true
  ctx = new AudioContext()
  await ctx.resume()

  // --- SFX ---
  try {
    const meta = (await (await fetch(`${BASE}assets/sfx.json`)).json()) as Record<string, { file: string; index: number }>
    const byObj: (AudioBuffer | null)[] = []
    await Promise.all(Object.values(meta).map(async (m) => {
      const ab = await (await fetch(`${BASE}assets/${m.file}`)).arrayBuffer()
      byObj[m.index] = await ctx!.decodeAudioData(ab)
    }))
    for (const k of Object.keys(SMPL_TO_OBJ)) sfxBuf[+k] = byObj[SMPL_TO_OBJ[+k]] ?? null
  } catch (e) { console.warn('[audio] SFX load failed', e) }

  // --- Music (chiptune3 / libopenmpt) ---
  try {
    const music = (await (await fetch(`${BASE}assets/music.json`)).json()) as Record<string, string>
    const [g, s] = await Promise.all([
      (await fetch(`${BASE}assets/music/${music.MSC_GAME}`)).arrayBuffer(),
      music.SPACEMOD ? (await fetch(`${BASE}assets/music/${music.SPACEMOD}`)).arrayBuffer() : Promise.resolve(null),
    ])
    moduleBytes.game = g
    moduleBytes.space = s
    player = new ChiptuneJsPlayer({ context: ctx, repeatCount: -1 })
    player.gain.connect(ctx.destination)
    player.setVol(MUSIC_VOLUME / 255)
    player.onInitialized(() => {
      musicReady = true
      if (pending) { const p = pending; pending = null; playModule(p.which, p.order) }
    })
    player.onError((e) => console.warn('[audio] music error', e))
  } catch (e) { console.warn('[audio] music init failed', e) }

  setAudioBackend({
    playSample, stopSample, adjustSampleByPos, startMusic, stopMusic, pauseMusic, resumeMusic,
    startSpaceMusic, setMusicVolume,
  })
}

export function audioState(): Record<string, unknown> {
  return {
    hasCtx: !!ctx,
    ctxState: ctx?.state ?? null,
    sfxLoaded: sfxBuf.filter(Boolean).length,
    musicReady,
    currentModule,
    gameBytes: moduleBytes.game?.byteLength ?? 0,
    spaceBytes: moduleBytes.space?.byteLength ?? 0,
  }
}

if (import.meta.env.DEV) {
  ;(window as unknown as { __audio: unknown }).__audio = { initAudio, audioState, startMusic, stopMusic }
}

function playSample(id: number, vol: number, pan: number, freq: number, loop: number): void {
  const buf = sfxBuf[id]
  if (!buf || !ctx) return
  const src = ctx.createBufferSource()
  src.buffer = buf
  src.loop = !!loop
  src.playbackRate.value = freq / 1000
  const gain = ctx.createGain()
  gain.gain.value = clamp(vol / 255, 0, 1)
  const pn = ctx.createStereoPanner()
  pn.pan.value = clamp((pan - 128) / 128, -1, 1)
  src.connect(gain).connect(pn).connect(ctx.destination)
  src.start()
  if (loop) {
    looping.get(id)?.src.stop()
    looping.set(id, { src, gain, pan: pn })
  }
}

function stopSample(id: number): void {
  const L = looping.get(id)
  if (L) { try { L.src.stop() } catch { /* already stopped */ } looping.delete(id) }
}

function adjustSampleByPos(id: number, x: number): void {
  const L = looping.get(id)
  if (!L) return
  const px = game.player ? game.player.actor.x : 0
  const vol = Math.max(100 - Math.abs(px - x) / 2, 0)
  L.gain.gain.value = clamp((SAMPLE_VOLUME * vol) / 100 / 255, 0, 1)
  L.pan.pan.value = clamp((clamp(128 + x - px, 0, 255) - 128) / 128, -1, 1)
}

function playModule(which: 'game' | 'space', order: number): void {
  const bytes = moduleBytes[which]
  if (!player || !musicReady || !bytes) { pending = { which, order }; return }
  if (currentModule !== which) { player.play(bytes); currentModule = which }
  else player.unpause()
  player.setOrderRow(order, 0)
  player.setVol(MUSIC_VOLUME / 255)
}

function startMusic(order: number): void { playModule('game', order) }
function startSpaceMusic(order: number): void { playModule('space', order) }

function stopMusic(): void { if (player && currentModule) player.pause() }
function pauseMusic(): void { if (player && currentModule) player.pause() }
function resumeMusic(): void { if (player && currentModule) player.unpause() }
function setMusicVolume(v: number): void { if (player) player.setVol(clamp(v, 0, 1)) }
