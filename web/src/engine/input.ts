// Keyboard input mapped onto an Allegro-style key[] boolean array, plus a
// readkey ring buffer. Internal scancodes are our own (consistent, not the
// historical Allegro numbers).
export const KEY = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, I: 9, J: 10, K: 11, L: 12,
  M: 13, N: 14, O: 15, P: 16, Q: 17, R: 18, S: 19, T: 20, U: 21, V: 22, W: 23,
  X: 24, Y: 25, Z: 26,
  N0: 27, N1: 28, N2: 29, N3: 30, N4: 31, N5: 32, N6: 33, N7: 34, N8: 35, N9: 36,
  UP: 40, DOWN: 41, LEFT: 42, RIGHT: 43,
  SPACE: 44, ENTER: 45, ESC: 46, BACKSPACE: 47, TAB: 48,
  ALT: 50, LCONTROL: 51, RCONTROL: 52, LSHIFT: 53, RSHIFT: 54,
  F1: 60, F2: 61, F3: 62, F4: 63, F5: 64, F6: 65, F7: 66, F8: 67, F9: 68,
  F10: 69, F11: 70, F12: 71,
} as const

const MAX_KEYS = 80
export const key: boolean[] = new Array(MAX_KEYS).fill(false)

// Map browser KeyboardEvent.code -> internal scancode.
const codeMap: Record<string, number> = {
  ArrowUp: KEY.UP, ArrowDown: KEY.DOWN, ArrowLeft: KEY.LEFT, ArrowRight: KEY.RIGHT,
  Space: KEY.SPACE, Enter: KEY.ENTER, NumpadEnter: KEY.ENTER, Escape: KEY.ESC,
  Backspace: KEY.BACKSPACE, Tab: KEY.TAB,
  AltLeft: KEY.ALT, AltRight: KEY.ALT,
  ControlLeft: KEY.LCONTROL, ControlRight: KEY.RCONTROL,
  ShiftLeft: KEY.LSHIFT, ShiftRight: KEY.RSHIFT,
}
for (let i = 0; i < 26; i++) codeMap['Key' + String.fromCharCode(65 + i)] = KEY.A + i
for (let i = 0; i < 10; i++) { codeMap['Digit' + i] = KEY.N0 + i; codeMap['Numpad' + i] = KEY.N0 + i }
for (let i = 1; i <= 12; i++) codeMap['F' + i] = (KEY.F1 - 1) + i

// readkey ring buffer of {ascii, scancode}
const keyBuf: number[] = []

// keys we consume so the page doesn't scroll / trigger shortcuts
const prevent = new Set<number>([
  KEY.UP, KEY.DOWN, KEY.LEFT, KEY.RIGHT, KEY.SPACE, KEY.ALT, KEY.LCONTROL, KEY.TAB, KEY.F1,
])

export function installKeyboard(target: HTMLElement | Window = window): void {
  target.addEventListener('keydown', (e) => {
    const ev = e as KeyboardEvent
    if (ev.repeat) { if (prevent.has(codeMap[ev.code])) ev.preventDefault(); return }
    const sc = codeMap[ev.code]
    if (sc !== undefined) {
      key[sc] = true
      if (prevent.has(sc)) ev.preventDefault()
      pushKey(ev)
    }
  })
  target.addEventListener('keyup', (e) => {
    const sc = codeMap[(e as KeyboardEvent).code]
    if (sc !== undefined) key[sc] = false
  })
  // release everything on focus loss
  window.addEventListener('blur', () => key.fill(false))
}

function pushKey(ev: KeyboardEvent): void {
  let ascii = 0
  if (ev.key.length === 1) ascii = ev.key.charCodeAt(0)
  else if (ev.code === 'Enter' || ev.code === 'NumpadEnter') ascii = 13
  else if (ev.code === 'Backspace') ascii = 8
  else if (ev.code === 'Escape') ascii = 27
  if (keyBuf.length < 64) keyBuf.push(ascii)
}

export function keypressed(): boolean {
  return keyBuf.length > 0
}

export function readkey(): number {
  return keyBuf.shift() ?? 0
}

export function clearKeybuf(): void {
  keyBuf.length = 0
}
