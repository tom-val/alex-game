// Async loader for the extracted assets. Builds palette, per-name sprite
// BITMAPs (from the atlas .bin + frames.json) and decoded fonts.
import { BITMAP } from './bitmap'
import type { RGB } from './palette'
import type { Font, Glyph } from './text'

export interface Assets {
  palette: RGB[]
  data: Map<string, BITMAP>
  a45: Map<string, BITMAP>
  fonts: Map<string, Font>
  maps: Uint8Array[] // raw "AX4MAP" blobs, one per level, in order
}

interface RawMap { type: string; data: string }

interface Frame { offset: number; w: number; h: number }

const BASE = import.meta.env.BASE_URL

async function getJSON<T>(p: string): Promise<T> {
  const r = await fetch(`${BASE}assets/${p}`)
  if (!r.ok) throw new Error(`fetch ${p}: ${r.status}`)
  return r.json() as Promise<T>
}

async function getBuf(p: string): Promise<Uint8Array> {
  const r = await fetch(`${BASE}assets/${p}`)
  if (!r.ok) throw new Error(`fetch ${p}: ${r.status}`)
  return new Uint8Array(await r.arrayBuffer())
}

function buildAtlas(bin: Uint8Array, frames: Record<string, Frame>): Map<string, BITMAP> {
  const m = new Map<string, BITMAP>()
  for (const [name, f] of Object.entries(frames)) {
    // share the atlas buffer (sprites are read-only); line[] views are relative.
    m.set(name, new BITMAP(f.w, f.h, bin.subarray(f.offset, f.offset + f.w * f.h)))
  }
  return m
}

interface FontJsonGlyph { code: number; w: number; h: number; mono: number; bitmap?: number[][]; indices?: string }
interface FontJson { kind: string; ranges?: { glyphs: FontJsonGlyph[] }[] }

function buildFonts(json: Record<string, FontJson>): Map<string, Font> {
  const fonts = new Map<string, Font>()
  for (const [key, fdef] of Object.entries(json)) {
    if (fdef.kind !== 'modern' || !fdef.ranges) continue
    const glyphs = new Map<number, Glyph>()
    let height = 0
    for (const r of fdef.ranges) {
      for (const g of r.glyphs) {
        height = Math.max(height, g.h)
        if (g.mono && g.bitmap) {
          const mono = new Uint8Array(g.w * g.h)
          for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) mono[y * g.w + x] = g.bitmap[y][x]
          glyphs.set(g.code, { w: g.w, h: g.h, mono })
        } else if (g.indices) {
          const indices = Uint8Array.from(atob(g.indices), (c) => c.charCodeAt(0))
          glyphs.set(g.code, { w: g.w, h: g.h, indices })
        }
      }
    }
    fonts.set(key, { height, glyphs })
  }
  return fonts
}

export async function loadAssets(): Promise<Assets> {
  const [palette, dataFrames, a45Frames, fontsJson, dataBin, a45Bin, mapsRaw] = await Promise.all([
    getJSON<RGB[]>('palette.json'),
    getJSON<Record<string, Frame>>('data.frames.json'),
    getJSON<Record<string, Frame>>('a45.frames.json'),
    getJSON<Record<string, FontJson>>('fonts.json'),
    getBuf('data.atlas.bin'),
    getBuf('a45.atlas.bin'),
    getJSON<RawMap[]>('maps.raw.json'),
  ])
  const maps = mapsRaw
    .filter((o) => o.type === 'MAP ')
    .map((o) => Uint8Array.from(atob(o.data), (c) => c.charCodeAt(0)))
  return {
    palette,
    data: buildAtlas(dataBin, dataFrames),
    a45: buildAtlas(a45Bin, a45Frames),
    fonts: buildFonts(fontsJson),
    maps,
  }
}
