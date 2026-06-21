// 8-bit palette + RGBA lookup table for presenting the framebuffer.
// Palette components are 6-bit (0..63) like Allegro/VGA; converted to 8-bit
// only when building the LUT, so fades remain bit-exact.
export type RGB = [number, number, number]

// 6-bit -> 8-bit scale table (matches VGA DAC expansion).
const scale6 = new Uint8Array(64)
for (let i = 0; i < 64; i++) scale6[i] = Math.round((i * 255) / 63)

// Live palette (256 entries, 0..63 per channel) and packed RGBA LUT.
const live: RGB[] = Array.from({ length: 256 }, () => [0, 0, 0] as RGB)
export const lut = new Uint32Array(256)

// org_pal: a backup of the loaded palette used by the fade routines (indices 1..4).
export const orgPal: RGB[] = Array.from({ length: 256 }, () => [0, 0, 0] as RGB)

function packLut(i: number): void {
  const [r, g, b] = live[i]
  // little-endian RGBA: r | g<<8 | b<<16 | a<<24
  lut[i] = (scale6[r] | (scale6[g] << 8) | (scale6[b] << 16) | 0xff000000) >>> 0
}

export function setColor(i: number, rgb: RGB): void {
  live[i][0] = rgb[0]
  live[i][1] = rgb[1]
  live[i][2] = rgb[2]
  packLut(i)
}

export function getColor(i: number): RGB {
  return [live[i][0], live[i][1], live[i][2]]
}

export function setPalette(p: RGB[]): void {
  for (let i = 0; i < 256; i++) setColor(i, p[i] ?? [0, 0, 0])
}

// Store the canonical palette into org_pal for the fade routines.
export function setOrgPal(p: RGB[]): void {
  for (let i = 0; i < 256; i++) {
    orgPal[i][0] = p[i]?.[0] ?? 0
    orgPal[i][1] = p[i]?.[1] ?? 0
    orgPal[i][2] = p[i]?.[2] ?? 0
  }
}
