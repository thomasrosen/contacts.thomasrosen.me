/*
 * The bar of letters at the right of a long list (LetterIndex.tsx), like the section index of iOS.
 */

/** The least a letter needs, in px. */
export const MARK_H = 14

/**
 * What stands in the bar, from top to bottom: the number of a letter, or undefined for a dot. All of
 * them while there is room; else every other mark is a dot for those left out. Always first and last.
 */
export function marksIn(letters: number, height: number): (number | undefined)[] {
  const room = Math.floor(height / MARK_H)
  if (letters <= room) return Array.from({ length: letters }, (_, i) => i)
  const n = room % 2 ? room : room - 1
  if (n < 3) return []
  return Array.from({ length: n }, (_, i) => (i % 2 ? undefined : Math.round((i / (n - 1)) * (letters - 1))))
}

/** The letter at a height in the bar (0 to 1), also one that a dot stands for. Above and below it: the first and the last. */
export function letterAt(at: number, marks: number, letters: number): number {
  const i = Math.round(((at * marks - 0.5) / (marks - 1)) * (letters - 1))
  return Math.min(letters - 1, Math.max(0, i))
}
