import { locale } from '../i18n/locale'

/*
 * The order of names everywhere in the app: A to Z, then what begins with a number or another sign, then what has no
 * name. The same letters stand in the bar at the right of a long list (src/lib/letterIndex.ts).
 */

const rules = new Intl.Collator(locale)
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
/** Those that are no letter with an accent, like Ł and Ø: where they stand in the alphabet. */
const others = new Map<string, string>()

/** The letter a name stands under, accents do not count; '#' for all that begin with something else, '' without a name. */
export function letterOf(name: string): string {
  const c = name.trimStart().charAt(0).normalize('NFD').charAt(0).toUpperCase()
  if (!c || (c >= 'A' && c <= 'Z')) return c
  if (c < '\u0080' || !/\p{Script=Latin}/u.test(c)) return '#'
  let letter = others.get(c)
  if (!letter) others.set(c, (letter = LETTERS.findLast((l) => rules.compare(l, c) <= 0) ?? 'A'))
  return letter
}
/** 0: a letter, 1: a number or another sign, 2: nothing. */
export function signRank(name: string) {
  const letter = letterOf(name)
  return !letter ? 2 : letter === '#' ? 1 : 0
}
/** Sorting names by the rules of the language; much faster than localeCompare for long lists. */
export const collator = { compare: (a: string, b: string) => signRank(a) - signRank(b) || rules.compare(a, b) }
