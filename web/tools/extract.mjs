#!/usr/bin/env node
// Offline asset extractor for "Alex the Allegator 4" Allegro 4 datafiles.
//
// Decodes the original password-encrypted, LZSS-compressed Allegro datafiles
// (data.dat, a45.dat, maps.dat, sfx_22.dat) into web-friendly assets:
//   - palette.json         256 RGB entries (0..255)
//   - <name>.atlas.bin      concatenated 8-bit palette-index pixel data
//   - <name>.frames.json    { objectName: {offset,w,h} } into the atlas
//   - fonts.json            decoded bitmap-font glyphs (8-bit indices)
//   - sfx/*.wav             sound samples
//   - music/*.mod           raw module files
//   - maps.raw.json         raw map object payloads (parsed later)
//
// The decode algorithm follows the verified Allegro 4 format spec in
// docs/REVERSE_ENGINEERING.md (survey:asset-format). Run: `npm run extract`.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')              // web/
const DATA_DIR = path.resolve(ROOT, '..', 'alex4src', 'data')
const OUT = path.resolve(ROOT, 'public', 'assets')

// ---------------------------------------------------------------------------
// The datafile password: garble_string("[YhJPJKUSY`0-'\"7 ", 53) => bytes ^= 53+i
const PASSWORD = Buffer.from('no_ripping_please', 'latin1') // 17 bytes, verified

