// Allegro-style 8-bit paletted bitmap. Pixels are palette indices.
// `line[y]` is a row view into `data`, matching Allegro's bmp->line[y][x]
// (used by the shooter's pixel-perfect collision).
export class BITMAP {
  w: number
  h: number
  data: Uint8Array
  line: Uint8Array[]
  // clip rectangle: cl,ct inclusive; cr,cb exclusive
  cl = 0
  ct = 0
  cr: number
  cb: number

  constructor(w: number, h: number, data?: Uint8Array) {
    this.w = w
    this.h = h
    this.data = data ?? new Uint8Array(w * h)
    this.line = new Array(h)
    for (let y = 0; y < h; y++) this.line[y] = this.data.subarray(y * w, (y + 1) * w)
    this.cr = w
    this.cb = h
  }
}

export function createBitmap(w: number, h: number): BITMAP {
  return new BITMAP(w, h)
}

// Allegro set_clip_rect: x1,y1,x2,y2 are inclusive. Clamped to the bitmap.
export function setClip(b: BITMAP, x1: number, y1: number, x2: number, y2: number): void {
  if (x1 > x2) [x1, x2] = [x2, x1]
  if (y1 > y2) [y1, y2] = [y2, y1]
  b.cl = Math.max(0, x1)
  b.ct = Math.max(0, y1)
  b.cr = Math.min(b.w, x2 + 1)
  b.cb = Math.min(b.h, y2 + 1)
}

export function setClipFull(b: BITMAP): void {
  b.cl = 0
  b.ct = 0
  b.cr = b.w
  b.cb = b.h
}
