import type * as Y from 'yjs'
import { countryName, partsOf, type AddressParts } from './address'
import { KIND, type YProp } from './schema'
import { languageLabel, LEVEL_FIELD } from './languages'
import { collator, displayName, liveThings, propsOf, propValue, val } from './ops'

/*
 * Numbers for the statistics view besides computeStats (stats.ts): where people lived, birthdays
 * and first names by generation. Every count keeps the ids of the people behind it, so the view
 * can list them and open each one.
 */

export type Bucket = { key: string; label: string; ids: string[] }
export type PlaceBucket = Bucket & { parts: AddressParts }
export type LanguageBucket = Bucket & { tag: string; custom: string; native: string[] }

/**
 * Generations as the Pew Research Center defines them (Greatest to Gen Z, 2019). Pew names no
 * end for Gen Alpha; 2013–2024 is the common reading (McCrindle and others start Gen Beta 2025).
 */
export const GENERATIONS = [
  { key: 'greatest', label: 'Greatest Generation', from: 1901, to: 1927 },
  { key: 'silent', label: 'Silent Generation', from: 1928, to: 1945 },
  { key: 'boomer', label: 'Babyboomer', from: 1946, to: 1964 },
  { key: 'x', label: 'Generation X', from: 1965, to: 1980 },
  { key: 'millennial', label: 'Millennials (Gen Y)', from: 1981, to: 1996 },
  { key: 'z', label: 'Generation Z', from: 1997, to: 2012 },
  { key: 'alpha', label: 'Generation Alpha', from: 2013, to: 2024 },
  { key: 'beta', label: 'Generation Beta', from: 2025, to: 2039 },
] as const

export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
/** Monday first, as calendars in Germany do. */
export const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']

/** A birthday as stored ("1990-05-12", or "--05-12" without year) → its parts, or null. */
export function parseBirthday(v: string): { y?: number; m: number; d: number } | null {
  const full = v.match(/^(\d{4})-?(\d{2})-?(\d{2})/)
  if (full) {
    const [y, m, d] = [+full[1], +full[2], +full[3]]
    // 1604 is Apple's marker for „year left out“
    return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? { y: y > 1800 && y !== 1604 ? y : undefined, m, d } : null
  }
  const noYear = v.match(/^--(\d{2})-?(\d{2})$/)
  if (noYear) {
    const [m, d] = [+noYear[1], +noYear[2]]
    return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? { m, d } : null
  }
  return null
}

/** Monday = 0 … Sunday = 6 */
const weekdayOf = (y: number, m: number, d: number) => (new Date(y, m - 1, d).getDay() + 6) % 7

/** Addresses that are not a home (work) do not count as a place someone lived. */
const isWork = (p: YProp) => /work|arbeit|büro|office/i.test(String(p.get('label') ?? ''))

function sortBuckets<T extends Bucket>(m: Map<string, T>) {
  return [...m.values()].sort((a, b) => b.ids.length - a.ids.length || collator.compare(a.label, b.label))
}

