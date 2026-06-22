// Builds a browser-equivalent Assets object from the extracted files, for
// headless (Node/tsx) tests. Mirrors engine/assets.ts buildAtlas/buildFonts.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BITMAP } from '../src/engine/bitmap.ts'
import type { Font, Glyph } from '../src/engine/text.ts'
import type { Assets } from '../src/engine/assets.ts'
import type { RGB } from '../src/engine/palette.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const A = path.resolve(__dirname, '..', 'public', 'assets')
const J = (f: string) => JSON.parse(fs.readFileSync(path.join(A, f), 'utf8'))

export function loadNodeAssets(): Assets {
  const palette = J('palette.json') as RGB[]
  const frames = J('data.frames.json') as Record<string, { offset: number; w: number; h: number; index: number }>
  const a45Frames = J('a45.frames.json') as Record<string, { offset: number; w: number; h: number; index: number }>
  const atlas = new Uint8Array(fs.readFileSync(path.join(A, 'data.atlas.bin')))
  const a45Atlas = new Uint8Array(fs.readFileSync(path.join(A, 'a45.atlas.bin')))

  function build(bin: Uint8Array, fr: typeof frames) {
    const byName = new Map<string, BITMAP>()
    const byIndex: (BITMAP | undefined)[] = []
    for (const [name, f] of Object.entries(fr)) {
      const b = new BITMAP(f.w, f.h, bin.subarray(f.offset, f.offset + f.w * f.h))
      byName.set(name, b); byIndex[f.index] = b
    }
    return { byName, byIndex }
  }
  const d = build(atlas, frames)
  const a45 = build(a45Atlas, a45Frames)

  const fontsJson = J('fonts.json') as Record<string, { kind: string; ranges?: { glyphs: { code: number; w: number; h: number; mono: number; bitmap?: number[][] }[] }[] }>
  const fonts = new Map<string, Font>()
  for (const [key, fdef] of Object.entries(fontsJson)) {
    if (fdef.kind !== 'modern' || !fdef.ranges) continue
    const glyphs = new Map<number, Glyph>(); let height = 0
    for (const r of fdef.ranges) for (const g of r.glyphs) {
      height = Math.max(height, g.h)
      if (g.mono && g.bitmap) {
        const mono = new Uint8Array(g.w * g.h)
        for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) mono[y * g.w + x] = g.bitmap[y][x]
        glyphs.set(g.code, { w: g.w, h: g.h, mono })
      }
    }
    fonts.set(key, { height, glyphs })
  }

  const maps = (J('maps.raw.json') as { type: string; data: string }[])
    .filter((o) => o.type === 'MAP ')
    .map((o) => Uint8Array.from(Buffer.from(o.data, 'base64')))

  const misc = J('misc.raw.json') as { name: string; type: string; data: string }[]
  const find = (n: string) => misc.find((o) => o.name === n)
  const b64 = (s: string) => Uint8Array.from(Buffer.from(s, 'base64'))
  const scripts = {
    intro: Buffer.from(find('SCR_INTRO')?.data ?? '', 'base64').toString('latin1'),
    outro: Buffer.from(find('SCR_OUTRO')?.data ?? '', 'base64').toString('latin1'),
  }
  const scriptMaps = [b64(find('SCRIPTMAP0')?.data ?? ''), b64(find('SCRIPTMAP1')?.data ?? '')]

  return { palette, data: d.byName, a45: a45.byName, dataByIndex: d.byIndex, a45ByIndex: a45.byIndex, fonts, maps, scripts, scriptMaps }
}
