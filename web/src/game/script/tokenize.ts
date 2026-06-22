// Script line tokenizer (token.c). Splits a single line into tokens on
// spaces/tabs; a "quoted token" keeps its inner spaces (used for speech rows).
// The line is fed without its terminator, so we do NOT replicate the original's
// trailing-char chop (which only removed the line terminator byte).
export function tokenize(line: string): string[] {
  const out: string[] = []
  let i = 0
  const n = line.length
  while (i < n) {
    while (i < n && (line[i] === ' ' || line[i] === '\t')) i++
    if (i >= n) break
    let a: number, b: number
    if (line[i] === '"') {
      i++
      a = i
      while (i < n && line[i] !== '"') i++
      b = i
      i++ // skip closing quote
    } else {
      a = i
      while (i < n && line[i] !== ' ' && line[i] !== '\t') i++
      b = i
    }
    out.push(line.slice(a, b))
  }
  return out
}
