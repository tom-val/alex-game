// Boot + (M1) title-screen vertical slice. Proves the full pipeline:
// asset load -> 8-bit paletted framebuffer -> palette/LUT -> fades -> canvas.
import { initScreen, present } from './engine/screen'
import { createBitmap, BITMAP } from './engine/bitmap'
import { loadAssets, type Assets } from './engine/assets'
import { setPalette, setOrgPal, type RGB } from './engine/palette'
import { runLoop } from './engine/loop'
import { installKeyboard, key, KEY } from './engine/input'
import { blit, drawSprite, drawSpriteTinted } from './engine/blit'
import { clearToColor, rectfill } from './engine/primitives'
import { textout, type Font } from './engine/text'
import { Scroller } from './game/scroller'
import { fadeInPal, fadeOutPal } from './game/fades'
import { fcos, itofix, fixtoi } from './engine/fixed'

const MSG =
  'Free Lunch Design      presents      Alex the Allegator 4      ' +
  'Guide Alex to the exit of each level      Jump or shoot enemies picking up stars and cherries on the way      ' +
  'Use arrows to move Alex, ALT to jump and Left CTRL to shoot, or use a gamepad or joystick      ' +
  'Code and GFX by Johan Peitz      Music and SFX by Anders Svensson       '

let menuChoice = 1 // 1=Play 2=Scores 3=Editor 4=Quit

async function main(): Promise<void> {
  const canvas = document.getElementById('screen') as HTMLCanvasElement
  initScreen(canvas)
  installKeyboard()
  canvas.focus()

  const a = await loadAssets()

  // org_pal = canonical (0..63); live palette = canonical + runtime patches.
  setOrgPal(a.palette)
  const live: RGB[] = a.palette.map((c) => [c[0], c[1], c[2]] as RGB)
  live[0] = [0, 0, 0]
  live[254] = [63, 63, 63]
  live[255] = [0, 0, 0]
  setPalette(live)

  const swap = createBitmap(160, 120)
  runLoop(boot(swap, a), () => present(swap))
}

function* boot(swap: BITMAP, a: Assets): Generator {
  const font = a.fonts.get('data:THE_FONT')!
  const fld = a.data.get('FLD_LOGO')!

  // --- splash: Free Lunch Design logo ---
  // (debug: ?fast in the URL shortens the splash so screenshots land on title)
  const fast = location.search.includes('fast')
  clearToColor(swap, 3)
  const fx = 80 - (fld.w >> 1)
  const fy = 50
  drawSpriteTinted(swap, fld, fx + 1, fy + 1, 1) // shadow
  drawSprite(swap, fld, fx, fy)
  const splashTicks = fast ? 5 : 100
  for (let i = 0; i < splashTicks; i++) {
    if (key[KEY.SPACE] || key[KEY.ALT] || key[KEY.LCONTROL] || key[KEY.ENTER]) break
    yield
  }
  yield* fadeOutPal(fast ? 20 : 100)
  console.log('[alex4] entering title screen')

  // --- title screen ---
  const scroller = new Scroller(font, MSG, 160, 10, true)
  drawTitle(swap, a, font, scroller, 0)
  yield* fadeInPal(100)

  let tick = 0
  for (;;) {
    scroller.scroll(-1)
    if (!scroller.visible()) scroller.restart()
    // simple menu navigation preview (full flow lands in M6)
    if (key[KEY.UP]) { menuChoice = menuChoice === 1 ? 4 : menuChoice - 1; key[KEY.UP] = false }
    if (key[KEY.DOWN]) { menuChoice = menuChoice === 4 ? 1 : menuChoice + 1; key[KEY.DOWN] = false }
    drawTitle(swap, a, font, scroller, tick)
    tick++
    yield
  }
}

function drawTitle(bmp: BITMAP, a: Assets, font: Font, scroller: Scroller, tick: number): void {
  blit(a.data.get('ALEX_BG')!, bmp, 0, 0, 0, 0, 160, 112)
  rectfill(bmp, 0, 112, 160, 120, 2)

  const logo = a.data.get('ALEX_LOGO')!
  drawSprite(bmp, logo, 80 - (logo.w >> 1), 30 - (logo.h >> 1))

  scroller.draw(bmp, 0, 110)

  const x = 50
  const step = 12
  const items = ['START GAME', 'HIGH SCORES', 'EDITOR', 'QUIT']
  let y = 60
  for (const it of items) {
    textout(bmp, font, it, x + 1, y + 1, 1)
    textout(bmp, font, it, x, y, 4)
    y += step
  }

  const pointer = a.data.get('POINTER')
  if (pointer) {
    drawSprite(bmp, pointer, x - 25 + fixtoi(3 * fcos(itofix(tick << 2))), 44 + menuChoice * step)
  }
}

main().catch((e) => {
  console.error(e)
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f44;position:fixed;top:0;left:0">${e}</pre>`)
})
