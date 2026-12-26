import { wordText } from './words'
import { known, tr } from '../i18n'
import type * as Y from 'yjs'
import { dateLabel } from './dates'
import { eventOf, splitWhen } from './events'
import { readWhen, whenText } from './factWhen'
import { datingName } from './kinship'
import { categoryOf, dateVal, displayName, getThing, kindOf, liveLinks, liveThings, memoDoc, propsOf, propValue, resolveWho, VISIBLE_KEYS } from './ops'
import { parseDateParts } from './period'
import { KIND } from './schema'
import { fold } from './text'

/*
 * Dates as something words of a fact can mean: the birth of somebody, a wedding, any other date noted on
 * a person, an organisation or a connection, or simply a day or a stretch of time.
 * They are no things of the document, so their id says what it is, like that of a photo (facts.ts):
 * "date:<person>|<which of their dates>", "date:<connection>|start", "date:day|2026-05-01|2026-05-03".
 * So a date that is corrected later is right in the fact too.
 */
const DATE = 'date:', DAY = `${DATE}day|`
export const isDateId = (id: string) => id.startsWith(DATE)
export const isPlainDate = (id: string) => id.startsWith(DAY)
export const plainDate = (start: string, end = '') => `${DAY}${start}|${end && end !== start ? end : ''}`

export type FactDate = {
  id: string
  /** "Geburt", "Hochzeit", "Taufe"; '' for a plain day */
  label: string
  /** the label names the connection itself ("Beginn von …") */
  ofLink?: boolean
  /** whose it is; of a connection both */
  who: string[]
  start: string
  end: string
  /** words it goes by, folded */
  words: string[]
}

/** 1604 is Apple's marker for "year left out" */
const valueOf = (value: string) => value.trim().replace(/^1604-/, '--')

/** Words for the dates everybody has; other dates go by their label. */
const CALLED: Record<string, { label: string; words: string }> = {
  geburtstag: { label: 'Geburt', words: 'geburt geburtstag' },
  hochzeitstag: { label: 'Hochzeit', words: 'hochzeit hochzeitstag heirat trauung' },
  todestag: { label: 'Tod', words: 'tod todestag sterbetag' },
  gegrundet: { label: 'Gründung', words: 'grundung' },
  aufgelost: { label: 'Auflösung', words: 'auflosung' },
}
const MARRIED = /heirat|\behe|gatt(e|in)/i

/** Every date noted on somebody, an organisation or a connection. */
const allDates = (doc: Y.Doc) =>
  memoDoc(doc, 'factDates', { keys: VISIBLE_KEYS, links: true }, () => {
    const byId = new Map<string, FactDate>(), byWho = new Map<string, FactDate[]>(), byDay = new Map<string, FactDate[]>()
    const add = (d: FactDate) => {
      byId.set(d.id, d)
      for (const w of d.who) byWho.set(w, [...(byWho.get(w) ?? []), d])
      byDay.set(d.start, [...(byDay.get(d.start) ?? []), d])
    }
    for (const kind of [KIND.person, KIND.org])
      for (const [id, t] of liveThings(doc, kind))
        for (const [prop, p] of propsOf(t, 'date')) {
          const value = valueOf(propValue(p))
          if (!value) continue
          const own = dateLabel(String(p.get('label') ?? '')) || 'Datum', called = CALLED[fold(own)]
          add({ id: `${DATE}${id}|${prop}`, label: wordText(doc, called?.label ?? own), who: [id], start: value, end: value, words: called ? called.words.split(' ') : [fold(own)] })
        }
    for (const l of liveLinks(doc)) {
      const c = categoryOf(doc, l.category), couple = c.type === 'couple' && !datingName(c.name), married = couple && MARRIED.test(c.name)
      for (const which of ['start', 'end'] as const) {
        const value = valueOf(dateVal(l.t, which))
        if (!value) continue
        const own = which === 'end' ? couple : married
        const label = own ? (which === 'end' ? tr('factDates.split') : known('Hochzeit')) : tr(which === 'end' ? 'factDates.end-of' : 'factDates.start-of', { x: c.label })
        const words = which === 'end' ? (couple ? ['trennung', 'scheidung'] : []) : married ? CALLED.hochzeitstag.words.split(' ') : couple ? ['jahrestag'] : []
        add({ id: `${DATE}${l.id}|${which}`, label, ofLink: !own, who: [l.from, l.to], start: value, end: value, words })
      }
    }
    return { byId, byWho, byDay }
  })

/** What such an id means; undefined: it is gone. */
export function factDate(doc: Y.Doc, id: string): FactDate | undefined {
  if (!isDateId(id)) return undefined
  const [owner, start, end] = id.slice(DATE.length).split('|')
  if (owner === 'day') return { id, label: '', who: [], start, end: end || start, words: [] }
  // two contacts that became one
  return allDates(doc).byId.get(id) ?? allDates(doc).byId.get(`${DATE}${resolveWho(doc, owner)}|${start}`)
}
const ownersOf = (doc: Y.Doc, d: FactDate) => d.who.map((id) => displayName(getThing(doc, id))).join(tr('common.and'))
/** "Geburt von Anna", "3. Mai 2026" */
export const dateName = (doc: Y.Doc, d: FactDate) => (d.label ? tr(d.ofLink ? 'factDates.of-connection' : 'factDates.of', { x: d.label, who: ownersOf(doc, d) }) : whenText(d))
/** The line under the name. */
export const dateSub = (d: FactDate) => (d.label ? whenText(d) : '')

