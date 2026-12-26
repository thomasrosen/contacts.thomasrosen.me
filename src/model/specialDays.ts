/*
 * Special days for the list of events: birthdays, anniversaries, days of death, foundings and the
 * other dates noted on people and organisations (props `date`, see dates.ts), and since when couples
 * are together (the beginning of their connection). They are derived, nothing is stored for them.
 *
 * - Days that come round every year appear twice: the last time and the next time. Only those of
 *   which day and month are known. The calendar asks for them year by year instead (specialDaysOf).
 * - Those of a person only while they live, those of a couple while one of the two lives and they
 *   haven't separated. Only the day of death goes on.
 * - All others ("Umbenannt", own labels) appear once, when they were.
 */
import { wordText } from './words'
import { ordinal, tr } from '../i18n'
import type * as Y from 'yjs'
import { addDays, monthOf, wordSearch, type Dated } from './events'
import { dateLabel, firstDay } from './dates'
import { datingName } from './kinship'
import { categoryOf, dateVal, dateWithLabel, displayName, getThing, kindOf, linkApprox, liveLinks, liveThings, memoDoc, pairKey, propsOf, propValue, VISIBLE_KEYS, type Link } from './ops'
import { EXACT, parseApprox, parseDateParts, type Approx } from './period'
import { KIND, type YThing } from './schema'

export type DayKind = 'birthday' | 'anniversary' | 'death' | 'other'
/** `who`: whose day it is (a couple: both); `what`: "36. Geburtstag" */
export type SpecialDay = Dated & { id: string; kind: DayKind; who: string[]; title: string; what: string }

/** What the list can show; each can be switched off. */
export type ListKind = 'event' | DayKind | 'fact'
export const LIST_KINDS: { id: ListKind; label: string }[] = [
  { id: 'event', label: tr('common.events') },
  { id: 'birthday', label: tr('days.birthdays') },
  { id: 'anniversary', label: tr('days.anniversaries') },
  { id: 'death', label: tr('days.deaths') },
  { id: 'other', label: tr('days.others') },
  { id: 'fact', label: tr('common.facts') },
]

/** Days that come round every year: how they are called then, and (`first`) on the day itself. */
const YEARLY: Record<string, { kind: DayKind; name: string; first?: string; uncounted?: boolean; /** a year noted with it says nothing */ yearless?: boolean }> = {
  geburtstag: { kind: 'birthday', name: 'Geburtstag', first: 'Geburt' },
  hochzeitstag: { kind: 'anniversary', name: 'Hochzeitstag', first: 'Hochzeit' },
  jahrestag: { kind: 'anniversary', name: 'Jahrestag' },
  namenstag: { kind: 'other', name: 'Namenstag', yearless: true },
  todestag: { kind: 'death', name: 'Todestag' },
  gegründet: { kind: 'other', name: 'Gründungstag', first: 'Gründung' },
  jubiläum: { kind: 'other', name: 'Jubiläum', uncounted: true },
}
/** "36. Geburtstag" as it is shown ("36th Birthday"). */
export function dayText(doc: Y.Doc, what: string): string {
  const [, n, name] = /^(\d+)\. (.+)$/.exec(what) ?? []
  return n ? `${ordinal(Number(n))} ${wordText(doc, name)}` : wordText(doc, what)
}
/** 1604 is Apple's marker for "year left out" */
const NO_YEAR = 1604
/** Without a year of birth: how long before today (or their death) someone can have lived. */
const LONG_LIFE = 100
const MARRIED = /heirat|\behe|gatt(e|in)/i

const pad = (n: number) => String(n).padStart(2, '0')
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** That day in year `y`; the 29th of February is the 1st of March in other years. */
const dayIn = (y: number, m: number, d: number) => addDays(`${y}-${pad(m)}-01`, d - 1)

/** Day and month are certain; the year may be inexact (then nothing is counted). */
const dayKnown = (a: Approx) => a.later % 12 === 0 && a.earlier % 12 === 0

/** Which days are asked for: those of the years, as far as `ok`. */
type Wanted = { years: number[]; ok: (start: string) => boolean; /** dates that don't come round */ once: (year: number) => boolean }
/** The last and the next time, seen from `today`. */
function aroundNow(today: string): Wanted {
  const now = Number(today.slice(0, 4)), from = `${now - 1}${today.slice(4)}`, to = `${now + 1}${today.slice(4)}`
  return { years: [now - 1, now, now + 1], ok: (start) => start > from && start <= to, once: () => true }
}

