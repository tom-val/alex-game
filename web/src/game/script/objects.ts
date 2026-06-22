// Cutscene object model (script.c Tscript_object + set_object/set_line).
// Sprites are bound by a fixed name->datafile-sprite table; "line" objects are
// vectors anchored between two other objects.
import type { BITMAP } from '../../engine/bitmap'

export const NO_CHANGE = -3249587

export interface ScriptObject {
  name: string
  x: number; y: number; vx: number; vy: number
  bmp: (BITMAP | undefined)[]
  frames: number
  dir: number // 0 normal, 1 h-flip, 2 rotate
  line: boolean
  lineFrom?: ScriptObject
  lineTo?: ScriptObject
}

// name -> [spriteNames, frameCount]; prefix matches for line*/drumcan* handled in code.
const NAME_TABLE: Record<string, [string[], number]> = {
  helicopter: [['CHOPPER1', 'CHOPPER2', 'CHOPPER3', 'CHOPPER4'], 4],
  cage1: [['CAGE_SML1'], 0],
  cage2: [['CAGE_BIG'], 0],
  cage3: [['CAGE_SML2'], 0],
  chain: [['CHAIN'], 0],
  lola: [['LOLA'], 0],
  alex: [['ALEX'], 0],
  ufo: [['UFO_BIG'], 0],
  ufo0: [['UFO0'], 0],
  ufo1: [['UFO1'], 0],
  beam: [['UFOBEAM'], 0],
  ship0: [['SHIP0'], 0],
  ship1: [['SHIP1'], 0],
  ball: [['HERO_BALL'], 0],
}

export class ScriptObjects {
  private data: Map<string, BITMAP>
  private head: ScriptObject[] = [] // insert-at-head order (newest first)

  constructor(data: Map<string, BITMAP>) { this.data = data }

  get(name: string): ScriptObject | undefined {
    const lower = name.toLowerCase()
    return this.head.find((o) => o.name.toLowerCase() === lower)
  }

  // C draws via the linked list head-first; list() returns that order.
  list(): ScriptObject[] { return this.head }

  private bind(name: string): { bmp: (BITMAP | undefined)[]; frames: number } {
    const lower = name.toLowerCase()
    let entry = NAME_TABLE[lower]
    if (!entry && lower.startsWith('drumcan')) entry = [['DRUMCAN'], 0]
    if (!entry) return { bmp: [], frames: 0 }
    return { bmp: entry[0].map((n) => this.data.get(n)), frames: entry[1] }
  }

  setObject(name: string, x: number, y: number, dir: number): void {
    let o = this.get(name)
    if (!o) {
      const { bmp, frames } = this.bind(name)
      o = { name, x: 0, y: 0, vx: 0, vy: 0, bmp, frames, dir: 0, line: false }
      this.head.unshift(o)
    }
    o.vx = 0; o.vy = 0
    if (x !== NO_CHANGE) o.x = x
    if (y !== NO_CHANGE) o.y = y
    if (dir !== NO_CHANGE) o.dir = dir
    o.line = false
  }

  setLine(name: string, srcName: string, sx: number, sy: number, dstName: string, dx: number, dy: number): void {
    let o = this.get(name)
    if (!o) {
      o = { name, x: 0, y: 0, vx: 0, vy: 0, bmp: [], frames: 0, dir: 0, line: true }
      this.head.unshift(o)
    }
    o.line = true
    o.x = sx; o.y = sy; o.vx = dx; o.vy = dy
    o.lineFrom = this.get(srcName)
    o.lineTo = this.get(dstName)
  }

  move(name: string, vx: number, vy: number): void {
    const o = this.get(name)
    if (o) { o.vx = vx; o.vy = vy }
  }

  del(name: string): void {
    const lower = name.toLowerCase()
    const i = this.head.findIndex((o) => o.name.toLowerCase() === lower)
    if (i >= 0) this.head.splice(i, 1)
  }

  clear(): void { this.head = [] }
}