/** ids: only these people (see scopeOf in stats.ts); left out: everyone */
export function computeDashboard(doc: Y.Doc, ids?: Set<string>, today = new Date()) {
  const persons = liveThings(doc, KIND.person).filter(([id]) => !ids || ids.has(id))
  const byId = new Map(persons)
  const names = new Map<string, string>()
  const name = (id: string) => {
    let n = names.get(id)
    if (n === undefined) names.set(id, (n = displayName(byId.get(id))))
    return n
  }

  // ---------------------------------------------------------------- places
  const cities = new Map<string, PlaceBucket>()
  const countries = new Map<string, PlaceBucket>()
  const add = (m: Map<string, PlaceBucket>, key: string, label: string, parts: AddressParts, id: string) => {
    const b = m.get(key) ?? { key, label, parts, ids: [] }
    if (!b.ids.includes(id)) b.ids.push(id)
    m.set(key, b)
  }
  let withPlace = 0
  for (const [id, t] of persons) {
    let any = false
    for (const [, p] of propsOf(t, 'adr')) {
      if (isWork(p)) continue
      const a = partsOf(p)
      let town = a.locality?.trim() ?? ''
      // old addresses that are only text: the last part without the postcode
      if (!town && !a.country) {
        const text = propValue(p).trim()
        if (text.includes(',')) town = text.split(',').pop()!.replace(/\b\d{4,5}\b/g, '').trim()
      }
      if (town) {
        add(cities, `${town.toLowerCase()}|${a.country ?? ''}`, town, { locality: town, ...(a.country ? { country: a.country } : {}) }, id)
        any = true
      }
      if (a.country) {
        add(countries, a.country, countryName(a.country), { country: a.country }, id)
        any = true
      }
    }
    if (any) withPlace++
  }

  // ---------------------------------------------------------------- birthdays
  const thisYear = today.getFullYear()
  const months: Bucket[] = MONTHS.map((label, i) => ({ key: String(i), label, ids: [] }))
  const weekdaysNow: Bucket[] = WEEKDAYS.map((label, i) => ({ key: String(i), label, ids: [] }))
  const weekdaysBorn: Bucket[] = WEEKDAYS.map((label, i) => ({ key: String(i), label, ids: [] }))
  const years = new Map<number, string[]>()
  const born: { id: string; y?: number; m: number; d: number }[] = []
  for (const [id, t] of persons) {
    const p = propsOf(t, 'date').find(([, p]) => String(p.get('label') ?? '').toLowerCase() === 'geburtstag' && propValue(p).trim())
    const b = p && parseBirthday(propValue(p[1]).trim())
    if (!b) continue
    born.push({ id, ...b })
    months[b.m - 1].ids.push(id)
    weekdaysNow[weekdayOf(thisYear, b.m, b.d)].ids.push(id)
    if (b.y) {
      weekdaysBorn[weekdayOf(b.y, b.m, b.d)].ids.push(id)
      years.set(b.y, [...(years.get(b.y) ?? []), id])
    }
  }
  const byName = (a: string, b: string) => collator.compare(name(a), name(b))
  for (const list of [...months, ...weekdaysNow, ...weekdaysBorn]) list.ids.sort(byName)

  const yearKeys = [...years.keys()].sort((a, b) => a - b)
  const birthYears: Bucket[] = []
  if (yearKeys.length)
    for (let y = yearKeys[0]; y <= yearKeys[yearKeys.length - 1]; y++)
      birthYears.push({ key: String(y), label: String(y), ids: (years.get(y) ?? []).sort(byName) })

  // ages (only with a known year) and the next birthdays
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const ageOf = (b: { y?: number; m: number; d: number }) => {
    if (!b.y) return undefined
    const had = today.getMonth() + 1 > b.m || (today.getMonth() + 1 === b.m && today.getDate() >= b.d)
    return thisYear - b.y - (had ? 0 : 1)
  }
  const ages = born.map(ageOf).filter((a): a is number => a !== undefined && a >= 0 && a < 130)
  const avgAge = ages.length ? ages.reduce((a, b) => a + b, 0) / ages.length : 0
  const upcoming = born
    .map((b) => {
      let next = new Date(thisYear, b.m - 1, b.d)
      if (next < startOfToday) next = new Date(thisYear + 1, b.m - 1, b.d)
      const days = Math.round((next.getTime() - startOfToday.getTime()) / 86_400_000)
      return { id: b.id, name: name(b.id), date: next, days, turns: b.y ? next.getFullYear() - b.y : undefined }
    })
    .sort((a, b) => a.days - b.days || collator.compare(a.name, b.name))

  // ---------------------------------------------------------------- first names by generation
  const generations = GENERATIONS.map((g) => {
    const people = born.filter((b) => b.y && b.y >= g.from && b.y <= g.to)
    const firsts = new Map<string, Bucket>()
    for (const b of people) {
      const first = val(byId.get(b.id), 'givenName').trim().split(/[\s-]+/)[0]
      if (!first) continue
      const key = first.toLowerCase()
      const n = firsts.get(key) ?? { key, label: first, ids: [] }
      n.ids.push(b.id)
      firsts.set(key, n)
    }
    return { ...g, count: people.length, names: sortBuckets(firsts) }
  }).filter((g) => g.count > 0)

  // all first names, whatever the year (for people without a birthday too)
  const allNames = new Map<string, Bucket>()
  for (const [id, t] of persons) {
    const first = val(t, 'givenName').trim().split(/[\s-]+/)[0]
    if (!first) continue
    const key = first.toLowerCase()
    const n = allNames.get(key) ?? { key, label: first, ids: [] }
    n.ids.push(id)
    allNames.set(key, n)
  }

  // ---------------------------------------------------------------- languages
  // every person once per language (several levels are one language); native ones apart
  const languages = new Map<string, LanguageBucket>()
  const perPerson: number[] = []
  let withLanguage = 0
  for (const [id, t] of persons) {
    const mine = new Set<string>()
    for (const [, p] of propsOf(t, 'lang')) {
      const tag = propValue(p).trim()
      if (!tag) continue
      const custom = String(p.get('label') ?? '').trim()
      const key = `${tag.toLowerCase()}|${custom}`
      const b = languages.get(key) ?? { key, label: languageLabel(tag, custom), tag, custom, ids: [], native: [] }
      if (!b.ids.includes(id)) b.ids.push(id)
      if (p.get(LEVEL_FIELD) === 'native' && !b.native.includes(id)) b.native.push(id)
      languages.set(key, b)
      mine.add(key)
    }
    if (mine.size) withLanguage++
    perPerson[mine.size] = (perPerson[mine.size] ?? 0) + 1
  }
  const languageCounts: Bucket[] = []
  for (let n = 1; n < perPerson.length; n++) languageCounts.push({ key: String(n), label: String(n), ids: persons.filter(([, t]) => new Set(propsOf(t, 'lang').map(([, p]) => `${propValue(p).trim().toLowerCase()}|${String(p.get('label') ?? '').trim()}`).filter((k) => !k.startsWith('|'))).size === n).map(([id]) => id) })

  return {
    persons: persons.length,
    languages: sortBuckets(languages),
    languageCounts,
    withLanguage,
    cities: sortBuckets(cities),
    countries: sortBuckets(countries),
    withPlace,
    birthdays: born.length,
    withYear: ages.length,
    months,
    weekdaysNow,
    weekdaysBorn,
    thisYear,
    birthYears,
    avgAge,
    upcoming,
    generations,
    firstNames: sortBuckets(allNames),
  }
}

export type Dashboard = ReturnType<typeof computeDashboard>
