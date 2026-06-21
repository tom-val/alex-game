// Seeded LCG standing in for C rand() (RAND_MAX = 32767). Exact bit-parity with
// the original isn't needed — only cosmetic spread (particles, bursts) uses it.
let state = 0x1234abcd

export function srand(seed: number): void {
  state = seed >>> 0
}

export function rand(): number {
  state = (Math.imul(state, 1103515245) + 12345) >>> 0
  return (state >>> 16) & 0x7fff
}
