/*
 * What was in a year, a month, a week or on a day: photos, events, connections that began or ended,
 * where people moved to and visited, births and other days, and how it was for whoever looks.
 *
 * A date counts as exactly as it is known: "2015" is only in the year, "2015-07" in the year and in July.
 */
import { wordText } from './words'
import { tr } from '../i18n'
import type * as Y from 'yjs'
import { addressText, partsOf } from './address'
import { endOf, eventPeople, splitWhen, startsAt, type EventInfo } from './events'
import { calendarFilter } from './calendarFilter'
import { filterActive, filteredIds, type Filter } from './filter'
import { hasPicture, takenAt, type Media } from './media'
import { filteredMedia, shownOn } from './mediaFilter'
import { eventType } from './ownHolidays'
import { addressTypeOf, categoryOf, dateVal, dateWithLabel, displayName, fixedAddresses, getThing, kindOf, linkLabel, linksOf, liveLinks, liveThings, propsOf, propValue, resolveWho, val, type Link } from './ops'
import { daysInMonth, formatPartialDate, parsePartialDate } from './period'
import { linkedPlace, placeTitle } from './places'
import { KIND, type YProp } from './schema'
import { dayText, specialDaysOf } from './specialDays'
import type { CalendarSpan } from '@/state/ui'

/** From its first to its last day ("2015-07-01"). */
export type Stretch = { span: CalendarSpan; from: string; to: string }

/** 1604 is Apple's marker for "year left out" */
const NO_YEAR = 1604
/** The first and last day a date can mean; null when its year isn't known. */
function range(value: string): [string, string] | null {
  const p = parsePartialDate(splitWhen(value).date)
  if (!p || p.y === NO_YEAR) return null
  const two = (n: number) => String(n).padStart(2, '0'), day = (m: number, d: number) => `${String(p.y).padStart(4, '0')}-${two(m)}-${two(d)}`
  return p.m ? [day(p.m, p.d ?? 1), day(p.m, p.d ?? daysInMonth(p.m, p.y))] : [day(1, 1), day(12, 31)]
}
/** The date lies in it, as far as it is known. */
export function isIn(value: string, { from, to }: Stretch) {
  const r = range(value)
  return !!r && r[0] >= from && r[1] <= to
}
/** It went on in it, at least in part. Without a beginning it isn't known. */
function wasIn(start: string, end: string, { from, to }: Stretch) {
  const s = range(start), e = range(end)
  return !!s && s[0] <= to && (end.trim() ? !!e && e[1] >= from : true)
}
/** Known to the day, or as exactly as asked for. */
const fits = (value: string, span: CalendarSpan) => splitWhen(value).date.length >= { year: 4, month: 7, week: 10, day: 10 }[span]

/** Something that was, with whom it is about. `best`: how much it matters, for when not everything is shown. */
export type Moment = { id: string; at: string; who: string[]; title: string; text: string; best: number; open: 'who' | 'pair' }

const names = (doc: Y.Doc, who: string[]) => who.map((id) => displayName(getThing(doc, id))).join(' & ')
/** "3. Juli", "Juli", '' for the year alone */
const dateIn = (value: string) => {
  const p = parsePartialDate(splitWhen(value).date)
  return p?.m ? formatPartialDate({ m: p.m, d: p.d }) : ''
}

/** Where an address is, as short as possible. */
function townOf(doc: Y.Doc, p: YProp) {
  const place = linkedPlace(doc, p)
  if (place) return placeTitle(place)
  const parts = partsOf(p)
  return parts.locality || parts.region || propValue(p).trim() || addressText('', parts).split('\n')[0]
}

function connections(doc: Y.Doc, user: string, s: Stretch, about: (ids: string[]) => boolean): Moment[] {
  return liveLinks(doc).flatMap((l): Moment[] => {
    if (!about([l.from, l.to])) return []
    // in the order in which it is read; whoever looks is only named when it is about others
    const mine = l.from === user || l.to === user
    const [a, b] = l.dir === 'ba' ? [l.to, l.from] : [l.from, l.to]
    const who = mine ? [l.from === user ? l.to : l.from] : [a, b]
    const c = categoryOf(doc, l.category), what = [linkLabel(c, l, mine ? user : a).text, wordText(doc, val(l.t, 'role').trim())].filter(Boolean).join(', ')
    const start = dateVal(l.t, 'start'), end = dateVal(l.t, 'end')
    const line = (at: string, word: string, key: string): Moment[] =>
      isIn(at, s) ? [{ id: `${l.id}:${key}`, at, who, title: names(doc, who), text: [`${word}${dateIn(at) && s.span !== 'day' ? ` ${dateIn(at)}` : ''}`, what].filter(Boolean).join(' · '), best: (mine ? 10 : 0) + (c.type === 'couple' ? 5 : 0), open: 'pair' }] : []
    return [...line(start, tr('past.since'), 'start'), ...line(end, tr('past.until'), 'end')]
  })
}

