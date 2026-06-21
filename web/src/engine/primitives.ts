// Allegro-style drawing primitives operating on 8-bit BITMAPs (palette indices).
import { BITMAP } from './bitmap'

export function putpixel(b: BITMAP, x: number, y: number, c: number): void {
  if (x >= b.cl && x < b.cr && y >= b.ct && y < b.cb) b.line[y][x] = c
}

export function getpixel(b: BITMAP, x: number, y: number): number {
  if (x < 0 || x >= b.w || y < 0 || y >= b.h) return -1
  return b.line[y][x]
}

// clear_to_color fills the whole bitmap, ignoring the clip rectangle.
export function clearToColor(b: BITMAP, c: number): void {
  b.data.fill(c)
}

export function clearBitmap(b: BITMAP): void {
  b.data.fill(0)
}

// rectfill: inclusive of x2,y2 (Allegro semantics), clipped.
export function rectfill(b: BITMAP, x1: number, y1: number, x2: number, y2: number, c: number): void {
  if (x1 > x2) [x1, x2] = [x2, x1]
  if (y1 > y2) [y1, y2] = [y2, y1]
  const left = Math.max(x1, b.cl)
  const right = Math.min(x2 + 1, b.cr)
  const top = Math.max(y1, b.ct)
  const bottom = Math.min(y2 + 1, b.cb)
  for (let y = top; y < bottom; y++) b.line[y].fill(c, left, right)
}

export function rect(b: BITMAP, x1: number, y1: number, x2: number, y2: number, c: number): void {
  hline(b, x1, y1, x2, c)
  hline(b, x1, y2, x2, c)
  vline(b, x1, y1, y2, c)
  vline(b, x2, y1, y2, c)
}

export function hline(b: BITMAP, x1: number, y: number, x2: number, c: number): void {
  if (x1 > x2) [x1, x2] = [x2, x1]
  if (y < b.ct || y >= b.cb) return
  const left = Math.max(x1, b.cl)
  const right = Math.min(x2 + 1, b.cr)
  if (left < right) b.line[y].fill(c, left, right)
}

export function vline(b: BITMAP, x: number, y1: number, y2: number, c: number): void {
  if (y1 > y2) [y1, y2] = [y2, y1]
  if (x < b.cl || x >= b.cr) return
  const top = Math.max(y1, b.ct)
  const bottom = Math.min(y2 + 1, b.cb)
  for (let y = top; y < bottom; y++) b.line[y][x] = c
}

// Bresenham line.
export function line(b: BITMAP, x1: number, y1: number, x2: number, y2: number, c: number): void {
  let dx = Math.abs(x2 - x1)
  let dy = Math.abs(y2 - y1)
  const sx = x1 < x2 ? 1 : -1
  const sy = y1 < y2 ? 1 : -1
  let err = dx - dy
  for (;;) {
    putpixel(b, x1, y1, c)
    if (x1 === x2 && y1 === y2) break
    const e2 = 2 * err
    if (e2 > -dy) { err -= dy; x1 += sx }
    if (e2 < dx) { err += dx; y1 += sy }
  }
}

export function circlefill(b: BITMAP, cx: number, cy: number, r: number, c: number): void {
  let x = 0
  let y = r
  let d = 1 - r
  while (x <= y) {
    hline(b, cx - x, cy + y, cx + x, c)
    hline(b, cx - x, cy - y, cx + x, c)
    hline(b, cx - y, cy + x, cx + y, c)
    hline(b, cx - y, cy - x, cx + y, c)
    if (d < 0) d += 2 * x + 3
    else { d += 2 * (x - y) + 5; y-- }
    x++
  }
}

// transform_bitmap: lighten/darken a 4-color bitmap, clamping each pixel to 1..4
// (used for the darkened pause/cutscene backdrops).
export function transformBitmap(b: BITMAP, steps: number): void {
  const d = b.data
  for (let i = 0; i < d.length; i++) {
    const c = d[i] + steps
    d[i] = c < 1 ? 1 : c > 4 ? 4 : c
  }
}

export function circle(b: BITMAP, cx: number, cy: number, r: number, c: number): void {
  let x = 0
  let y = r
  let d = 1 - r
  while (x <= y) {
    putpixel(b, cx + x, cy + y, c); putpixel(b, cx - x, cy + y, c)
    putpixel(b, cx + x, cy - y, c); putpixel(b, cx - x, cy - y, c)
    putpixel(b, cx + y, cy + x, c); putpixel(b, cx - y, cy + x, c)
    putpixel(b, cx + y, cy - x, c); putpixel(b, cx - y, cy - x, c)
    if (d < 0) d += 2 * x + 3
    else { d += 2 * (x - y) + 5; y-- }
    x++
  }
}
