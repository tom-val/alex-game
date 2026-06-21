// Particle pool (particle.c). Pixel bursts and sprite particles (e.g. ALL100).
import { BITMAP } from '../engine/bitmap'
import { drawSprite } from '../engine/blit'
import { putpixel } from '../engine/primitives'
import { rand } from '../engine/rand'

export const MAX_PARTICLES = 256

export interface Tparticle {
  x: number; y: number; dx: number; dy: number
  color: number
  life: number
  count: number
  bmp: number // datafile object index, or -1 for a colored pixel
}

export function makeParticles(): Tparticle[] {
  return Array.from({ length: MAX_PARTICLES }, () => ({
    x: 0, y: 0, dx: 0, dy: 0, color: 0, life: 0, count: 0, bmp: -1,
  }))
}

export function resetParticles(p: Tparticle[]): void {
  for (const x of p) x.life = 0
}

export function getFreeParticle(p: Tparticle[]): Tparticle | null {
  for (const x of p) if (!x.life) return x
  return null
}

export function setParticle(p: Tparticle, x: number, y: number, dx: number, dy: number, color: number, life: number, bmp: number): void {
  p.x = x; p.y = y; p.dx = dx; p.dy = dy
  p.color = color; p.life = life; p.bmp = bmp; p.count = 0
}

export function updateParticle(p: Tparticle): void {
  p.x += p.dx
  p.y += p.dy
  if (p.bmp === -1) p.dy += 0.1
  p.life--
  p.count++
}

export function drawParticle(bmp: BITMAP, p: Tparticle, ox: number, oy: number, dataByIndex: (BITMAP | undefined)[]): void {
  const x = (p.x | 0) - ox
  const y = (p.y | 0) - oy
  if (x < -16 || x > bmp.w + 16 || y < -16 || y > bmp.h + 16) return
  if (p.bmp === -1) {
    putpixel(bmp, x, y, p.color)
  } else {
    const b = dataByIndex[p.bmp + (p.color === -1 ? p.count >> 1 : 0)]
    if (b) drawSprite(bmp, b, x - (b.w >> 1), y - (b.h >> 1))
  }
}

// create_burst: a little fireworks bang of colored pixels.
export function createBurst(ps: Tparticle[], x: number, y: number, spread: number, num: number, life: number, bmp: number): void {
  for (let i = 0; i < num; i++) {
    const p = getFreeParticle(ps)
    if (!p) continue
    setParticle(
      p,
      x + (rand() % spread) - (spread >> 1),
      y + (rand() % spread) - (spread >> 1),
      (rand() % 100) / 100 - 0.5,
      (rand() % 100) / 100 - 0.5,
      (rand() % 4) + 1,
      life ? life : 70 - (rand() % 50),
      bmp,
    )
  }
}
