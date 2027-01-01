/*
 * The bar of letters at the right of a long list (LetterIndex.tsx), like the section index of iOS.
 */

/** The letters names begin with that are in the order of the alphabet (or the other way round), and where each comes first. Accents do not count, all other signs are one; without a name there is none. */
export function lettersOf(names: (string | undefined)[]): { letter: string; at: number }[] {
  const seen = new Map<string, number>()
  names.forEach((name, at) => {
    if (!name) return
    const c = name.trimStart().normalize('NFD').charAt(0).toUpperCase(), letter = /[A-Z]/.test(c) ? c : '#'
    if (!seen.has(letter)) seen.set(letter, at)
  })
  return [...seen].map(([letter, at]) => ({ letter, at }))
}

/** A label above some of a list: a letter, or `wide` words; `at`: the first one below it. */
export type Mark = { label: string; at: number; wide?: boolean }
/** The labels above things that are sorted by what they say: one wherever it changes. */
export const marksOf = (labels: string[]): Mark[] => labels.flatMap((label, at) => (at && labels[at - 1] === label ? [] : [{ label, at, wide: true }]))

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
