// Allegro-style blitting between 8-bit BITMAPs (palette indices).
import { BITMAP } from './bitmap'

// blit: opaque copy of a src rectangle to dst (all indices, including 0).
export function blit(
  src: BITMAP, dst: BITMAP,
  sx: number, sy: number, dx: number, dy: number, w: number, h: number,
): void {
  // clip against src bounds
  if (sx < 0) { w += sx; dx -= sx; sx = 0 }
  if (sy < 0) { h += sy; dy -= sy; sy = 0 }
  if (sx + w > src.w) w = src.w - sx
  if (sy + h > src.h) h = src.h - sy
  // clip against dst clip rect
  if (dx < dst.cl) { const d = dst.cl - dx; w -= d; sx += d; dx = dst.cl }
  if (dy < dst.ct) { const d = dst.ct - dy; h -= d; sy += d; dy = dst.ct }
  if (dx + w > dst.cr) w = dst.cr - dx
  if (dy + h > dst.cb) h = dst.cb - dy
  if (w <= 0 || h <= 0) return
  for (let y = 0; y < h; y++) {
    const srow = src.line[sy + y]
    const drow = dst.line[dy + y]
    drow.set(srow.subarray(sx, sx + w), dx)
  }
}

// draw_sprite: masked copy of a whole sprite; palette index 0 is transparent.
export function drawSprite(dst: BITMAP, spr: BITMAP, dx: number, dy: number): void {
  drawSpriteFlip(dst, spr, dx, dy, false, false)
}

export function drawSpriteHFlip(dst: BITMAP, spr: BITMAP, dx: number, dy: number): void {
  drawSpriteFlip(dst, spr, dx, dy, true, false)
}

export function drawSpriteVFlip(dst: BITMAP, spr: BITMAP, dx: number, dy: number): void {
  drawSpriteFlip(dst, spr, dx, dy, false, true)
}

export function drawSpriteVHFlip(dst: BITMAP, spr: BITMAP, dx: number, dy: number): void {
  drawSpriteFlip(dst, spr, dx, dy, true, true)
}

function drawSpriteFlip(
  dst: BITMAP, spr: BITMAP, dx: number, dy: number, hflip: boolean, vflip: boolean,
): void {
  const w = spr.w, h = spr.h
  let x0 = 0, y0 = 0, x1 = w, y1 = h
  // clip in sprite space against dst clip rect
  if (dx < dst.cl) x0 = dst.cl - dx
  if (dy < dst.ct) y0 = dst.ct - dy
  if (dx + w > dst.cr) x1 = dst.cr - dx
  if (dy + h > dst.cb) y1 = dst.cb - dy
  for (let y = y0; y < y1; y++) {
    const srow = spr.line[vflip ? h - 1 - y : y]
    const drow = dst.line[dy + y]
    for (let x = x0; x < x1; x++) {
      const px = srow[hflip ? w - 1 - x : x]
      if (px !== 0) drow[dx + x] = px
    }
  }
}

// Draw a sprite's silhouette in a single color (Allegro draw_character style /
// used for shadows): any non-transparent pixel becomes `color`.
export function drawSpriteTinted(
  dst: BITMAP, spr: BITMAP, dx: number, dy: number, color: number, hflip = false,
): void {
  const w = spr.w, h = spr.h
  let x0 = 0, y0 = 0, x1 = w, y1 = h
  if (dx < dst.cl) x0 = dst.cl - dx
  if (dy < dst.ct) y0 = dst.ct - dy
  if (dx + w > dst.cr) x1 = dst.cr - dx
  if (dy + h > dst.cb) y1 = dst.cb - dy
  for (let y = y0; y < y1; y++) {
    const srow = spr.line[y]
    const drow = dst.line[dy + y]
    for (let x = x0; x < x1; x++) {
      const px = srow[hflip ? w - 1 - x : x]
      if (px !== 0) drow[dx + x] = color
    }
  }
}

