/*
 * How those below the top one lie on a stack, wherever there is one: photos and the grid (Photos.tsx, Documents.tsx,
 * GridRow.tsx), prints and groups on the map (prints.ts, mapThings.ts). Each a bit aside, turned and smaller, as if
 * put there by hand; always the same for the same stack, so nothing jumps when it is drawn anew.
 */

/** 0 to 1, as good as random, but always the same for the same words. */
function chance(words: string): number {
  let n = 2166136261
  for (let i = 0; i < words.length; i++) n = Math.imul(n ^ words.charCodeAt(i), 16777619)
  n = Math.imul(n ^ (n >>> 16), 2246822507)
  n = Math.imul(n ^ (n >>> 13), 3266489909)
  return ((n ^ (n >>> 16)) >>> 0) / 2 ** 32
}

/** `x` and `y` are parts of its own side, `turn` is in degrees. */
export type Lying = { x: number; y: number; turn: number; size: number; opacity: number }

/** `top`: what lies on top; `i`: 0 is right below it, 1 below that one. */
export function lyingUnder(top: string, i: number): Lying {
  const by = (what: string, from: number, to: number) => from + (to - from) * chance(`${top}/${what}`)
  const size = by(`size${i}`, 0.9, 1)
  // the second one looks out roughly on the other side, or nobody would see it
  const side = (by('side', 0, 1) + i * 0.5 + by(`side${i}`, -0.12, 0.12)) * 2 * Math.PI
  // as far as it takes to be seen, also when it is round and smaller
  const far = (1 - size) / 2 + by(`far${i}`, 0.03, 0.07)
  const way = (chance(`${top}/way`) < 0.5) === (i % 2 === 0) ? 1 : -1
  return { x: Math.cos(side) * far, y: Math.sin(side) * far, turn: way * by(`turn${i}`, 3, 10), size, opacity: i ? 0.8 : 0.9 }
}

/** The same for `.is-under` (index.css). */
export function underStyle(top: string, i: number): Record<`--${string}`, string> {
  const { x, y, turn, size, opacity } = lyingUnder(top, i)
  return { '--x': `${(x * 100).toFixed(1)}%`, '--y': `${(y * 100).toFixed(1)}%`, '--turn': `${turn.toFixed(1)}deg`, '--size': size.toFixed(3), '--opacity': String(opacity) }
}
