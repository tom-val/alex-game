// Allegro fixed-point helpers (16.16). Angles are binary: 256<<16 = full circle.
export const itofix = (x: number): number => (x * 65536) | 0
export const fixtoi = (x: number): number => Math.floor(x / 65536)
export const ftofix = (x: number): number => Math.round(x * 65536)
export const fixtof = (x: number): number => x / 65536

const ANGLE = (2 * Math.PI) / (256 * 65536)
export const fcos = (a: number): number => Math.round(Math.cos(a * ANGLE) * 65536)
export const fsin = (a: number): number => Math.round(Math.sin(a * ANGLE) * 65536)

// Allegro fixmul: 16.16 multiply with 64-bit-safe intermediate (floor on shift).
export const fmul = (a: number, b: number): number => Math.floor((a * b) / 65536)
// Allegro fixtoi: round to nearest (vs fixtoi above which floors). Used by the
// shooter's wave/boss movement to match the original sub-pixel rounding.
export const fixtoiRound = (x: number): number => (x >> 16) + ((x & 0x8000) >> 15)