/** From when to when a day comes round: `from` a day (counts for days without a year), `until` also "2023"; '' = open */
type Span = { from: string; until: string }

/** When a day comes round within `span`. */
function rounds(value: string, approx: Approx, { from, until }: Span, { years, ok }: Wanted): { start: string; years?: number }[] {
  const { y, m, d } = parseDateParts(value)
  const since = y && y !== NO_YEAR ? y : undefined
  // without a year there is no ≈ (it can't be seen or changed then)
  if (!m || !d || (since && !dayKnown(approx))) return []
  return years
    .map((year) => ({ start: dayIn(year, m, d), years: since && year - since }))
    .filter(({ start }) => ok(start) && (since ? start >= dayIn(since, m, d) : start >= from) && (!until || start.slice(0, until.length) <= until))
    .map(({ start, years }) => ({ start, years: approx.later || approx.earlier ? undefined : years }))
}

/** In order of when they are over: "2020" after "2020-05", '0' first. */
const byEnd = (a: string, b: string) => (`${a}~` < `${b}~` ? -1 : 1)
const earliest = (dates: string[]) => dates.filter(Boolean).sort(byEnd)[0] ?? ''

/** When someone died or an organisation was dissolved; '0' when only that is '' while they are there. */
function overSince(t: YThing | undefined): string {
  const ends = ['Todestag', 'Aufgelöst'].map((label) => {
    const p = dateWithLabel(t, label)?.[1], value = p ? propValue(p).trim() : '', { y } = parseDateParts(value)
    return value && (y && y !== NO_YEAR ? value : '0')
  })
  return earliest(ends)
}

/** From when to when a person lives or an organisation exists. */
function lifeOf(t: YThing | undefined): Span {
  const until = overSince(t)
  for (const label of ['Geburtstag', 'Gegründet']) {
    const p = dateWithLabel(t, label)?.[1], value = p ? propValue(p).trim() : ''
    const from = parseDateParts(value).y !== NO_YEAR && firstDay(value, parseApprox(String(p?.get('approx') ?? '')))
    if (from) return { from, until }
  }
  if (!t || kindOf(t) !== KIND.person) return { from: '', until }
  return { from: `${(Number(until.slice(0, 4)) || new Date().getFullYear()) - LONG_LIFE}-01-01`, until }
}

/** From when to when a couple has its days: while one of them lives and they haven't separated. */
function coupleSpan(doc: Y.Doc, l: Link): Span {
  const [a, b] = [l.from, l.to].map((id) => lifeOf(getThing(doc, id)))
  const end = dateVal(l.t, 'end').trim()
  // a connection that ends with a death is no separation
  const byDeath = [a.until, b.until].some((over) => {
    const n = Math.min(over.length, end.length)
    return over.length > 1 && end.slice(0, n) >= over.slice(0, n)
  })
  const lastDeath = a.until && b.until && [a.until, b.until].sort(byEnd)[1]
  return { from: a.from > b.from ? a.from : b.from, until: earliest([byDeath ? '' : end, lastDeath]) }
}

