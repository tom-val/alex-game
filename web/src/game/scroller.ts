// Horizontal/vertical text scroller (faithful port of scroller.c).
import { BITMAP, setClip, setClipFull } from '../engine/bitmap'
import { Font, textout, textLength, textHeight } from '../engine/text'

export class Scroller {
  fnt: Font
  text: string
  width: number
  height: number
  fontHeight: number
  length: number
  offset: number
  horizontal: boolean

  constructor(fnt: Font, text: string, w: number, h: number, horiz = true) {
    this.fnt = fnt
    this.text = text
    this.width = w
    this.height = h
    this.horizontal = horiz
    this.fontHeight = textHeight(fnt)
    this.length = textLength(fnt, text)
    this.offset = horiz ? w : h
  }

  draw(bmp: BITMAP, x: number, y: number): void {
    if (!this.horizontal) return
    if (this.offset < -this.length) return
    if (this.offset > this.width) return
    setClip(bmp, x, y, x + this.width, y + this.height)
    textout(bmp, this.fnt, this.text, x + this.offset + 1, y + 1, 1)
    textout(bmp, this.fnt, this.text, x + this.offset, y, 3)
    setClipFull(bmp)
  }

  scroll(step: number): void {
    this.offset += step
  }

  visible(): boolean {
    if (this.offset < -this.length) return false
    if (this.offset > this.width) return false
    return true
  }

  restart(): void {
    this.offset = this.horizontal ? this.width : this.height
  }
}