/** The dates somebody has that go by this word. Noted twice (on both, and on what connects them) it is still one. */
function datesCalled(doc: Y.Doc, who: string, word: string): FactDate[] {
  const w = fold(word), all = (allDates(doc).byWho.get(who) ?? []).filter((d) => d.words.includes(w))
  return all.filter((d, i) => all.findIndex((x) => x.start === d.start) === i)
}

type Person = { from: number; to: number; id: string }
export type Occasion = { from: number; to: number; id: string }
/** Words that mean a date of somebody who is named with them: "Geburt von Anna", "Annas Hochzeit", "seine Geburt". `whose`: whom "seine" before a word means. */
export function occasionsIn(doc: Y.Doc, text: string, people: Person[], whose: (at: number) => string): Occasion[] {
  const out: Occasion[] = []
  for (const m of text.matchAll(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}-]{2,}(?![\p{L}\p{N}])/gu)) {
    const from = m.index, to = from + m[0].length
    const who = people.find((p) => p.from > to && /^ (?:von (?:(?:mein|sein|ihr|unser)\p{Ll}* )?)?$/u.test(text.slice(to, p.from)))?.id ?? people.find((p) => p.to < from && /^['’]? $/.test(text.slice(p.to, from)))?.id ?? whose(from)
    const dates = who ? datesCalled(doc, who, m[0]) : []
    if (dates.length === 1) out.push({ from, to, id: dates[0].id })
  }
  return out
}

/** Dates to choose from. Without a search: those of `people`, first what goes by `words`. */
export function findDates(doc: Y.Doc, query: string, people: string[] = [], max = 4): FactDate[] {
  const { byId, byWho } = allDates(doc), words = fold(query).split(/[\s,]+/).filter((w) => w && !['von', 'und', 'der', 'die', 'das'].includes(w))
  if (!words.length) return [...new Set(people.flatMap((p) => byWho.get(p) ?? []))].slice(0, max)
  const out: { d: FactDate; n: number }[] = []
  for (const d of byId.values()) {
    const names = d.who.flatMap((id) => fold(displayName(getThing(doc, id))).split(/\s+/)), called = [...d.words, ...fold(d.label).split(/\s+/)]
    if (!words.every((w) => [...names, ...called].some((n) => n.startsWith(w)))) continue
    // "Anna" means her, not one of her dates: those come last
    out.push({ d, n: (d.who.some((id) => people.includes(id)) ? 2 : 0) + (words.some((w) => called.some((c) => c.startsWith(w))) ? 1 : 0) })
  }
  return out.sort((a, b) => b.n - a.n).slice(0, max).map((x) => x.d)
}

/** The day or time that was typed, if it is nothing but that. */
export function typedDate(query: string, today = new Date()): FactDate | undefined {
  const q = query.trim(), when = q ? readWhen(q, today) : undefined
  if (!when || when.from > 0 || when.to < q.length) return undefined
  const start = when.start ?? when.end!, end = when.end ?? when.start!
  return { id: plainDate(start, end), label: '', who: [], start, end, words: [] }
}

const isDay = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s)
/** What else happened on exactly this day: dates, and events that began on it. */
export function onSameDay(doc: Y.Doc, day: string): string[] {
  if (!isDay(day)) return []
  const events = memoDoc(doc, 'factEventDays', { keys: ['date'] }, () => {
    const out = new Map<string, string[]>()
    for (const [id, t] of liveThings(doc, KIND.event)) {
      const at = splitWhen(eventOf(id, t).start).date
      out.set(at, [...(out.get(at) ?? []), id])
    }
    return out
  })
  return [...(allDates(doc).byDay.get(day) ?? []).map((d) => d.id), ...(events.get(day) ?? [])]
}

const TO = /(?:^|\s)(?:bis|vor)(?:\s+(?:zu[rm]?|de[rmn]|(?:mein|sein|ihr|unser)\p{Ll}*))*\s+(?:\p{L}+s['’]? )?$/iu
const SINCE = /(?:^|\s)(?:seit|ab|nach)(?:\s+(?:de[rmn]|(?:mein|sein|ihr|unser)\p{Ll}*))*\s+(?:\p{L}+s['’]? )?$/iu
/** When a fact is about, by the dates and events that are connected: "bis zur Geburt von Anna" ends then. `by`: whether it was given as a plain date. */
export function whenLinked(doc: Y.Doc, text: string, links: { words: string; at: number; ids: string[] }[]): { start: string; end: string; plain: boolean } | undefined {
  let start = '', end = '', plain = false
  for (const l of links) {
    if (l.ids.length !== 1) continue
    const [id] = l.ids, t = isDateId(id) ? undefined : getThing(doc, id), d = factDate(doc, id)
    const e = t && kindOf(t) === KIND.event ? eventOf(id, t) : undefined
    const a = d?.start ?? splitWhen(e?.start ?? '').date, b = d?.end ?? (splitWhen(e?.end ?? '').date || a)
    if (!a || !parseDateParts(a).y) continue
    const before = l.words ? text.slice(0, l.at) : ''
    if (TO.test(before)) end ||= b
    else if (SINCE.test(before)) start ||= a
    // "Annas Geburtstag" comes round every year
    else if (/tag$/i.test(l.words) && d?.label) continue
    else if (!start && !end) [start, end] = [a, b]
    else continue
    plain ||= isPlainDate(id)
  }
  return start || end ? { start, end, plain } : undefined
}