// ---------------------------------------------------------------------------
// Big-endian readers
const u32 = (b, o) => b.readUInt32BE(o)
const i32 = (b, o) => b.readInt32BE(o)
const u16 = (b, o) => b.readUInt16BE(o)
const i16 = (b, o) => b.readInt16BE(o)
const fourcc = (n) =>
  String.fromCharCode((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff)

// Allegro encrypt_id: obfuscates magic numbers using the password.
function encryptId(x, pw, newFormat) {
  let mask = 0
  for (let i = 0; i < pw.length; i++) mask ^= pw[i] << ((i & 3) * 8)
  let pos = 0
  for (let i = 0; i < 4; i++) {
    mask ^= pw[pos] << (24 - i * 8)
    pos++
    if (pos >= pw.length || pw[pos] === 0) pos = 0
  }
  if (newFormat) mask ^= 42
  return ((x ^ mask) >>> 0)
}

const F_PACK_MAGIC = 0x736c6821   // "slh!"
const F_NOPACK_MAGIC = 0x736c682e // "slh."
const DAT_MAGIC = 0x414c4c2e      // "ALL."

// Cycling-XOR decrypt of the whole raw file stream.
function xorDecrypt(raw, pw) {
  const out = Buffer.allocUnsafe(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw[i] ^ pw[i % pw.length]
  return out
}

// LZSS decompression (Allegro src/lzss.c): N=4096, F=18, THRESHOLD=2.
function lzssDecompress(src) {
  const N = 4096, F = 18, THRESHOLD = 2
  const text = new Uint8Array(N + F - 1) // zero-filled ring buffer
  const out = []
  let r = N - F
  let flags = 0
  let sp = 0
  const next = () => (sp < src.length ? src[sp++] : -1)
  for (;;) {
    flags >>= 1
    if ((flags & 0x100) === 0) {
      const c = next()
      if (c < 0) break
      flags = c | 0xff00
    }
    if (flags & 1) {
      const c = next()
      if (c < 0) break
      text[r] = c
      r = (r + 1) & (N - 1)
      out.push(c)
    } else {
      let i = next()
      let j = next()
      if (i < 0 || j < 0) break
      i |= (j & 0xf0) << 4
      const len = (j & 0x0f) + THRESHOLD
      for (let k = 0; k <= len; k++) {
        const c = text[(i + k) & (N - 1)]
        text[r] = c
        r = (r + 1) & (N - 1)
        out.push(c)
      }
    }
  }
  return Buffer.from(out)
}

// Decrypt + (optionally) decompress a .dat into the raw datafile container image.
function loadContainer(file) {
  const raw = fs.readFileSync(file)
  const plain = xorDecrypt(raw, PASSWORD)
  const PACK = encryptId(F_PACK_MAGIC, PASSWORD, true)
  const NOPACK = encryptId(F_NOPACK_MAGIC, PASSWORD, true)
  const header = u32(plain, 0)
  let body
  if (header === PACK) body = lzssDecompress(plain.subarray(4))
  else if (header === NOPACK) body = plain.subarray(4)
  else throw new Error(`${path.basename(file)}: bad magic 0x${header.toString(16)} (expected PACK 0x${PACK.toString(16)} / NOPACK 0x${NOPACK.toString(16)})`)
  if (u32(body, 0) !== DAT_MAGIC)
    throw new Error(`${path.basename(file)}: not a datafile (magic 0x${u32(body, 0).toString(16)})`)
  return body
}

// Walk the ALL. datafile container into a flat list of objects.
function walkDatafile(body) {
  const count = i32(body, 4)
  const objects = []
  let off = 8
  let props = []
  while (objects.length < count && off < body.length) {
    const type = u32(body, off); off += 4
    if (type === 0x70726f70) { // 'prop'
      const ptype = u32(body, off)
      const psize = i32(body, off + 4)
      const pdata = body.subarray(off + 8, off + 8 + psize)
      off += 8 + psize
      props.push({ ptype, key: fourcc(ptype), data: pdata })
      continue
    }
    const origSize = i32(body, off)
    const dataSize = i32(body, off + 4)
    off += 8
    let payload
    if (dataSize < 0) {
      const comp = body.subarray(off, off + -dataSize)
      off += -dataSize
      payload = lzssDecompress(comp.subarray(4)) // skip 4-byte sub-magic
    } else {
      payload = body.subarray(off, off + dataSize)
      off += dataSize
    }
    const nameProp = props.find((p) => p.key === 'NAME')
    const name = nameProp ? nameProp.data.toString('latin1').replace(/\0+$/, '') : null
    objects.push({ index: objects.length, type, typeStr: fourcc(type), name, origSize, payload })
    props = []
  }
  return objects
}

// ---------------------------------------------------------------------------
// Per-type decoders
function decodePalette(payload) {
  // 256 entries x 4 bytes (R,G,B,pad), components 0..255 as written by grabber.
  const pal = []
  for (let i = 0; i < 256; i++) {
    const o = i * 4
    pal.push([payload[o], payload[o + 1], payload[o + 2]])
  }
  return pal
}

function decodeBitmap(payload) {
  const bits = i16(payload, 0)
  const w = u16(payload, 2)
  const h = u16(payload, 4)
  if (bits !== 8) throw new Error(`unsupported bitmap depth ${bits}`)
  const indices = payload.subarray(6, 6 + w * h)
  return { w, h, indices: Buffer.from(indices) }
}

function decodeSample(payload) {
  let bits = i16(payload, 0)
  const stereo = bits < 0
  if (stereo) bits = -bits
  const freq = u16(payload, 2)
  const len = i32(payload, 4) // frames
  const chans = stereo ? 2 : 1
  let off = 8
  let pcm // Int16Array of signed samples (interleaved)
  if (bits === 8) {
    pcm = new Int16Array(len * chans)
    for (let i = 0; i < len * chans; i++) pcm[i] = (payload[off + i] - 128) << 8 // u8 -> s16
  } else {
    pcm = new Int16Array(len * chans)
    for (let i = 0; i < len * chans; i++) pcm[i] = u16(payload, off + i * 2) - 0x8000 // LE offset-binary -> signed
  }
  return { bits, stereo, freq, len, chans, pcm }
}

// Write a 16-bit PCM WAV from interleaved Int16Array samples.
function writeWav(file, pcm, freq, chans) {
  const dataBytes = pcm.length * 2
  const buf = Buffer.alloc(44 + dataBytes)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataBytes, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)          // PCM
  buf.writeUInt16LE(chans, 22)
  buf.writeUInt32LE(freq, 24)
  buf.writeUInt32LE(freq * chans * 2, 28)
  buf.writeUInt16LE(chans * 2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataBytes, 40)
  for (let i = 0; i < pcm.length; i++) buf.writeInt16LE(pcm[i], 44 + i * 2)
  fs.writeFileSync(file, buf)
}

// Decode an Allegro modern bitmap-font object (load_font_object -> read_font).
// Payload: short height(BE). height>0 fixed / <0 proportional (legacy, unused);
// height==0 => modern: u16 num_ranges, then per range:
//   getc depth; depth==1|255 => mono else color (depth 0 means 8);
//   i32 begin, i32 end(stored end-1); max=end+1-begin glyphs.
//   mono glyph: u16 w, u16 h, ((w+7)/8)*h bytes 1bpp.
//   color glyph: read_bitmap(depth) = u16 w, u16 h, w*h index bytes (8-bit).
function decodeFont(payload) {
  let off = 0
  const height = i16(payload, off); off += 2
  if (height !== 0) {
    return { kind: 'legacy', height, glyphs: [] } // not used by this game
  }
  const numRanges = u16(payload, off); off += 2
  const ranges = []
  for (let r = 0; r < numRanges; r++) {
    const depth = payload[off]; off += 1
    const mono = depth === 1 || depth === 255
    const begin = i32(payload, off); off += 4
    const endStored = i32(payload, off); off += 4
    const end = endStored + 1 // exclusive
    const count = end - begin
    const glyphs = []
    for (let k = 0; k < count; k++) {
      const code = begin + k
      const w = u16(payload, off); off += 2
      const h = u16(payload, off); off += 2
      if (mono) {
        const rowBytes = (w + 7) >> 3
        const bitmap = []
        for (let y = 0; y < h; y++) {
          const row = []
          for (let x = 0; x < w; x++) {
            const byte = payload[off + y * rowBytes + (x >> 3)]
            row.push((byte >> (7 - (x & 7))) & 1)
          }
          bitmap.push(row)
        }
        off += h * rowBytes
        glyphs.push({ code, w, h, mono: 1, bitmap })
      } else {
        const indices = Buffer.from(payload.subarray(off, off + w * h))
        off += w * h
        glyphs.push({ code, w, h, mono: 0, indices: indices.toString('base64') })
      }
    }
    ranges.push({ depth, mono: mono ? 1 : 0, begin, end, glyphs })
  }
  return { kind: 'modern', ranges }
}

// ---------------------------------------------------------------------------
// Atlas builder: concatenate all bitmap index data into one .bin + frames map.
function buildAtlas(objects) {
  const chunks = []
  const frames = {}
  let offset = 0
  for (const o of objects) {
    if (o.typeStr !== 'BMP ') continue
    const { w, h, indices } = decodeBitmap(o.payload)
    frames[o.name] = { offset, w, h, index: o.index }
    chunks.push(indices)
    offset += indices.length
  }
  return { bin: Buffer.concat(chunks), frames }
}

// ---------------------------------------------------------------------------
function ensureDir(d) { fs.mkdirSync(d, { recursive: true }) }

function summarize(label, objects) {
  const hist = {}
  for (const o of objects) hist[o.typeStr] = (hist[o.typeStr] || 0) + 1
  console.log(`  ${label}: ${objects.length} objects`, hist)
}

function main() {
  ensureDir(OUT)
  ensureDir(path.join(OUT, 'sfx'))
  ensureDir(path.join(OUT, 'music'))

  // Pick the sfx datafile (game prefers sfx_44, falls back to sfx_22).
  const sfxFile = ['sfx_44.dat', 'sfx_22.dat']
    .map((f) => path.join(DATA_DIR, f)).find((f) => fs.existsSync(f))

  const files = {
    data: path.join(DATA_DIR, 'data.dat'),
    a45: path.join(DATA_DIR, 'a45.dat'),
    maps: path.join(DATA_DIR, 'maps.dat'),
    sfx: sfxFile,
  }

  console.log('Extracting Alex 4 datafiles...')
  const decoded = {}
  for (const [key, file] of Object.entries(files)) {
    if (!file) continue
    const objects = walkDatafile(loadContainer(file))
    decoded[key] = objects
    summarize(key, objects)
  }

  // --- palette (from data.dat object 0) ---
  const palObj = decoded.data.find((o) => o.typeStr === 'PAL ')
  const palette = decodePalette(palObj.payload)
  fs.writeFileSync(path.join(OUT, 'palette.json'), JSON.stringify(palette))

  // --- atlases (data.dat + a45.dat bitmaps) ---
  for (const key of ['data', 'a45']) {
    if (!decoded[key]) continue
    const { bin, frames } = buildAtlas(decoded[key])
    fs.writeFileSync(path.join(OUT, `${key}.atlas.bin`), bin)
    fs.writeFileSync(path.join(OUT, `${key}.frames.json`), JSON.stringify(frames))
    console.log(`  ${key}: atlas ${bin.length} bytes, ${Object.keys(frames).length} sprites`)
  }

  // --- fonts (from data.dat + a45.dat) ---
  const fonts = {}
  for (const key of ['data', 'a45']) {
    if (!decoded[key]) continue
    for (const o of decoded[key].filter((x) => x.typeStr === 'FONT')) {
      fonts[`${key}:${o.name}`] = decodeFont(o.payload)
    }
  }
  fs.writeFileSync(path.join(OUT, 'fonts.json'), JSON.stringify(fonts))
  console.log(`  fonts: ${Object.keys(fonts).join(', ')}`)

  // --- music modules (MOD objects across data + a45) ---
  const music = {}
  for (const key of ['data', 'a45']) {
    if (!decoded[key]) continue
    for (const o of decoded[key].filter((x) => x.typeStr === 'MOD ')) {
      const fn = `${o.name}.mod`
      fs.writeFileSync(path.join(OUT, 'music', fn), o.payload)
      music[o.name] = fn
      console.log(`  music: ${o.name} (${o.payload.length} bytes) -> music/${fn}`)
    }
  }
  fs.writeFileSync(path.join(OUT, 'music.json'), JSON.stringify(music))

  // --- samples (from sfx datafile) ---
  const sfxMeta = {}
  if (decoded.sfx) {
    for (const o of decoded.sfx.filter((x) => x.typeStr === 'SAMP')) {
      const s = decodeSample(o.payload)
      const fn = `${o.name}.wav`
      writeWav(path.join(OUT, 'sfx', fn), s.pcm, s.freq, s.chans)
      sfxMeta[o.name] = { file: `sfx/${fn}`, freq: s.freq, bits: s.bits, stereo: s.stereo, len: s.len, index: o.index }
    }
    fs.writeFileSync(path.join(OUT, 'sfx.json'), JSON.stringify(sfxMeta))
    console.log(`  sfx: ${Object.keys(sfxMeta).length} samples`)
  }

  // --- maps (raw payloads, parsed by the runtime/map module) ---
  if (decoded.maps) {
    const mapsRaw = decoded.maps.map((o) => ({
      index: o.index, name: o.name, type: o.typeStr, size: o.payload.length,
      data: o.payload.toString('base64'),
    }))
    fs.writeFileSync(path.join(OUT, 'maps.raw.json'), JSON.stringify(mapsRaw))
    console.log(`  maps: ${mapsRaw.length} objects (raw)`)
  }
  // Also dump data.dat SCR / DATA objects (scripts, scriptmaps) raw.
  const misc = decoded.data
    .filter((o) => ['SCR ', 'DATA', 'info'].includes(o.typeStr))
    .map((o) => ({ index: o.index, name: o.name, type: o.typeStr, size: o.payload.length, data: o.payload.toString('base64') }))
  fs.writeFileSync(path.join(OUT, 'misc.raw.json'), JSON.stringify(misc))
  console.log(`  misc: ${misc.length} SCR/DATA/info objects (raw)`)

  console.log('Done. Assets in', path.relative(ROOT, OUT))
}

main()
