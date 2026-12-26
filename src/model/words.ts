import type * as Y from 'yjs'
import { known, knownIn, LOCALES, ORDER, stored } from '../i18n'
import { bestOf, FIRST_LOCALE, locale } from '../i18n/locale'
import { getRoots, type Word } from './schema'

/*
 * Names people give in the address book, in more than one language: categories, roles, generations, labels.
 *
 * An entry keeps one name, as always ("ist verheiratet mit"), and everything that compares goes by it. What
 * that name is in other languages belongs to the word, not to the entry (root `words`), so a label that many
 * entries have is translated once. A name nothing is noted for is German, from the time before there were
 * languages, and the app knows the translations of those it came with (`data.` in texts.json).
 */

const keyOf = (name: string) => name.trim().toLowerCase()
const noted = (doc: Y.Doc | null | undefined, name: string): Word | undefined => (doc ? getRoots(doc).words.get(keyOf(name)) : undefined)

/** The language a name is kept in. */
export const mainLanguage = (doc: Y.Doc, name: string) => noted(doc, name)?.lang ?? FIRST_LOCALE

/** A name in every language it is there in, by code; the one that is kept comes first. */
export function textsOf(doc: Y.Doc | null | undefined, name: string): Record<string, string> {
  if (!name.trim()) return {}
  const w = noted(doc, name), lang = w?.lang ?? FIRST_LOCALE
  const own = lang === FIRST_LOCALE ? Object.fromEntries(LOCALES.flatMap((l) => (l === lang ? [] : [[l, knownIn(name, l)]])).filter(([, t]) => t)) : {}
  return { [lang]: name, ...own, ...w?.more }
}

/** A name in the language of the app, else in the one that is closest to it, English, German, any. */
export function wordText(doc: Y.Doc | null | undefined, name: string): string {
  const w = noted(doc, name)
  if (!w) return known(name)
  const texts = textsOf(doc, name)
  return texts[bestOf(ORDER, Object.keys(texts)) ?? ''] ?? name
}

/** The other way round: the name that is kept for what was typed or picked. */
export function nameOfWord(doc: Y.Doc, typed: string): string {
  const key = keyOf(typed), { words } = getRoots(doc)
  if (key && words.size && !words.has(key)) for (const w of words.values()) if (keyOf(wordText(doc, w.text)) === key) return w.text
  return stored(typed)
}

/** Notes that a new name was typed in the language of the app. */
export function noteLanguage(doc: Y.Doc, name: string) {
  if (locale === FIRST_LOCALE || !name.trim() || noted(doc, name) || known(name) !== name || stored(name) !== name) return
  getRoots(doc).words.set(keyOf(name), { text: name.trim(), lang: locale, more: {} })
}

/** Keeps a name in several languages and returns the one that stands for it: that of `main`, if there is one. */
export function setTexts(doc: Y.Doc, texts: Record<string, string>, main: string): string {
  const langs = Object.keys(texts).filter((l) => texts[l].trim())
  const lang = langs.includes(main) ? main : (bestOf([FIRST_LOCALE, ...ORDER], langs) ?? langs[0])
  if (!lang) return ''
  const name = texts[lang].trim(), { words } = getRoots(doc)
  // what the app knows by itself needs no note
  const more = Object.fromEntries(langs.filter((l) => l !== lang && !(lang === FIRST_LOCALE && knownIn(name, l) === texts[l].trim())).map((l) => [l, texts[l].trim()]))
  const before = words.get(keyOf(name)), next: Word = { text: name, lang, more }
  if (lang === FIRST_LOCALE && !Object.keys(more).length) {
    if (before) words.delete(keyOf(name))
  } else if (JSON.stringify(before) !== JSON.stringify(next)) words.set(keyOf(name), next)
  return name
}
