import file from './texts.json' with { type: 'json' }
import { bestOf, FIRST_LOCALE, locale, LOCALES } from './locale'

/*
 * Every text of the app is in texts.json, once per language, under a key that says where it is and what it
 * does ("settings.sign-out"), never what it says. How they are to sound: STYLE.md next to it.
 *
 *   tr('settings.sign-out')              the text
 *   tr('photo.count', { n: 3 })          with {n} filled in; { "one", "other" } is chosen by n
 *   trx('fields.changed-by', { who })    the same with elements in it (rich.ts)
 *   known('Geburtstag')                  a word the app itself put into the address book, which keeps it in
 *                                        German, in the language of the app (keys that begin with "data.")
 */

export { locale, LOCALES } from './locale'

export type Key = keyof typeof file.texts
export type Text = string | ({ other: string } & Partial<Record<Intl.LDMLPluralRule, string>>)
/** By language; a language may be missing, then the next best one is shown. */
export type Texts = Record<string, Text>

export const TEXTS = file.texts as unknown as Record<Key, Texts>

const plural = new Intl.PluralRules(locale), ordinals = new Intl.PluralRules(locale, { type: 'ordinal' })
/** This language first, then English and German, then whatever there is. */
export const ORDER = [locale, ...['en-GB', FIRST_LOCALE, ...LOCALES].filter((l) => l !== locale)]

const words = new Map<Key, Text>()
export function textOf(key: Key): Text {
  let t = words.get(key)
  if (t === undefined) {
    const all = TEXTS[key] ?? {}
    t = all[bestOf(ORDER, Object.keys(all)) ?? ''] ?? key
    words.set(key, t)
  }
  return t
}

type Value = string | number | null | undefined | false
/** The form of a text that goes with a number, which may already be written out ("1.204"). */
export const form = (t: Text, n: unknown, rules = plural) => (typeof t === 'string' ? t : (t[rules.select(typeof n === 'number' ? n : Number(String(n).replace(/\D/g, '')) || 0)] ?? t.other))
/** Numbers are written the way of the language, except years and the like, which come as text. */
export const number = (n: number, digits = 3) => n.toLocaleString(locale, { maximumFractionDigits: digits })

/** "1,29 €"; `short`: without cents, for sums. */
export function money(n: number, currency: string, short = false): string {
  try {
    return n.toLocaleString(locale, { style: 'currency', currency, ...(short ? { maximumFractionDigits: 0 } : {}) })
  } catch {
    // not one there is
    return `${n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`.trim()
  }
}

/** The text for a key, with its gaps filled in. */
export function tr(key: Key, values?: Record<string, Value>): string {
  const t = textOf(key)
  if (!values) return typeof t === 'string' ? t : t.other
  return form(t, values.n).replace(/\{(\w+)\}/g, (_, name: string) => {
    const v = values[name]
    return v === null || v === undefined || v === false ? '' : String(v)
  })
}

/** "3.", "3rd" */
export const ordinal = (n: number) => form(textOf('common.ordinal'), n, ordinals).replace('{n}', String(n))

// ---------------------------------------------------------------- words in the address book

const lower = (s: string) => s.trim().toLowerCase()
/** What a word is about, which is how its keys begin: put into the address book, a holiday, a legal form, family, a language. */
type Words = 'data' | 'holiday' | 'legal' | 'kin' | 'lang'
type Book = { to: Map<string, Key>; from: Map<string, string> }
const books = new Map<Words, Book>()
function book(words: Words): Book {
  let b = books.get(words)
  if (!b) {
    books.set(words, (b = { to: new Map(), from: new Map() }))
    for (const key of Object.keys(TEXTS) as Key[]) {
      const word = key.startsWith(`${words}.`) && TEXTS[key][FIRST_LOCALE]
      if (typeof word !== 'string') continue
      if (!b.to.has(lower(word))) b.to.set(lower(word), key)
      if (!b.from.has(lower(tr(key)))) b.from.set(lower(tr(key)), word)
    }
  }
  return b
}

/** A word the app itself wrote, in the language of the app, for `n` of it; any other stays as it is. */
export function known(word: string, words: Words = 'data', n = 1): string {
  if (locale === FIRST_LOCALE) return word
  const key = book(words).to.get(lower(word))
  return key ? tr(key, { n }) : word
}
/** The same in a certain language; undefined for a word that isn't the app's. */
export function knownIn(word: string, language: string, words: Words = 'data'): string | undefined {
  const key = book(words).to.get(lower(word)), text = key && TEXTS[key][language]
  return text ? form(text, 1) : undefined
}
/** The other way round: what is stored for a word that was picked or typed. */
export function stored(word: string, words: Words = 'data'): string {
  if (locale === FIRST_LOCALE) return word
  const b = book(words)
  return b.to.has(lower(word)) ? word : (b.from.get(lower(word)) ?? word)
}
