// Procedurally-generated explosion frames + the additive blend used to draw
// them (replaces Allegro's COLOR_MAP / DRAW_MODE_TRANS). shooter.c
// s_generate_explosions / s_blend_frame / the 5x5 s_blend_map.
import { BITMAP, createBitmap } from '../engine/bitmap'
import { circle, circlefill, getpixel, putpixel, clearBitmap } from '../engine/primitives'
import { rand } from '../engine/rand'

// s_blend_map.data[src][dst] (5x5 saturating-add ramp).
const BLEND: number[][] = [
  [0, 1, 2, 3, 4],
  [1, 1, 2, 3, 4],
  [2, 2, 3, 4, 4],
  [3, 3, 4, 4, 4],
  [4, 4, 4, 4, 4],
]

// 3x3 box blur, in place (later pixels read updated neighbors — matches C).
function blendFrame(f: BITMAP): void {
  for (let y = 1; y < f.h - 1; y++) {
    for (let x = 1; x < f.w - 1; x++) {
      let c = getpixel(f, x - 1, y - 1) + getpixel(f, x, y - 1) + getpixel(f, x + 1, y - 1)
      c += getpixel(f, x - 1, y) + getpixel(f, x, y) + getpixel(f, x + 1, y)
      c += getpixel(f, x - 1, y + 1) + getpixel(f, x, y + 1) + getpixel(f, x + 1, y + 1)
      putpixel(f, x, y, (c / 9) | 0)
    }
  }
}

export function generateExplosions(): BITMAP[] {
  const tmp = createBitmap(32, 32)
  clearBitmap(tmp)
  circlefill(tmp, 15, 15, 10, 31)
  const frames: BITMAP[] = []
  for (let i = 0; i < 32; i++) {
    const frame = createBitmap(32, 32)
    if (i < 10 && (i & 1)) {
      const x = 10 + (rand() % 12)
      const y = 10 + (rand() % 12)
      const c = (rand() % 7) + 3
      circlefill(tmp, x, y, c, 44)
      circle(tmp, x, y, c, 3)
    }
    blendFrame(tmp)
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const c = Math.min(getpixel(tmp, x, y) >> 3, 4)
        if (c > 1) putpixel(frame, x, y, c)
      }
    }
    frames[i] = frame
  }
  return frames
}

// draw_trans_sprite with the blend map: each frame pixel blends additively over
// the destination (clamping dst to the 0..4 ramp), index 0 transparent.
export function drawTransSpriteBlend(dst: BITMAP, frame: BITMAP, dx: number, dy: number): void {
  const w = frame.w, h = frame.h
  let x0 = 0, y0 = 0, x1 = w, y1 = h
  if (dx < dst.cl) x0 = dst.cl - dx
  if (dy < dst.ct) y0 = dst.ct - dy
  if (dx + w > dst.cr) x1 = dst.cr - dx
  if (dy + h > dst.cb) y1 = dst.cb - dy
  for (let y = y0; y < y1; y++) {
    const srow = frame.line[y]
    const drow = dst.line[dy + y]
    for (let x = x0; x < x1; x++) {
      const src = srow[x]
      if (src === 0) continue
      const d = drow[dx + x]
      drow[dx + x] = BLEND[src][d > 4 ? 4 : d]
    }
  }
}
