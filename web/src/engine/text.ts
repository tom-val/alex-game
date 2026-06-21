// Bitmap-font text rendering (Allegro textout family). Fonts are the decoded
// mono fonts from the datafile (ASCII 32..127, ~7x8 glyphs).
import { BITMAP } from './bitmap'

export interface Glyph {
  w: number
  h: number
  // mono: row-major 0/1 mask of length w*h; color glyphs use `indices`.
  mono?: Uint8Array
  indices?: Uint8Array
}

export interface Font {
  height: number
  glyphs: Map<number, Glyph>
}

export function textHeight(f: Font): number {
  return f.height
}

export function textLength(f: Font, str: string): number {
  let len = 0
  for (let i = 0; i < str.length; i++) {
    const g = f.glyphs.get(str.charCodeAt(i))
    if (g) len += g.w
  }
  return len
}

// textout: draw left-aligned. For mono glyphs, set bits become `color`.
// color === -1 means use the glyph's own pixels (color fonts).
export function textout(b: BITMAP, f: Font, str: string, x: number, y: number, color: number): void {
  for (let i = 0; i < str.length; i++) {
    const g = f.glyphs.get(str.charCodeAt(i))
    if (!g) continue
    drawGlyph(b, g, x, y, color)
    x += g.w
  }
}

export function textoutCentre(b: BITMAP, f: Font, str: string, cx: number, y: number, color: number): void {
  textout(b, f, str, cx - (textLength(f, str) >> 1), y, color)
}

export function textoutRight(b: BITMAP, f: Font, str: string, rx: number, y: number, color: number): void {
  textout(b, f, str, rx - textLength(f, str), y, color)
}

// textprintf-style helpers (callers format the string themselves in TS).
export function textprintf(b: BITMAP, f: Font, x: number, y: number, color: number, str: string): void {
  textout(b, f, str, x, y, color)
}

export function textprintfRight(b: BITMAP, f: Font, x: number, y: number, color: number, str: string): void {
  textoutRight(b, f, str, x, y, color)
}

function drawGlyph(b: BITMAP, g: Glyph, x: number, y: number, color: number): void {
  const { w, h } = g
  let x0 = 0, y0 = 0, x1 = w, y1 = h
  if (x < b.cl) x0 = b.cl - x
  if (y < b.ct) y0 = b.ct - y
  if (x + w > b.cr) x1 = b.cr - x
  if (y + h > b.cb) y1 = b.cb - y
  if (g.mono) {
    for (let gy = y0; gy < y1; gy++) {
      const drow = b.line[y + gy]
      const off = gy * w
      for (let gx = x0; gx < x1; gx++) {
        if (g.mono[off + gx]) drow[x + gx] = color
      }
    }
  } else if (g.indices) {
    for (let gy = y0; gy < y1; gy++) {
      const drow = b.line[y + gy]
      const off = gy * w
      for (let gx = x0; gx < x1; gx++) {
        const px = g.indices[off + gx]
        if (px !== 0) drow[x + gx] = color === -1 ? px : color
      }
    }
  }
}
