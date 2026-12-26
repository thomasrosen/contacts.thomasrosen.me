import file from './texts.json' with { type: 'json' }

/*
 * Which language the app is in and how it writes dates. Both are read once, while the app starts: every
 * text is there from the first moment, also those of modules that are only read once. Changing one of them
 * loads the page again.
 *
 * What counts, in this order:
 *   language: chosen in the settings, the languages of the person who uses the app, those of the browser, English
 *   dates:    chosen in the settings, the country the person lives in, that of the browser, that of the
 *             app's language, German
 */

/** The languages the app is translated into, as in texts.json. A new one only has to be added there. */
export const LOCALES: readonly string[] = file.locales
/** The language of the names stored in the address book before the app knew more than one. */
export const FIRST_LOCALE = 'de-DE'
const FALLBACK = 'en-GB'

/** Languages with a code of their own that are close to another one: whoever speaks one of them can read it. */
export const PARENT: Record<string, string> = {
  ...Object.fromEntries(['gsw', 'bar', 'ksh', 'nds', 'sxu', 'pfl', 'swg', 'sli', 'vmf', 'wae'].map((t) => [t, 'de'])),
  ...Object.fromEntries(['arz', 'ary', 'arq', 'apc', 'afb'].map((t) => [t, 'ar'])),
  ...Object.fromEntries(['yue', 'nan', 'hak', 'wuu'].map((t) => [t, 'zh'])),
  ...Object.fromEntries(['scn', 'nap', 'vec', 'lij', 'lmo', 'pms'].map((t) => [t, 'it'])),
  ext: 'es',
  ckb: 'ku',
  kmr: 'ku',
}

/** "de" of "de-AT" */
export const baseOf = (tag: string) => tag.split('-')[0].toLowerCase()
const parentOf = (tag: string) => PARENT[baseOf(tag)] ?? baseOf(tag)

/** The one of `have` that fits best for somebody who reads `want`: the same, the same language, a close one. */
export function closest(want: string, have: readonly string[]): string | undefined {
  const w = want.toLowerCase()
  return have.find((h) => h.toLowerCase() === w) ?? have.find((h) => baseOf(h) === baseOf(w)) ?? have.find((h) => parentOf(h) === parentOf(w))
}
/** The best of `have` for a list of languages, the most important first. */
export function bestOf(wants: readonly string[], have: readonly string[]): string | undefined {
  for (const w of wants) {
    const hit = closest(w, have)
    if (hit) return hit
  }
  return undefined
}

export type DateStyle = 'de-DE' | 'en-GB' | 'iso'
/** The ways to write a date: one for each language, and ISO 8601. */
export const DATE_STYLES: readonly DateStyle[] = ['de-DE', 'en-GB', 'iso']

/** Countries that write 24.12.2026, and those that write 24/12/2026. Others say nothing. */
const DOTS = new Set('DE AT CH LI LU PL CZ SK NO FI IS EE LV RU UA BY RO BG RS HR SI BA ME MK TR GE AM AZ KZ'.split(' '))
const SLASHES = new Set('GB IE AU NZ IN FR ES IT PT BE GR CY MT BR MX AR CL CO PE UY EC BO PY VE MA DZ TN EG NG KE GH UG TZ SG MY ID VN TH PK BD LK IL AE SA QA KW'.split(' '))
export const styleOfCountry = (country: string | undefined): DateStyle | undefined => {
  const c = (country ?? '').toUpperCase()
  return DOTS.has(c) ? 'de-DE' : SLASHES.has(c) ? 'en-GB' : undefined
}
const regionOf = (tag: string) => /^[a-z]{2,3}(?:-[a-z]{4})?-([a-z]{2})\b/i.exec(tag)?.[1]

/** Kept on this device. `person`: what the address book says about who uses the app. */
const KEY = { locale: 'language', dates: 'dateStyle', person: 'languageOfPerson' }
export type OfPerson = { languages: string[]; country: string }

/** The server and the workers read this file too; they have no page. */
const web = globalThis as { document?: { documentElement: { lang: string } }; location?: { reload(): void }; name?: unknown }
const page = !!web.document
const read = (key: string) => {
  try {
    return (page && localStorage.getItem(key)) || ''
  } catch {
    return ''
  }
}
function ofPerson(): OfPerson {
  try {
    const p = JSON.parse(read(KEY.person) || '{}') as Partial<OfPerson>
    return { languages: Array.isArray(p.languages) ? p.languages.map(String) : [], country: String(p.country ?? '') }
  } catch {
    return { languages: [], country: '' }
  }
}

/** What was chosen by hand; '' is automatic. */
export const chosenLocale = () => LOCALES.find((l) => l === read(KEY.locale)) ?? ''
export const chosenDates = () => DATE_STYLES.find((s) => s === read(KEY.dates)) ?? ''

const ofBrowser = () => (page ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : []).filter(Boolean)

/** What automatic means here and now. */
export const autoLocale = (person = ofPerson()) => bestOf(person.languages, LOCALES) ?? bestOf(ofBrowser(), LOCALES) ?? FALLBACK
export const autoDates = (language: string, person = ofPerson()): DateStyle =>
  styleOfCountry(person.country) ?? ofBrowser().map((l) => styleOfCountry(regionOf(l))).find(Boolean) ?? DATE_STYLES.find((s) => s === language) ?? styleOfCountry(regionOf(language)) ?? 'de-DE'

/** A worker of the page is told in its name; the server and the tests stay with the first language. */
const told = !page && typeof web.name === 'string' ? web.name : ''

/** The language of the app. */
export const locale: string = page ? chosenLocale() || autoLocale() : (LOCALES.find((l) => l === told) ?? FIRST_LOCALE)
/** How dates are written. */
export const dateStyle: DateStyle = page ? chosenDates() || autoDates(locale) : (DATE_STYLES.find((s) => s === locale) ?? 'de-DE')
if (web.document) web.document.documentElement.lang = locale

function write(key: string, value: string) {
  if (value) localStorage.setItem(key, value)
  else localStorage.removeItem(key)
}
/** Keeps a choice ('' for automatic) and shows the app that way. */
export function chooseLocale(value: string) {
  write(KEY.locale, value)
  if ((chosenLocale() || autoLocale()) !== locale || (chosenDates() || autoDates(chosenLocale() || autoLocale())) !== dateStyle) web.location?.reload()
}
export function chooseDates(value: string) {
  write(KEY.dates, value)
  if ((value || autoDates(locale)) !== dateStyle) web.location?.reload()
}
/** Notes what the address book says about who uses the app; true when the app looks different with it. */
export function notePerson(person: OfPerson): boolean {
  const next = JSON.stringify(person)
  if (read(KEY.person) === next) return false
  try {
    localStorage.setItem(KEY.person, next)
  } catch {
    return false
  }
  const language = chosenLocale() || autoLocale()
  return language !== locale || (chosenDates() || autoDates(language)) !== dateStyle
}