// masked_blit: like blit but palette index 0 is transparent (used for water surface).
export function maskedBlit(
  src: BITMAP, dst: BITMAP,
  sx: number, sy: number, dx: number, dy: number, w: number, h: number,
): void {
  if (sx < 0) { w += sx; dx -= sx; sx = 0 }
  if (sy < 0) { h += sy; dy -= sy; sy = 0 }
  if (sx + w > src.w) w = src.w - sx
  if (sy + h > src.h) h = src.h - sy
  if (dx < dst.cl) { const d = dst.cl - dx; w -= d; sx += d; dx = dst.cl }
  if (dy < dst.ct) { const d = dst.ct - dy; h -= d; sy += d; dy = dst.ct }
  if (dx + w > dst.cr) w = dst.cr - dx
  if (dy + h > dst.cb) h = dst.cb - dy
  if (w <= 0 || h <= 0) return
  for (let y = 0; y < h; y++) {
    const srow = src.line[sy + y]
    const drow = dst.line[dy + y]
    for (let x = 0; x < w; x++) {
      const px = srow[sx + x]
      if (px !== 0) drow[dx + x] = px
    }
  }
}

// rotate_sprite: draw `spr` rotated by `angleFixed` (Allegro binary angle, 16.16
// fixed, 256<<16 = full turn) about its center, top-left nominally at (x,y).
// Index 0 transparent. `vflip` mirrors the source vertically first.
export function rotateSprite(
  dst: BITMAP, spr: BITMAP, x: number, y: number, angleFixed: number, vflip = false,
): void {
  const w = spr.w, h = spr.h
  const ang = (angleFixed / 65536) * (Math.PI / 128) // 256 units = 2*PI
  const cos = Math.cos(ang), sin = Math.sin(ang)
  const cx = x + w / 2, cy = y + h / 2
  const R = Math.ceil(Math.hypot(w, h) / 2) + 1
  for (let oy = -R; oy <= R; oy++) {
    for (let ox = -R; ox <= R; ox++) {
      const dxp = (cx + ox) | 0
      const dyp = (cy + oy) | 0
      if (dxp < dst.cl || dxp >= dst.cr || dyp < dst.ct || dyp >= dst.cb) continue
      const sxf = ox * cos + oy * sin + w / 2
      const syf = -ox * sin + oy * cos + h / 2
      const sx = Math.floor(sxf)
      let sy = Math.floor(syf)
      if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue
      if (vflip) sy = h - 1 - sy
      const px = spr.line[sy][sx]
      if (px !== 0) dst.line[dyp][dxp] = px
    }
  }
}

// stretch_sprite: masked scaled copy (index 0 transparent), used by the
// level-select big number.
export function stretchSprite(
  dst: BITMAP, src: BITMAP, dxp: number, dyp: number, dw: number, dh: number,
): void {
  for (let y = 0; y < dh; y++) {
    const yy = dyp + y
    if (yy < dst.ct || yy >= dst.cb) continue
    const srow = src.line[(y * src.h / dh) | 0]
    const drow = dst.line[yy]
    for (let x = 0; x < dw; x++) {
      const xx = dxp + x
      if (xx < dst.cl || xx >= dst.cr) continue
      const px = srow[(x * src.w / dw) | 0]
      if (px !== 0) drow[xx] = px
    }
  }
}

// stretch_blit: opaque scaled copy (used to present, but we present via canvas;
// kept for in-game scaled draws like the shooter intro).
export function stretchBlit(
  src: BITMAP, dst: BITMAP,
  sx: number, sy: number, sw: number, sh: number,
  dxp: number, dyp: number, dw: number, dh: number,
): void {
  for (let y = 0; y < dh; y++) {
    const syy = sy + ((y * sh / dh) | 0)
    if (dyp + y < dst.ct || dyp + y >= dst.cb) continue
    const srow = src.line[syy]
    const drow = dst.line[dyp + y]
    for (let x = 0; x < dw; x++) {
      const dxx = dxp + x
      if (dxx < dst.cl || dxx >= dst.cr) continue
      drow[dxx] = srow[sx + ((x * sw / dw) | 0)]
    }
  }
}
