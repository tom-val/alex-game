// High-score tables (hisc.c). Two tables (main campaign + the "100%" space
// table). Persisted to localStorage instead of the alex4.hi packfile; the
// original's tamper checksum is dropped (its result was ignored anyway).
import type { BITMAP } from '../engine/bitmap'
import { textprintf, textprintfRight, type Font } from '../engine/text'

export const MAX_SCORES = 5

export interface Thisc {
  name: string
  score: number
  level: number
}

export function makeTable(): Thisc[] {
  return Array.from({ length: MAX_SCORES }, () => ({ name: '', score: 0, level: 0 }))
}

// qualify: nonzero score that beats at least one entry.
export function qualify(table: Thisc[], post: Thisc): boolean {
  if (post.score === 0) return false
  for (const t of table) if (post.score >= t.score) return true
  return false
}

// insertion sort, descending by score.
export function sortTable(table: Thisc[]): void {
  for (let i = 1; i < MAX_SCORES; i++) {
    const tmp = table[i]
    let j = i
    while (j !== 0 && tmp.score > table[j - 1].score) { table[j] = table[j - 1]; j-- }
    table[j] = tmp
  }
}

// replace the lowest-scoring entry with `post`.
export function enterTable(table: Thisc[], post: Thisc): void {
  let lo = table[0].score, loID = 0
  for (let i = 0; i < MAX_SCORES; i++) {
    if (table[i].score <= lo) { loID = i; lo = table[i].score }
  }
  table[loID] = { ...post }
}

// seed default entries spanning [lo..hi], level = i*2+2.
export function resetTable(table: Thisc[], name: string, hi: number, lo: number): void {
  const d = Math.floor((hi - lo) / (MAX_SCORES - 1))
  let acc = lo
  for (let i = 0; i < MAX_SCORES; i++) {
    table[i] = { name, level: i * 2 + 2, score: acc }
    acc += d
  }
}

export interface Hiscores { main: Thisc[]; space: Thisc[] }

const KEY = 'alex4.hiscores'

function defaults(): Hiscores {
  const main = makeTable(); resetTable(main, 'alex', 25000, 5000); sortTable(main)
  const space = makeTable(); resetTable(space, 'Lola', 3000000, 600000); sortTable(space)
  return { main, space }
}

export function loadHiscores(): Hiscores {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaults()
    const j = JSON.parse(raw)
    const fix = (t: unknown): Thisc[] => {
      const arr = Array.isArray(t) ? t : []
      const out = makeTable()
      for (let i = 0; i < MAX_SCORES; i++) {
        const e = arr[i] ?? {}
        out[i] = { name: String(e.name ?? ''), score: e.score | 0, level: e.level | 0 }
      }
      return out
    }
    return { main: fix(j.main), space: fix(j.space) }
  } catch {
    return defaults()
  }
}

export function saveHiscores(h: Hiscores): void {
  try { localStorage.setItem(KEY, JSON.stringify(h)) } catch { /* ignore */ }
}

// draw_hisc_table: name (left), level (right@x+80 if showLevel), score (right@x+140).
export function drawHiscTable(
  bmp: BITMAP, font: Font, table: Thisc[], x: number, y: number, color: number, showLevel: boolean,
): void {
  for (let i = 0; i < MAX_SCORES; i++) {
    const t = table[i]
    const ry = y + 11 * i
    textprintf(bmp, font, x, ry, color, t.name)
    if (showLevel) textprintfRight(bmp, font, x + 80, ry, color, `${t.level}`)
    textprintfRight(bmp, font, x + 140, ry, color, `${t.score}`)
  }
}
