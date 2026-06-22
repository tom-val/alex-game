// Cutscene script VM (script.c run_script). A script is plain text, one command
// per line, executed top-to-bottom. Most commands run instantly; `run`/`wait`/
// `fade_*` block, so the whole thing is a generator that yields per 50 Hz tick.
import { BITMAP, createBitmap } from '../../engine/bitmap'
import { blit, drawSprite, drawSpriteHFlip, rotateSprite } from '../../engine/blit'
import { clearToColor, line } from '../../engine/primitives'
import { itofix } from '../../engine/fixed'
import { timer } from '../../engine/timer'
import { key, KEY, clearKeybuf } from '../../engine/input'
import { playSoundIdEx, stopSoundId, pollMusic } from '../../engine/sound'
import { fadeInPal, fadeOutPal } from '../fades'
import type { Font } from '../../engine/text'
import { tokenize } from './tokenize'
import { ScriptObjects, NO_CHANGE, type ScriptObject } from './objects'
import { drawSpeakBulb } from './speak'

export interface ScriptDeps {
  data: Map<string, BITMAP>
  font: Font
  loadMap: (idx: number) => void
  drawCutsceneMap: (dst: BITMAP) => void
}

interface Ctx {
  deps: ScriptDeps
  swap: BITMAP
  buffer: BITMAP
  swapBuf: BITMAP
  objs: ScriptObjects
  active: number[]
  done: number // 0 running, 1 end_script, -1 esc
  rotI: number
}

const int = (s: string | undefined): number => {
  const v = parseInt(s ?? '', 10)
  return Number.isNaN(v) ? 0 : v
}

function remember(ctx: Ctx, id: number): boolean {
  if (ctx.active.length >= 16) return false
  ctx.active.push(id)
  return true
}
function forget(ctx: Ctx, id: number): void {
  const i = ctx.active.indexOf(id)
  if (i >= 0) ctx.active.splice(i, 1)
}

function cmdSet(ctx: Ctx, a: string[]): void {
  const name = a[1] ?? ''
  if (name.toLowerCase().startsWith('line')) {
    ctx.objs.setLine(name, a[2] ?? '', int(a[3]), int(a[4]), a[5] ?? '', int(a[6]), int(a[7]))
  } else {
    const x = a[2]?.[0] === '*' ? NO_CHANGE : int(a[2])
    const y = a[3]?.[0] === '*' ? NO_CHANGE : int(a[3])
    let dir = NO_CHANGE
    if (a[4] !== undefined) {
      const d = a[4].toLowerCase()
      dir = d === 'right' ? 1 : d === 'rotate' ? 2 : 0
    }
    ctx.objs.setObject(name, x, y, dir)
  }
}

function cmdSpeak(ctx: Ctx, a: string[], arrow: boolean): void {
  const sx = int(a[1]), sy = int(a[2])
  let up = false, left = true
  const dir = (a[3] ?? '').toLowerCase()
  if (dir === 'right') left = false
  else if (dir === 'up') up = true
  else if (dir === 'upright' || dir === 'rightup') { up = false; left = false }
  const lines = Math.min(int(a[4]), 8)
  const rows: string[] = []
  for (let i = 0; i < lines; i++) rows.push(a[5 + i] ?? '')
  drawSpeakBulb(ctx.swapBuf, ctx.deps.data, ctx.deps.font, sx, sy, up, left, lines, rows, arrow)
}

function cmdShowBmp(ctx: Ctx, name: string | undefined): void {
  const n = (name ?? '').toLowerCase()
  if (n === 'buffer') blit(ctx.buffer, ctx.swapBuf, 0, 0, 0, 0, 160, 120)
  else if (n === 'treetops') { const bg = ctx.deps.data.get('INTRO_BG'); if (bg) blit(bg, ctx.swapBuf, 0, 0, 0, 0, 160, 120) }
  else if (n === 'darkness') clearToColor(ctx.swapBuf, 2)
}

function cmdPlaySample(ctx: Ctx, a: string[]): void {
  const id = int(a[1])
  const vol = a[2] !== undefined ? int(a[2]) : 100
  const freq = a[3] !== undefined ? int(a[3]) : 1000
  const loop = a[4] !== undefined ? int(a[4]) : 0
  if (remember(ctx, id)) playSoundIdEx(id, vol, freq, loop)
}