function compute(doc: Y.Doc, wanted: Wanted): SpecialDay[] {
  const out: SpecialDay[] = [], couplesDone = new Set<string>()
  const add = (id: string, kind: DayKind, who: string[], what: string, start: string, startApprox = '') =>
    out.push({ id: `${id}:${start}`, kind, who, title: who.map((w) => displayName(getThing(doc, w))).join(' & '), what, start, startApprox, end: '', endApprox: '' })
  const addYearly = (id: string, key: string, who: string[], value: string, approx: Approx, span: Span) => {
    const { kind, name, first = name, uncounted } = YEARLY[key]
    for (const { start, years } of rounds(value, approx, span, wanted)) add(id, kind, who, years === 0 ? first : years && !uncounted ? `${years}. ${name}` : name, start)
  }

  const couples = new Map<string, Link[]>()
  for (const l of liveLinks(doc)) {
    const c = categoryOf(doc, l.category)
    if (c.type !== 'couple' || datingName(c.name)) continue
    for (const id of [l.from, l.to]) couples.set(id, [...(couples.get(id) ?? []), l])
  }
  const anniversaries = (t: YThing | undefined) => propsOf(t, 'date').filter(([, p]) => YEARLY[String(p.get('label') ?? '').trim().toLowerCase()]?.kind === 'anniversary').map(([, p]) => propValue(p).trim())

  for (const kind of [KIND.person, KIND.org])
    for (const [id, t] of liveThings(doc, kind)) {
      const life = lifeOf(t), seen = new Set<string>()
      for (const [propId, p] of propsOf(t, 'date')) {
        const value = propValue(p).trim(), label = dateLabel(String(p.get('label') ?? '')), key = label.toLowerCase()
        const { y, m, d } = parseDateParts(value), stored = String(p.get('approx') ?? '')
        // noted twice, e.g. after merging two contacts
        if ((!y && !m) || seen.has(`${key}|${value}`)) continue
        seen.add(`${key}|${value}`)
        const yearly = YEARLY[key]
        if (yearly?.kind === 'anniversary') {
          // noted on both, or also on their connection: one day of the two
          const l = couples.get(id)?.find((l) => dateVal(l.t, 'start').trim() === value || anniversaries(getThing(doc, l.from === id ? l.to : l.from)).includes(value))
          const pair = l && `${pairKey(l.from, l.to)}|${value}`
          if (pair && couplesDone.has(pair)) continue
          if (pair) couplesDone.add(pair)
          addYearly(propId, key, l ? [l.from, l.to] : [id], value, parseApprox(stored), l ? coupleSpan(doc, l) : life)
        } else if (yearly?.yearless) addYearly(propId, key, [id], m && d ? `--${pad(m)}-${pad(d)}` : '', EXACT, life)
        else if (yearly) addYearly(propId, key, [id], value, parseApprox(stored, yearly.kind === 'death' ? -1 : 1), yearly.kind === 'death' ? { from: '', until: '' } : life)
        else if (y && y !== NO_YEAR) {
          if (wanted.once(y)) add(propId, 'other', [id], label || 'Datum', value, stored)
        }
        // without a year it can only be one that comes round
        else if (m && d) for (const { start } of rounds(value, EXACT, life, wanted)) add(propId, 'other', [id], label || 'Datum', start)
      }
    }

  for (const l of new Set([...couples.values()].flat())) {
    const value = dateVal(l.t, 'start').trim()
    if (couplesDone.has(`${pairKey(l.from, l.to)}|${value}`)) continue
    addYearly(l.id, MARRIED.test(categoryOf(doc, l.category).name) ? 'hochzeitstag' : 'jahrestag', [l.from, l.to], value, linkApprox(l).start ?? EXACT, coupleSpan(doc, l))
  }
  return out
}

/** The year of the earliest date anybody has; there is nothing before it. */
export const firstYear = (doc: Y.Doc): number =>
  memoDoc(doc, 'firstYear', { keys: VISIBLE_KEYS, links: true }, () => {
    let first = new Date().getFullYear()
    const see = (value: string) => {
      const { y } = parseDateParts(value.trim())
      if (y && y !== NO_YEAR && y < first) first = y
    }
    for (const kind of [KIND.person, KIND.org]) for (const [, t] of liveThings(doc, kind)) for (const [, p] of propsOf(t, 'date')) see(propValue(p))
    for (const l of liveLinks(doc)) see(dateVal(l.t, 'start'))
    return first
  })

/** All special days, in no order. */
export function specialDays(doc: Y.Doc, now = new Date()): SpecialDay[] {
  const today = isoOf(now)
  // kept with its day: another one replaces it
  const kept = memoDoc(doc, 'specialDays', { keys: VISIBLE_KEYS, links: true }, () => ({ today: '', days: [] as SpecialDay[] }))
  if (kept.today !== today) Object.assign(kept, { today, days: compute(doc, aroundNow(today)) })
  return kept.days
}

/** The special days of a whole year, however long ago or far ahead. */
export const specialDaysOf = (doc: Y.Doc, year: number): SpecialDay[] =>
  memoDoc(doc, `specialDays:${year}`, { keys: VISIBLE_KEYS, links: true }, () => compute(doc, { years: [year], ok: () => true, once: (y) => y === year }))

/** Days in which every typed word appears: in the name, what it is, or the month. */
export function searchDays(doc: Y.Doc, days: SpecialDay[], query: string) {
  const found = wordSearch(query)
  return days.filter((day) => found([day.title, dayText(doc, day.what), monthOf(day), ...day.who.flatMap((id) => propsOf(getThing(doc, id), 'nickname').map(([, p]) => propValue(p)))]))
}
