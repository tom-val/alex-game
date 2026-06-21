// Visual sanity check: colorize a few extracted sprites with the palette and
// write PNGs to /tmp so we can eyeball that the decode is correct.
import fs from 'node:fs'
import zlib from 'node:zlib'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const A = path.resolve(__dirname, '..', 'public', 'assets')

const rawPal = JSON.parse(fs.readFileSync(path.join(A, 'palette.json')))
const frames = JSON.parse(fs.readFileSync(path.join(A, 'data.frames.json')))
const atlas = fs.readFileSync(path.join(A, 'data.atlas.bin'))

// Scale 6-bit (0..63) -> 8-bit and apply the game's runtime palette patches
// (main.c: index 0 -> black, 254 -> white, 255 -> black) for accurate display.
const s6 = (v) => Math.round((v * 255) / 63)
const palette = rawPal.map(([r, g, b]) => [s6(r), s6(g), s6(b)])
palette[0] = [0, 0, 0]
palette[254] = [255, 255, 255]
palette[255] = [0, 0, 0]

// minimal PNG encoder (RGBA, no filtering)
function crc32(buf) {
  let c = ~0
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function writePng(file, w, h, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8; ihdr[9] = 6 // 8-bit, RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0 // filter none
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
  }
  const idat = zlib.deflateSync(raw)
  fs.writeFileSync(file, Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]))
}

function spriteToRgba(name, scale = 4) {
  const fr = frames[name]
  if (!fr) throw new Error('no frame ' + name)
  const { offset, w, h } = fr
  const W = w * scale, H = h * scale
  const rgba = Buffer.alloc(W * H * 4)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const idx = atlas[offset + (y / scale | 0) * w + (x / scale | 0)]
    const [r, g, b] = palette[idx]
    const o = (y * W + x) * 4
    rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b
    rgba[o + 3] = idx === 0 ? 0 : 255 // index 0 transparent
  }
  return { rgba, W, H }
}

// Build one contact sheet of several sprites side by side on a magenta bg.
const picks = ['ALEX_LOGO', 'FLD_LOGO', 'HERO_NORM', 'HERO_JUMP', 'EGG', 'HEART', 'ENEMY1_01', 'CHERRY']
for (const name of picks) {
  const { rgba, W, H } = spriteToRgba(name, 4)
  // composite transparency over magenta so we can see shape + alpha
  for (let i = 0; i < W * H; i++) {
    if (rgba[i * 4 + 3] === 0) { rgba[i * 4] = 255; rgba[i * 4 + 1] = 0; rgba[i * 4 + 2] = 255; rgba[i * 4 + 3] = 255 }
  }
  const out = `/tmp/alex_${name}.png`
  writePng(out, W, H, rgba)
  console.log(`${name}: ${frames[name].w}x${frames[name].h} -> ${out}`)
}

// Also dump the palette as a 16x16 swatch grid.
{
  const cell = 12, W = 16 * cell, H = 16 * cell
  const rgba = Buffer.alloc(W * H * 4)
  for (let i = 0; i < 256; i++) {
    const cx = (i % 16) * cell, cy = (i / 16 | 0) * cell
    const [r, g, b] = palette[i]
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const o = ((cy + y) * W + (cx + x)) * 4
      rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255
    }
  }
  writePng('/tmp/alex_palette.png', W, H, rgba)
  console.log('palette -> /tmp/alex_palette.png')
}

// Full background tile, opaque (no transparency), to see a real scene color.
{
  const name = 'BG0'
  const { offset, w, h } = frames[name]
  const scale = 3, W = w * scale, H = h * scale
  const rgba = Buffer.alloc(W * H * 4)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const idx = atlas[offset + (y / scale | 0) * w + (x / scale | 0)]
    const [r, g, b] = palette[idx]
    const o = (y * W + x) * 4
    rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255
  }
  writePng(`/tmp/alex_${name}.png`, W, H, rgba)
  console.log(`${name}: ${w}x${h} -> /tmp/alex_${name}.png`)
}
