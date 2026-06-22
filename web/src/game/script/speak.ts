// Speech bulb rendering (script.c draw_speak_bulb): a rounded box built from the
// BULB_* corner sprites + colored fill/outline, with an optional pointer arrow.
import type { BITMAP } from '../../engine/bitmap'
import { drawSprite } from '../../engine/blit'
import { rectfill, line } from '../../engine/primitives'
import { textout, textLength, type Font } from '../../engine/text'

export function drawSpeakBulb(
  bmp: BITMAP, data: Map<string, BITMAP>, font: Font,
  srcX: number, srcY: number, up: boolean, left: boolean,
  lines: number, rows: string[], arrow: boolean,
): void {
  let maxW = 0
  for (let i = 0; i < lines; i++) maxW = Math.max(maxW, textLength(font, rows[i]))

  let x1 = Math.max(srcX - (maxW >> 1) - 8, 4)
  let x2 = x1 + maxW + 8
  if (x2 > 156) { x2 = 156; x1 = x2 - maxW - 16 }
  const y2 = srcY - 10
  const y1 = srcY - 10 - lines * 9 - 8
  const xa = srcX - 4
  const ya = up ? y1 - 10 : srcY - 10

  rectfill(bmp, x1, y1 + 4, x2, y2 - 4, 4)
  rectfill(bmp, x1 + 4, y1, x2 - 4, y2, 4)
  line(bmp, x1, y1 + 4, x1, y2 - 4, 1)
  line(bmp, x1 + 4, y1, x2 - 4, y1, 1)
  line(bmp, x2, y1 + 4, x2, y2 - 4, 1)
  line(bmp, x1 + 4, y2, x2 - 4, y2, 1)
  line(bmp, x2 + 1, y1 + 4, x2 + 1, y2 - 4, 1)
  line(bmp, x1 + 4, y2 + 1, x2 - 4, y2 + 1, 1)
  drawSprite(bmp, data.get('BULB_TL')!, x1, y1)
  drawSprite(bmp, data.get('BULB_BL')!, x1, y2 - 5)
  drawSprite(bmp, data.get('BULB_TR')!, x2 - 5, y1)
  drawSprite(bmp, data.get('BULB_BR')!, x2 - 5, y2 - 5)
  if (arrow) {
    const name = left ? (up ? 'BULBA_TL' : 'BULBA_BL') : (up ? 'BULBA_TR' : 'BULBA_BR')
    const s = data.get(name)
    if (s) drawSprite(bmp, s, xa, ya)
  }
  for (let i = 0; i < lines; i++) textout(bmp, font, rows[i], x1 + 4, y1 + 5 + i * 9, 1)
}
