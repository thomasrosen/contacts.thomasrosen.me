import { locale, LOCALES, TEXTS, type Key } from '../i18n'
import { baseOf } from '../i18n/locale'
import { fold } from './text'

/*
 * The words the search understands: in the language of the app, in English and in German, all at once. More
 * would get in each other's way ("a" is "and" in Czech and "to" in Spanish). They stand in texts.json as
 * "searchWords.…", each with the ways to say it, separated by commas. A new language only has to add its own.
 */

/** The languages that are understood, that of the app first. */
export const SPOKEN = [locale, ...LOCALES.filter((l) => l !== locale && ['en', 'de'].includes(baseOf(l)))]
/** Where words lose their end before a vowel: "l'été", "d'Anna", "dell'anno" are two words each. */
const SHORTENED = { fr: /^(?:l|d|qu|jusqu|j|n|s|c|m|t)'(?=\p{L})/iu, it: /^(?:l|un|d|dell|all|nell|dall|sull|quest|quell|c)'(?=\p{L})/iu }[baseOf(locale)]
/** How many letters of a word stand before such an end, with the apostrophe; 0: it is one word. */
export const shortened = (word: string) => SHORTENED?.exec(word.replace('’', "'"))?.[0].length ?? 0
/** The words of a way to say something, as the search takes a text apart. */
const wordsOf = (way: string) => way.replace(/’/g, "'").split(' ').flatMap((x) => (shortened(x) ? [x.slice(0, shortened(x)), x.slice(shortened(x))] : [x]))

/** What a word can stand for: "with", "kind-photo", "last" … */
const said = new Map<string, Map<string, string[][]>>()
const NUMBERS: string[][] = []
const waysOf = (text: string) => text.split(',').map((x) => fold(x.trim())).filter((x) => /[\p{L}\p{N}]/u.test(x))
/** What the language of the app says is never something else because of English or German. */
const mine = new Set<string>()
if (!['en', 'de'].includes(baseOf(locale))) for (const [key, texts] of Object.entries(TEXTS)) if (key.startsWith('searchWords.')) for (const way of waysOf(String(texts[locale] ?? ''))) mine.add(way)
for (const [key, texts] of Object.entries(TEXTS)) {
  if (!key.startsWith('searchWords.')) continue
  const what = key.slice('searchWords.'.length), byFirst = new Map<string, string[][]>()
  for (const l of SPOKEN) {
    const ways = waysOf(String(texts[l] ?? ''))
    if (what === 'numbers') NUMBERS.push(ways)
    for (const way of ways) {
      if (l !== locale && mine.has(way)) continue
      const words = wordsOf(way)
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