function moves(doc: Y.Doc, user: string, s: Stretch, about: (ids: string[]) => boolean): Moment[] {
  // who moved or went together is one line
  const found = new Map<string, Moment>()
  for (const [id, t] of liveThings(doc, KIND.person)) {
    if (!about([id])) continue
    for (const [, p] of fixedAddresses(t)) {
      const at = String(p.get('start') ?? ''), type = addressTypeOf(doc, p.get('label'))
      if (!isIn(at, s) || type === 'wish' || type === 'origin') continue
      const town = townOf(doc, p)
      if (!town) continue
      const visit = type === 'visit', key = `${town}|${at}|${visit}`, known = found.get(key)
      if (known) {
        known.who.push(id)
        known.title = names(doc, known.who)
      } else found.set(key, { id: `adr:${id}:${key}`, at, who: [id], title: displayName(t), text: [visit ? town : `${type === 'work' ? tr('past.works-in') : tr('past.moved-to')} ${town}`, s.span !== 'day' && dateIn(at)].filter(Boolean).join(' · '), best: (id === user ? 10 : 0) + (visit ? 0 : 3), open: 'who' })
    }
  }
  return [...found.values()]
}

const FIRST: Record<string, string> = { geburtstag: tr('common.born'), todestag: tr('common.died'), gegründet: tr('past.founded'), aufgelöst: tr('past.dissolved'), hochzeitstag: tr('past.wedding') }
/** Births, deaths, foundings and other dates of people and organisations; for less than a year also what comes round then. */
function lives(doc: Y.Doc, user: string, s: Stretch, about: (ids: string[]) => boolean): Moment[] {
  const out: Moment[] = [], known = new Set<string>()
  const add = (id: string, at: string, who: string[], what: string) =>
    out.push({ id, at, who, title: names(doc, who), text: [what, s.span !== 'day' && dateIn(at)].filter(Boolean).join(' · '), best: who.includes(user) ? 10 : what === tr('common.born') || what === tr('common.died') ? 5 : 1, open: who.length > 1 ? 'pair' : 'who' })
  for (const y of new Set([s.from.slice(0, 4), s.to.slice(0, 4)]))
    for (const d of specialDaysOf(doc, Number(y))) {
      const counted = /^\d+\. /.test(d.what)
      if (!about(d.who) || !isIn(d.start, s) || (s.span === 'year' && (counted || d.what === 'Geburtstag' || d.what === 'Todestag'))) continue
      known.add(d.id.split(':')[0])
      const what = d.what === 'Geburt' ? tr('common.born') : d.what === 'Gründung' ? tr('past.founded') : dayText(doc, d.what)
      add(d.id, d.start, d.who, what)
    }
  // of which only the year or the month is known
  for (const kind of [KIND.person, KIND.org])
    for (const [id, t] of liveThings(doc, kind)) {
      if (!about([id])) continue
      for (const [propId, p] of propsOf(t, 'date')) {
        const value = propValue(p).trim(), what = FIRST[String(p.get('label') ?? '').trim().toLowerCase()]
        if (what && !known.has(propId) && isIn(value, s)) add(propId, value, [id], what)
      }
    }
  return out
}

/** Order in time, what is known less exactly before. */
const byTime = (a: { at: string }, b: { at: string }) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)

// ---------------------------------------------------------------- photos

const TILES = 8
/** How much a photo shows: people one knows, best oneself. */
const worth = (doc: Y.Doc, m: Media, user: string) => {
  const on = shownOn(doc, m)
  return Math.min(on.length, 4) + (on.includes(user) ? 3 : 0) + (m.props.title ? 1 : 0)
}
const best = (doc: Y.Doc, list: Media[], user: string) => list.reduce<Media | undefined>((a, m) => (!a || worth(doc, m, user) > worth(doc, a, user) ? m : a), undefined)
/** A few of many, from the whole time: the best of each part of it. */
export function pickPhotos(doc: Y.Doc, photos: Media[], user: string, n = TILES): Media[] {
  if (photos.length <= n) return photos
  return Array.from({ length: n }, (_, i) => best(doc, photos.slice(Math.floor((i * photos.length) / n), Math.floor(((i + 1) * photos.length) / n)), user)!)
}

/** All pictures of which the year is known, the oldest first. */
export const datedPhotos = (doc: Y.Doc, filter: Filter, media: Media[]) =>
  filteredMedia(doc, filter, media)
    .filter((m) => hasPicture(m) && /^\d{4}/.test(takenAt(m)))
    .sort((a, b) => (takenAt(a) < takenAt(b) ? -1 : 1))

