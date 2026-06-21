// Allegro fixed-point helpers (16.16). Angles are binary: 256<<16 = full circle.
export const itofix = (x: number): number => (x * 65536) | 0
export const fixtoi = (x: number): number => Math.floor(x / 65536)
export const ftofix = (x: number): number => Math.round(x * 65536)
export const fixtof = (x: number): number => x / 65536

const ANGLE = (2 * Math.PI) / (256 * 65536)
export const fcos = (a: number): number => Math.round(Math.cos(a * ANGLE) * 65536)
export const fsin = (a: number): number => Math.round(Math.sin(a * ANGLE) * 65536)
