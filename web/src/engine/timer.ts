// Game timing counters, driven at a fixed 50 Hz by the main loop.
// These mirror the Allegro timer interrupt globals (timer.c).
//   game_count  - free-running 50 Hz counter used for animations
//   cycle_count - logic ticks pending (drained by gameplay loops)
//   logic_count / frame_count - fps bookkeeping
export const timer = {
  game_count: 0,
  cycle_count: 0,
  logic_count: 0,
  frame_count: 0,
  fps: 0,
  lps: 0,
}

// Advance one 50 Hz logic tick.
export function tick(): void {
  timer.game_count++
  timer.cycle_count++
  timer.logic_count++
}
