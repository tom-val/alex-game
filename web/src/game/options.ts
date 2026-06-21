// Persisted options/progress (options.c). Replaces the alex4.sav packfile with
// localStorage. Tracks unlocked levels and per-level 100% (stars/cherries).
export const MAX_LEVELS = 64

export interface Toptions {
  max_levels: number
  cherries: number[]
  stars: number[]
  use_vsync: number
  one_hundred: number
}

export function resetOptions(): Toptions {
  return {
    max_levels: 0,
    cherries: new Array(MAX_LEVELS).fill(0),
    stars: new Array(MAX_LEVELS).fill(0),
    use_vsync: 0,
    one_hundred: 0,
  }
}

const KEY = 'alex4.options'

export function loadOptions(): Toptions {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return resetOptions()
    const o = JSON.parse(raw)
    const def = resetOptions()
    return {
      max_levels: o.max_levels ?? 0,
      cherries: Array.isArray(o.cherries) ? o.cherries : def.cherries,
      stars: Array.isArray(o.stars) ? o.stars : def.stars,
      use_vsync: o.use_vsync ?? 0,
      one_hundred: o.one_hundred ?? 0,
    }
  } catch {
    return resetOptions()
  }
}

export function saveOptions(o: Toptions): void {
  try { localStorage.setItem(KEY, JSON.stringify(o)) } catch { /* ignore */ }
}
