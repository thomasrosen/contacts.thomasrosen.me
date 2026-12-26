import file from './texts.json'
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
export type Text = string | { one: string; other: string }
/** By language; a language may be missing, then the next best one is shown. */
export type Texts = Record<string, Text>

export const TEXTS = file.texts as unknown as Record<Key, Texts>

const plural = new Intl.PluralRules(locale)
/** This language first, then English and German, then whatever there is. */
const ORDER = [locale, ...['en-GB', FIRST_LOCALE, ...LOCALES].filter((l) => l !== locale)]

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
export const form = (t: Text, n: unknown) => (typeof t === 'string' ? t : plural.select(Number(String(n).replace(/\D/g, '')) || 0) === 'one' ? t.one : t.other)
/** Numbers are written the way of the language, except years and the like, which come as text. */
export const number = (n: number, digits = 3) => n.toLocaleString(locale, { maximumFractionDigits: digits })

/** The text for a key, with its gaps filled in. */
export function tr(key: Key, values?: Record<string, Value>): string {
  const t = textOf(key)
  if (!values) return typeof t === 'string' ? t : t.other
  return form(t, values.n).replace(/\{(\w+)\}/g, (_, name: string) => {
    const v = values[name]
    return v === null || v === undefined || v === false ? '' : String(v)
  })
}

// ---------------------------------------------------------------- words in the address book

const lower = (s: string) => s.trim().toLowerCase()
const DATA = (Object.keys(TEXTS) as Key[]).filter((k) => k.startsWith('data.'))
const byWord = new Map<string, Key>()
for (const key of DATA) for (const t of [TEXTS[key][FIRST_LOCALE]]) if (typeof t === 'string' && !byWord.has(lower(t))) byWord.set(lower(t), key)

/** A word the app put into the address book, in the language of the app; any other stays as it is. */
export function known(word: string): string {
  const key = byWord.get(lower(word))
  return key ? tr(key) : word
}

let back: Map<string, string> | undefined
/** The other way round: what is stored for a word that was picked or typed. */
export function stored(word: string): string {
  if (locale === FIRST_LOCALE) return word
  back ??= new Map(DATA.map((key) => [lower(tr(key)), TEXTS[key][FIRST_LOCALE] as string]))
  return byWord.has(lower(word)) ? word : (back.get(lower(word)) ?? word)
}