// ---------------------------------------------------------------- all of it

export type Past = {
  photos: Media[]
  events: EventInfo[]
  connections: Moment[]
  moves: Moment[]
  lives: Moment[]
}

export function lookBack(doc: Y.Doc, user: string, filter: Filter, photos: Media[], s: Stretch): Past {
  const only = filterActive(filter) || filter.query.trim() ? new Set(filteredIds(doc, filter, { map: true })) : null
  const about = (ids: string[]) => !only || ids.some((id) => only.has(id))
  const events = calendarFilter(doc, filter, [])
    .events()
    .filter((e) => eventType(e.t) !== 'holiday')
    .filter((e) => (fits(e.start, s.span) || !e.start) && (e.start ? wasIn(e.start, endOf(e) || e.start, s) : isIn(e.end, s)))
    .sort((a, b) => (startsAt(a) ?? 0) - (startsAt(b) ?? 0))
  return {
    photos: photos.filter((m) => isIn(takenAt(m), s)),
    events,
    connections: connections(doc, user, s, about).sort(byTime),
    moves: moves(doc, user, s, about).sort(byTime),
    lives: lives(doc, user, s, about).sort(byTime),
  }
}

/** Which events come first when there is only room for some: with oneself, with many people, over several days. */
export function eventWorth(doc: Y.Doc, e: EventInfo, user: string) {
  const people = [...eventPeople(doc, e.t, 'host'), ...eventPeople(doc, e.t, 'guest')].map((p) => p.id)
  return (people.includes(user) ? 10 : 0) + Math.min(people.length, 8) + (splitWhen(e.end).date > splitWhen(e.start).date ? 3 : 0)
}
/** The `n` that matter most, still in their order. */
export function most<T>(list: T[], n: number, worthOf: (x: T) => number): T[] {
  if (list.length <= n) return list
  const kept = new Set([...list].sort((a, b) => worthOf(b) - worthOf(a)).slice(0, n))
  return list.filter((x) => kept.has(x))
}

/** Every year of which there is something. */
export function knownYears(doc: Y.Doc, photos: Media[]): Set<number> {
  const out = new Set<number>()
  const add = (value: string) => {
    const r = range(value)
    if (r) out.add(Number(r[0].slice(0, 4)))
  }
  for (const m of photos) add(takenAt(m))
  for (const [, t] of liveThings(doc)) for (const [, p] of propsOf(t, 'date')) add(propValue(p))
  for (const [, t] of liveThings(doc, KIND.person)) for (const [, p] of fixedAddresses(t)) add(String(p.get('start') ?? ''))
  return out
}

// ---------------------------------------------------------------- how it was for oneself

/** "23", or "22–23" where the birthday lies in it; '' when it isn't known. */
export function ageIn(doc: Y.Doc, id: string, { from, to }: Stretch): string {
  const p = dateWithLabel(getThing(doc, id), 'Geburtstag')?.[1], r = p && range(propValue(p))
  if (!r || r[0] !== r[1]) return ''
  const at = (day: string) => Number(day.slice(0, 4)) - Number(r[0].slice(0, 4)) - (day.slice(5) < r[0].slice(5) ? 1 : 0)
  const a = at(from), b = at(to)
  return b < 0 ? '' : a === b || a < 0 ? String(b) : `${a}–${b}`
}

export type Then = { id: string; who: string; title: string; text: string }
/** Where they lived, what they did and with whom they were then. */
export function lifeThen(doc: Y.Doc, user: string, s: Stretch): Then[] {
  const id = resolveWho(doc, user), t = getThing(doc, id)
  const homes = propsOf(t, 'adr')
    .filter(([, p]) => ['home', ''].includes(addressTypeOf(doc, p.get('label'))) && wasIn(String(p.get('start') ?? ''), String(p.get('end') ?? ''), s))
    .map(([propId, p]): Then => ({ id: propId, who: '', title: townOf(doc, p), text: tr('past.lived-in') }))
    .filter((h) => h.title)
  const links = linksOf(doc, id).filter((l) => wasIn(dateVal(l.t, 'start'), dateVal(l.t, 'end'), s))
  const other = (l: Link) => (l.from === id ? l.to : l.from)
  const line = (l: Link): Then => {
    const role = wordText(doc, val(l.t, 'role').trim()), text = linkLabel(categoryOf(doc, l.category), l, id).text
    return { id: l.id, who: other(l), title: displayName(getThing(doc, other(l))), text: role || text }
  }
  return [...homes, ...links.filter((l) => categoryOf(doc, l.category).type === 'couple').map(line), ...links.filter((l) => kindOf(getThing(doc, other(l))) === KIND.org).map(line)]
}