function drawScriptObject(ctx: Ctx, o: ScriptObject): void {
  if (o.bmp[0]) {
    const frame = o.frames ? (timer.logic_count % o.frames) : 0
    const b = o.bmp[frame]
    if (!b) return
    if (o.dir === 1) drawSpriteHFlip(ctx.swapBuf, b, o.x, o.y)
    else if (o.dir === 0) drawSprite(ctx.swapBuf, b, o.x, o.y)
    else rotateSprite(ctx.swapBuf, b, o.x, o.y, itofix(-8 * ctx.rotI))
  } else if (o.line && o.lineFrom && o.lineTo) {
    line(ctx.swapBuf, o.lineFrom.x + o.x, o.lineFrom.y + o.y, o.lineTo.x + o.vx, o.lineTo.y + o.vy, 1)
  }
}

function* cmdRun(ctx: Ctx, loops: number): Generator<unknown, void, unknown> {
  while (loops > 0 && ctx.done === 0) {
    pollMusic()
    for (const o of ctx.objs.list()) if (!o.line) { o.x += o.vx; o.y += o.vy }
    if (key[KEY.ESC]) ctx.done = -1
    ctx.rotI++
    loops--
    blit(ctx.buffer, ctx.swapBuf, 0, 0, 0, 0, 160, 120)
    for (const o of ctx.objs.list()) drawScriptObject(ctx, o)
    blit(ctx.swapBuf, ctx.swap, 0, 0, 0, 0, 160, 120)
    yield
  }
}

function* cmdWait(ctx: Ctx, ms: number): Generator<unknown, void, unknown> {
  const clicks = Math.floor(ms / 20)
  for (let n = 0; n < clicks; n++) {
    if (key[KEY.ESC]) { ctx.done = -1; return }
    pollMusic()
    yield
  }
}

// Runs a cutscene script. Returns 0 = completed/end_script, -1 = ESC (skipped).
export function* runScript(text: string, deps: ScriptDeps, swap: BITMAP): Generator<unknown, number, unknown> {
  clearKeybuf()
  const ctx: Ctx = {
    deps, swap,
    buffer: createBitmap(160, 120),
    swapBuf: createBitmap(160, 120),
    objs: new ScriptObjects(deps.data),
    active: [], done: 0, rotI: 0,
  }

  const lines = text.split(/\r\n|\r|\n/)
  for (const raw of lines) {
    if (ctx.done) break
    const c = raw[0]
    if (c === undefined || c === '#' || c === '-' || c === '\n' || c === '\r') continue
    const a = tokenize(raw)
    if (a.length === 0) continue
    switch (a[0].toLowerCase()) {
      case 'load_map': deps.loadMap(int(a[1])); break
      case 'draw_map': deps.drawCutsceneMap(ctx.swapBuf); break
      case 'set': cmdSet(ctx, a); break
      case 'move': ctx.objs.move(a[1] ?? '', int(a[2]), int(a[3])); break
      case 'delete': ctx.objs.del(a[1] ?? ''); break
      case 'run': yield* cmdRun(ctx, int(a[1])); break
      case 'speak': cmdSpeak(ctx, a, true); break
      case 'text': cmdSpeak(ctx, a, false); break
      case 'save_buffer': blit(ctx.swapBuf, ctx.buffer, 0, 0, 0, 0, 160, 120); break
      case 'show_bmp': cmdShowBmp(ctx, a[1]); break
      case 'blit': blit(ctx.swapBuf, ctx.swap, 0, 0, 0, 0, 160, 120); break
      case 'fade_in': yield* fadeInPal(100); break
      case 'fade_out': yield* fadeOutPal(100); break
      case 'wait': yield* cmdWait(ctx, int(a[1])); break
      case 'play_sample': cmdPlaySample(ctx, a); break
      case 'stop_sample': { const id = int(a[1]); stopSoundId(id); forget(ctx, id); break }
      case 'end_script': ctx.done = 1; break
      default: console.warn('[script] unknown command:', a[0])
    }
  }

  ctx.objs.clear()
  for (const id of ctx.active) stopSoundId(id)
  ctx.active.length = 0
  return ctx.done === -1 ? -1 : 0
}
