// Fixed-timestep main loop. A "scene" is a generator that yields once per 50 Hz
// logic tick (yield = "advance one tick"). The loop drains accumulated ticks,
// advancing the scene one step per tick, then presents once per animation frame.
import { tick as tickCounters } from './timer'

const TICK_MS = 20 // 50 Hz

export type Scene = Generator<unknown, unknown, unknown>

let current: Scene | null = null
let present: () => void = () => {}
let last = 0
let acc = 0
let running = false

export function runLoop(scene: Scene, presentFn: () => void): void {
  current = scene
  present = presentFn
  last = performance.now()
  acc = 0
  if (!running) {
    running = true
    requestAnimationFrame(frame)
  }
}

// Replace the running scene (used by the top-level state machine).
export function setScene(scene: Scene): void {
  current = scene
}

function frame(now: number): void {
  acc += now - last
  last = now
  if (acc > 200) acc = 200 // clamp after stalls / tab restore

  let ticks = 0
  while (acc >= TICK_MS) {
    tickCounters()
    if (current) {
      const r = current.next()
      if (r.done) current = null
    }
    acc -= TICK_MS
    ticks++
    if (ticks > 8) { acc = 0; break } // safety: never spiral
  }

  present()
  requestAnimationFrame(frame)
}
