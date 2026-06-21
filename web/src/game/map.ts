// Tile map: parse, collision (is_ground, faithful incl. the <<5 quirk), and
// rendering (draw_map). Mirrors map.c.
import { BITMAP, setClip, setClipFull } from '../engine/bitmap'
import { blit, drawSprite, maskedBlit } from '../engine/blit'

// item ids (Tmappos.item, also used as type values)
export const MAP_EGG = 1, MAP_DEAD = 2, MAP_EXIT = 3, MAP_1UP = 4, MAP_SPIN = 5
export const MAP_BRK = 6, MAP_STAR = 7, MAP_CHERRY = 8, MAP_HEART = 9, MAP_LOLA = 10
// enemy/boss spawn markers (Tmappos.type)
export const MAP_ENEMY1 = 101, MAP_ENEMY2 = 102, MAP_ENEMY3 = 103
export const MAP_ENEMY4 = 104, MAP_ENEMY5 = 105, MAP_ENEMY6 = 106
export const MAP_GUARD1 = 151, MAP_GUARD2 = 152
// water markers
export const MAP_WATER = 201, MAP_SURFACE = 202
// win-condition bits
export const MAP_WIN_EXIT = 1, MAP_WIN_KILL_GUARDIAN = 2, MAP_WIN_KILL_ALL = 4

export interface Tmap {
  name: string
  width: number
  height: number
  num_enemies: number
  boss_level: number
  win_conditions: number
  win_conditions_fullfilled: number
  start_x: number
  start_y: number
  offset_x: number
  offset_y: number
  dat: Uint8Array // width*height*4: [tile,mask,type,item] per cell
}

// Parse one "AX4MAP" + Tmap(~96B) + tile-array blob.
export function parseMap(bytes: Uint8Array): Tmap {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const S = 6 // skip "AX4MAP"
  let name = ''
  for (let i = 0; i < 32 && bytes[S + i]; i++) name += String.fromCharCode(bytes[S + i])
  const num_enemies = bytes[S + 61]
  const boss_level = bytes[S + 62]
  const win_conditions = bytes[S + 63]
  const width = dv.getInt32(S + 64, true)
  const height = dv.getInt32(S + 68, true)
  const start_x = dv.getInt32(S + 88, true)
  const start_y = dv.getInt32(S + 92, true)
  const tileOff = S + 96
  const dat = bytes.slice(tileOff, tileOff + width * height * 4)
  return {
    name, width, height, num_enemies, boss_level, win_conditions,
    win_conditions_fullfilled: 0, start_x, start_y, offset_x: 0, offset_y: 0, dat,
  }
}

// Cell accessors. pos = tx + ty*width; returns -1 if out of bounds.
export function mapPos(m: Tmap, tx: number, ty: number): number {
  if (tx < 0 || tx >= m.width || ty < 0 || ty >= m.height) return -1
  return tx + ty * m.width
}
export const tileAt = (m: Tmap, p: number) => m.dat[p * 4]
export const maskAt = (m: Tmap, p: number) => m.dat[p * 4 + 1]
export const typeAt = (m: Tmap, p: number) => m.dat[p * 4 + 2]
export const itemAt = (m: Tmap, p: number) => m.dat[p * 4 + 3]
export const setTile = (m: Tmap, p: number, v: number) => { m.dat[p * 4] = v }
export const setMask = (m: Tmap, p: number, v: number) => { m.dat[p * 4 + 1] = v }
export const setType = (m: Tmap, p: number, v: number) => { m.dat[p * 4 + 2] = v }
export const setItem = (m: Tmap, p: number, v: number) => { m.dat[p * 4 + 3] = v }

// is_ground: returns the nonzero mask id if pixel (x,y) is solid, else 0.
// Verbatim port — note the offset uses <<5 (×32) while tile index uses >>4.
export function isGround(sm: Tmap, x: number, y: number): number {
  const tileX = x >> 4
  const tileY = y >> 4
  if (tileX < 0 || tileX >= sm.width) return 1
  if (tileY < 0 || tileY >= sm.height) return 0
  const mask = sm.dat[(tileX + tileY * sm.width) * 4 + 1]
  if (mask < 2) return mask
  const ox = x - (tileX << 5)
  const oy = y - (tileY << 5)
  if (mask === 2) return oy < 16 ? 0 : mask
  if (mask === 5 && oy > 31 - ox) return mask
  if (mask === 6 && oy > ox) return mask
  if (mask === 3 && oy > 31 - (ox / 2 | 0)) return mask
  if (mask === 4 && oy > 15 - (ox / 2 | 0)) return mask
  if (mask === 7 && oy > (ox / 2 | 0)) return mask
  if (mask === 8 && oy > 16 + (ox / 2 | 0)) return mask
  return 0
}

// adjust_ypos: walk y by `dy` while on/off ground; returns the delta (map.c).
export function adjustYpos(sm: Tmap, x: number, y: number, ground: number, dy: number): number {
  const oy = y
  if (ground) while (isGround(sm, x, y)) y += dy
  else while (!isGround(sm, x, y)) y += dy
  return y - oy
}

// draw_map: draws the visible 11x7 tile window from the tileset `data`.
export function drawMap(
  bmp: BITMAP, sm: Tmap, dx: number, dy: number, w: number, h: number,
  data: Map<string, BITMAP>, gameCount: number,
): void {
  const tox = sm.offset_x >> 4
  const toy = sm.offset_y >> 4
  const ax = (tox << 4) - sm.offset_x
  const ay = (toy << 4) - sm.offset_y
  setClip(bmp, dx, dy, dx + w - 1, dy + h - 1)
  const sprite = (n: string) => data.get(n)
  const tileName = (id: number) => 'TILE' + String(id - 1).padStart(3, '0')
  const itemName: Record<number, string> = {
    [MAP_EGG]: 'EGG', [MAP_1UP]: 'ONEUP', [MAP_STAR]: 'STAR',
    [MAP_HEART]: 'HEART', [MAP_CHERRY]: 'CHERRY', [MAP_LOLA]: 'LOLA',
  }
  const spinIdx = (gameCount >> 2) % 4
  for (let y = 0; y < 7; y++) {
    for (let x = 0; x < 11; x++) {
      const tx = x + tox
      const ty = y + toy
      if (tx < 0 || ty < 0 || tx >= sm.width || ty >= sm.height) continue
      const p = (tx + ty * sm.width) * 4
      const px = dx + x * 16 + ax
      const py = dy + y * 16 + ay
      const tile = sm.dat[p]
      if (tile) { const s = sprite(tileName(tile)); if (s) drawSprite(bmp, s, px, py) }
      const item = sm.dat[p + 3]
      if (item && itemName[item]) { const s = sprite(itemName[item]); if (s) drawSprite(bmp, s, px, py) }
      const type = sm.dat[p + 2]
      if (type === MAP_SPIN) { const s = sprite('SPIN' + (spinIdx + 1)); if (s) drawSprite(bmp, s, px, py) }
      else if (type === MAP_WATER) { const s = sprite('WATER'); if (s) blit(s, bmp, ((gameCount >> 2) % 4) << 4, 0, px, py, 16, 16) }
      else if (type === MAP_SURFACE) { const s = sprite('WATER_SURFACE'); if (s) maskedBlit(s, bmp, ((gameCount >> 2) % 8) << 4, 0, px, py, 16, 16) }
    }
  }
  setClipFull(bmp)
}
