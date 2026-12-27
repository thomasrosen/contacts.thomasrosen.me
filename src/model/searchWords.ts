import { TEXTS, type Key } from '../i18n'
import { fold } from './text'

/*
 * The words the search understands, in every language of the app at once: they stand in texts.json as
 * "searchWords.…", each with the ways to say it, separated by commas. A new language only has to add its own.
 */

/** What a word can stand for: "with", "kind-photo", "last" … */
const said = new Map<string, Map<string, string[][]>>()
const NUMBERS: string[][] = []
for (const [key, texts] of Object.entries(TEXTS)) {
  if (!key.startsWith('searchWords.')) continue
  const what = key.slice('searchWords.'.length), byFirst = new Map<string, string[][]>()
  for (const text of Object.values(texts) as string[]) {
    const ways = text.split(',').map((x) => fold(x.trim())).filter((x) => /[\p{L}\p{N}]/u.test(x))
    if (what === 'numbers') NUMBERS.push(ways)
    for (const way of ways) {
      const words = way.split(' ')
      byFirst.set(words[0], [...(byFirst.get(words[0]) ?? []), words].sort((a, b) => b.length - a.length))
    }
  }
  said.set(what, byFirst)
}
export type Says = {
  /** word `i`, folded; '' where there is none */
  w: (i: number) => string
  /** how many words from `i` say this, 0: they don't */
  is: (i: number, what: string) => number
  /** the number at `i`, in digits or as a word */
  count: (i: number) => number
  /** something is measured there: "km", "Jahre" */
  unitAt: (i: number) => boolean
}
export const says = (w: (i: number) => string, to: (i: number) => boolean): Says => {
  const is = (i: number, what: string) => {
    if ((what === 'to' || what === 'until') && to(i)) return 1
    return said.get(what)?.get(w(i))?.find((way) => way.every((x, k) => w(i + k) === x))?.length ?? 0
  }
  return {
    w,
    is,
    count: (i) => (/^\d{1,4}$/.test(w(i)) ? Number(w(i)) : Math.max(0, ...NUMBERS.map((l) => l.indexOf(w(i))))),
    unitAt: (i) => ['km', 'metres', 'minutes', 'hours', 'seconds', 'kb', 'mb', 'gb', 'years-old', 'day', 'week', 'month', 'year', 'clock'].some((u) => is(i, u)),
  }
}
/** What the text just before a name says about it ("Fotos mit "): who, or where; '' when no name has to follow. */
export function awaits(before: string): 'who' | 'where' | '' {
  const words = fold(before.trim()).split(/\s+/)
  const ends = (what: string) => words.some((_, i) => said.get(what)?.get(words[i])?.some((way) => i + way.length === words.length && way.every((x, k) => words[i + k] === x)))
  return ['in', 'around', 'near'].some(ends) && !ends('from') ? 'where' : ['with', 'from', 'made', 'family', 'links'].some(ends) ? 'who' : ''
}
/** Every way to say it, in the first language of `order` first: for suggestions. */
export const waysToSay = (what: string, locale: string): string[] => String(TEXTS[`searchWords.${what}` as Key]?.[locale] ?? '').split(', ')
