// On-screen touch controls. Maps the overlay buttons (data-key) onto the same
// Allegro-style key[] array the rest of the game reads, so menus, the platformer
// and the shooter all work from touch. Multi-touch + sliding between buttons is
// handled by re-deriving the held set from elementFromPoint on every touch event.
import { key, KEY } from './input'

const KEYMAP: Record<string, number> = {
  up: KEY.UP, down: KEY.DOWN, left: KEY.LEFT, right: KEY.RIGHT,
  a: KEY.ALT, b: KEY.LCONTROL, esc: KEY.ESC,
}

export function installTouch(): void {
  const overlay = document.getElementById('touch')
  if (!overlay) return
  const buttons = Array.from(overlay.querySelectorAll<HTMLElement>('[data-key]'))

  function refresh(e: TouchEvent): void {
    // a touch that starts on a button belongs to the controls; let other touches
    // (e.g. on the canvas) behave normally.
    let handled = false
    const held = new Set<string>()
    for (const t of Array.from(e.touches)) {
      const el = document.elementFromPoint(t.clientX, t.clientY) as HTMLElement | null
      const btn = el?.closest('[data-key]') as HTMLElement | null
      if (btn) { held.add(btn.dataset.key!); handled = true }
    }
    if (handled || e.type === 'touchend' || e.type === 'touchcancel') e.preventDefault()
    for (const btn of buttons) {
      const k = btn.dataset.key!
      const on = held.has(k)
      key[KEYMAP[k]] = on
      btn.classList.toggle('pressed', on)
    }
  }

  for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) {
    overlay.addEventListener(type, refresh, { passive: false })
  }
}
