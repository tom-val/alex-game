// Async loader for the extracted assets. Builds palette, per-name sprite
// BITMAPs (from the atlas .bin + frames.json) and decoded fonts.
import { BITMAP } from './bitmap'
import type { RGB } from './palette'
import type { Font, Glyph } from './text'

export interface Assets {
  palette: RGB[]
  data: Map<string, BITMAP>
  a45: Map<string, BITMAP>
  dataByIndex: (BITMAP | undefined)[] // datafile object index -> bitmap (like the C data[])
  a45ByIndex: (BITMAP | undefined)[]
  fonts: Map<string, Font>
  maps: Uint8Array[] // raw "AX4MAP" blobs, one per level, in order
  scripts: { intro: string; outro: string } // SCR_INTRO / SCR_OUTRO cutscene text
  scriptMaps: Uint8Array[] // SCRIPTMAP0/1 AX4MAP backdrops
}

interface RawMap { type: string; data: string }
interface RawMisc { name: string; type: string; data: string }

interface Frame { offset: number; w: number; h: number; index: number }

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

function buildAtlas(
  bin: Uint8Array, frames: Record<string, Frame>,
): { byName: Map<string, BITMAP>; byIndex: (BITMAP | undefined)[] } {
  const byName = new Map<string, BITMAP>()
  const byIndex: (BITMAP | undefined)[] = []
  for (const [name, f] of Object.entries(frames)) {
    // share the atlas buffer (sprites are read-only); line[] views are relative.
    const bmp = new BITMAP(f.w, f.h, bin.subarray(f.offset, f.offset + f.w * f.h))
    byName.set(name, bmp)
    byIndex[f.index] = bmp
  }
  return { byName, byIndex }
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

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export async function loadAssets(): Promise<Assets> {
  const [palette, dataFrames, a45Frames, fontsJson, dataBin, a45Bin, mapsRaw, miscRaw] = await Promise.all([
    getJSON<RGB[]>('palette.json'),
    getJSON<Record<string, Frame>>('data.frames.json'),
    getJSON<Record<string, Frame>>('a45.frames.json'),
    getJSON<Record<string, FontJson>>('fonts.json'),
    getBuf('data.atlas.bin'),
    getBuf('a45.atlas.bin'),
    getJSON<RawMap[]>('maps.raw.json'),
    getJSON<RawMisc[]>('misc.raw.json'),
  ])
  const maps = mapsRaw
    .filter((o) => o.type === 'MAP ')
    .map((o) => b64(o.data))
  const findMisc = (name: string) => miscRaw.find((o) => o.name === name)
  const scripts = {
    intro: new TextDecoder('latin1').decode(b64(findMisc('SCR_INTRO')?.data ?? '')),
    outro: new TextDecoder('latin1').decode(b64(findMisc('SCR_OUTRO')?.data ?? '')),
  }
  const scriptMaps = [
    b64(findMisc('SCRIPTMAP0')?.data ?? ''),
    b64(findMisc('SCRIPTMAP1')?.data ?? ''),
  ]
  const dataAtlas = buildAtlas(dataBin, dataFrames)
  const a45Atlas = buildAtlas(a45Bin, a45Frames)
  return {
    palette,
    data: dataAtlas.byName,
    a45: a45Atlas.byName,
    dataByIndex: dataAtlas.byIndex,
    a45ByIndex: a45Atlas.byIndex,
    fonts: buildFonts(fontsJson),
    maps,
    scripts,
    scriptMaps,
  }
}
