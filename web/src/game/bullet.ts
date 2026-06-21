// Bullet pool (bullet.c). Player eggs and enemy projectiles.
import { BITMAP } from '../engine/bitmap'
import { drawSprite, drawSpriteHFlip } from '../engine/blit'
import { isGround, type Tmap } from './map'
import { createBurst, type Tparticle } from './particle'
import { timer } from '../engine/timer'

export const MAX_BULLETS = 64

export interface Tbullet {
  x: number; y: number; dx: number; dy: number
  exist: number
  bmp: BITMAP | null
  bmp2: BITMAP | null
  w: number; h: number
  bad: number
  animate: number
  gravity: number
}

export function makeBullets(): Tbullet[] {
  return Array.from({ length: MAX_BULLETS }, () => ({
    x: 0, y: 0, dx: 0, dy: 0, exist: 0, bmp: null, bmp2: null, w: 0, h: 0,
    bad: 0, animate: 0, gravity: 0,
  }))
}

export function resetBullets(b: Tbullet[]): void {
  for (const x of b) x.exist = 0
}

export function getFreeBullet(b: Tbullet[]): Tbullet | null {
  for (const x of b) if (!x.exist) return x
  return null
}

export function setBullet(b: Tbullet, x: number, y: number, dx: number, dy: number, bmp: BITMAP, bad: number): void {
  b.x = x; b.y = y; b.dx = dx; b.dy = dy
  b.exist = 160
  b.bmp = bmp
  b.bad = bad
  b.animate = 0
  b.bmp2 = null
  b.gravity = 0
}

export function updateBullet(b: Tbullet): void {
  b.x += b.dx
  b.y += b.dy
  if (b.gravity) b.dy += 0.1
  if (b.exist > 0) b.exist--
}

export function updateBulletWithMap(b: Tbullet, m: Tmap, particles: Tparticle[]): void {
  updateBullet(b)
  const bw = b.bmp ? b.bmp.w : 0
  const bh = b.bmp ? b.bmp.h : 0
  if (isGround(m, (b.x | 0) + (bw >> 1), (b.y | 0) + (bh >> 1))) {
    createBurst(particles, (b.x | 0) + (bw >> 1), (b.y | 0) + (bh >> 1), 4, 16, 0, -1)
    b.exist = 0
  }
}

export function drawBullet(bmp: BITMAP, b: Tbullet, ox: number, oy: number): void {
  if (!b.bmp) return
  const x = (b.x | 0) - ox
  const y = (b.y | 0) - oy
  if (x < -b.bmp.w || x > bmp.w + b.bmp.w || y < -b.bmp.h || y > bmp.h + b.bmp.h) return
  if (!b.animate) {
    if (b.dx < 0) drawSprite(bmp, b.bmp, x, y)
    else drawSpriteHFlip(bmp, b.bmp, x, y)
  } else {
    drawSprite(bmp, (timer.logic_count & 4) ? b.bmp : (b.bmp2 ?? b.bmp), x, y)
  }
}
