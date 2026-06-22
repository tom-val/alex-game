// In-game frame composition (main.c::draw_frame + draw_status_bar):
// parallax backgrounds -> map -> actors -> particles -> player -> bullets -> HUD.
import { BITMAP } from '../engine/bitmap'
import { blit, drawSprite, drawSpriteHFlip } from '../engine/blit'
import { rectfill } from '../engine/primitives'
import { textprintf, textprintfRight, type Font } from '../engine/text'
import { timer } from '../engine/timer'
import { drawMap } from './map'
import { drawPlayer } from './player'
import { drawActor } from './actor'
import { drawBullet } from './bullet'
import { drawParticle } from './particle'
import { game } from './state'

export function drawStatusBar(bmp: BITMAP, y: number, font: Font): void {
  const data = game.data
  const p = game.player
  rectfill(bmp, 0, y, 159, y + 9, 1)
  drawSpriteHFlip(bmp, data.get('HERO_NORM')!, 0, y + 1)
  textprintf(bmp, font, 9, y + 1, 4, ` :${p.lives}`)
  for (let i = 0; i < p.health; i++) drawSprite(bmp, data.get('HEART2')!, 40 + 10 * i, y - 3)
  drawSprite(bmp, data.get('EGG')!, 80, y - 5)
  textprintf(bmp, font, 85, y + 1, 4, ` :${p.ammo}`)
  textprintfRight(bmp, font, 158, y + 1, 4, `${p.score}`)
}

// Parallax backgrounds + tile map only (no actors/player/HUD) — used as the
// cutscene backdrop (script.c draw_map over an actor-less map).
export function drawBackdrop(bmp: BITMAP): void {
  const data = game.data
  const m = game.map!
  const ox = m.offset_x
  const gc = timer.game_count
  const x0 = (-ox % 1280) >> 3
  const x1 = (-ox % 640) >> 2
  const x2 = (-ox % 320) >> 1
  const bg0 = data.get('BG0')!, bg1 = data.get('BG1')!, bg2 = data.get('BG2')!
  blit(bg0, bmp, 0, 0, x0, 0, 160, 120)
  blit(bg0, bmp, 0, 0, x0 + 160, 0, 160, 120)
  drawSprite(bmp, bg1, x1, 120 - bg1.h)
  drawSprite(bmp, bg1, x1 + 160, 120 - bg1.h)
  drawSprite(bmp, bg2, x2, 120 - bg2.h)
  drawSprite(bmp, bg2, x2 + 160, 120 - bg2.h)
  drawMap(bmp, m, 0, 0, 160, 120, data, gc)
}

export function drawFrame(bmp: BITMAP, statusBar: boolean, font: Font): void {
  const data = game.data
  const m = game.map!
  const ox = m.offset_x
  const gc = timer.game_count

  // parallax backgrounds
  const x0 = (-ox % 1280) >> 3
  const x1 = (-ox % 640) >> 2
  const x2 = (-ox % 320) >> 1
  const bg0 = data.get('BG0')!, bg1 = data.get('BG1')!, bg2 = data.get('BG2')!
  blit(bg0, bmp, 0, 0, x0, 0, 160, 120)
  blit(bg0, bmp, 0, 0, x0 + 160, 0, 160, 120)
  drawSprite(bmp, bg1, x1, 120 - bg1.h)
  drawSprite(bmp, bg1, x1 + 160, 120 - bg1.h)
  drawSprite(bmp, bg2, x2, 120 - bg2.h)
  drawSprite(bmp, bg2, x2 + 160, 120 - bg2.h)

  // map
  drawMap(bmp, m, 0, 0, 160, 120, data, gc)

  // actors (enemies; actor[0] is the player, drawn separately below)
  for (let i = 1; i < game.actors.length; i++) {
    const a = game.actors[i]
    if (a.active) drawActor(bmp, a, a.x - ox, a.y)
  }
  // particles
  for (const pt of game.particles) if (pt.life) drawParticle(bmp, pt, ox, 0, game.dataByIndex)

  // player
  drawPlayer(bmp, game.player, game.player.actor.x - ox, game.player.actor.y)

  // bullets
  for (const b of game.bullets) if (b.exist) drawBullet(bmp, b, ox, 0)

  // status bar
  if (statusBar) drawStatusBar(bmp, 110, font)
  else rectfill(bmp, 0, 110, 159, 119, 1)
}
