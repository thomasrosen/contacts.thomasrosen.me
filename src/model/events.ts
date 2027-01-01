import { locale, tr } from '../i18n'
import type * as Y from 'yjs'
import { addressText, hasParts, partsOf } from './address'
import { addProp, createThing, nextTo, DATE_LABELS, dateOf, displayName, getThing, isDeleted, kindOf, liveThings, memoDoc, nickOf, propsOf, propValue, removeProp, resolveWho, setDate, setVal, softDeleteThing, val, type Nick } from './ops'
import { dropYear, monthText, WEEKDAYS_SHORT } from '../i18n/when'
import { EXACT, formatApproxDate, isApprox, knownParts, parseApprox, parseDateParts, type Approx, type PartialDate } from './period'
import { getRoots, KIND, type YProp, type YThing } from './schema'
import { fold } from './text'

/*
 * Events: something that took place (or will), with who organised it and who was there.
 *
 * - start / end: its dates "Beginn" and "Ende" (props `date` like on people, see DATE_LABELS in ops.ts). A date of which only a part may be known ("2015", "2015-12", "2015-12-05"); it
 *   may carry the time of day ("2015-12-05T22:00"), as the clocks showed it at the place, however much
 *   of the date is known ("--12-05T22:00", or only "T22:00"). Hour and minute may be known on their own
 *   too ("T22", "TXX:30"). Only a full date with at least the hour is a moment.
 * - `approx` on them: as for every date in years or months (see period.ts); once a time is given in
 *   hours instead, "+2h/-1h".
 * - `partOf` (the id of another event) makes it a part of that one ("Einlass", a concert of a festival).
 *   It stays an event of its own, which may also lie outside the other; what it leaves open (place,
 *   people) is as there. A part may have parts
 *   itself; lists only show those of the first level.
 * - `guestEmail`: an address invited in the iPhone's calendar that belongs to nobody here (see caldav.ts).
 * - `rrule`: repeated, as entered in the iPhone's calendar (iCalendar RRULE). Here it is only noted;
 *   the event stands for its first date.
 * - guests are only a list of who was there. The one who enters the event is on it only when added.
 */

// ---------------------------------------------------------------- when

/** At least one of the two is known. */
export type EventTime = { h?: number; min?: number }
export type When = Partial<PartialDate> & { time?: EventTime }

const pad = (n: number) => String(n).padStart(2, '0')

/** "2015-12-05T22:00" → its date ("2015-12-05") and time; "T22:00" → no date ('') and the time. */
export function splitWhen(s: string): { date: string; time?: EventTime } {
  const m = /^([^T]*)T(\d{2}|XX)(?::(\d{2}))?/.exec(s.trim())
  return m ? { date: m[1], time: { h: m[2] === 'XX' ? undefined : Number(m[2]), min: m[3] ? Number(m[3]) : undefined } } : { date: s.trim() }
}
/** The stored form; no part needs another one. */
export function joinWhen(date: string, time: EventTime = {}) {
  const { h, min } = time
  if (h === undefined && min === undefined) return date
  return `${date}T${h === undefined ? 'XX' : pad(h)}${min === undefined ? '' : `:${pad(min)}`}`
}
/** Whether one time of day is before the other, as far as that is known. */
const isBefore = (a: EventTime | undefined, b: EventTime | undefined) =>
  a?.h !== undefined && b?.h !== undefined && (a.h < b.h || (a.h === b.h && a.min !== undefined && b.min !== undefined && a.min < b.min))

const parseWhen = (s: string): (PartialDate & { time?: EventTime }) | null => {
  const { date, time } = splitWhen(s)
  const { y, m, d } = parseDateParts(date)
  // a day without its month doesn't narrow it down
  return y ? { y, m, d: m && d, time } : null
}

/** Hours from an `approx` such as "+2h/-1h"; other units count as exact here. */
export function parseHours(s: string | undefined): Approx {
  const out = { ...EXACT }
  for (const part of (s ?? '').split('/')) {
    const m = /^([+-])(\d+)h$/.exec(part)
    if (m) out[m[1] === '+' ? 'later' : 'earlier'] = Number(m[2])
  }
  return out
}
export const hoursString = (a: Approx) => [a.later ? `+${a.later}h` : '', a.earlier ? `-${a.earlier}h` : ''].filter(Boolean).join('/')

const DAY = 86400000
const dayNumber = (date: string) => {
  const p = parseDateParts(date)
  return p.y && p.m && p.d ? Date.UTC(p.y, p.m - 1, p.d) / DAY : null
}
/** The date that many days later; one of which a part is missing stays as it is. */
export function addDays(date: string, days: number) {
  const n = dayNumber(date)
  return n === null ? date : new Date((n + days) * DAY).toISOString().slice(0, 10)
}
export const daysBetween = (a: string, b: string) => {
  const x = dayNumber(a), y = dayNumber(b)
  return x === null || y === null ? null : y - x
}

/** Whether day, month and year are known. */
export const isFullDate = (date: string) => dayNumber(date) !== null

/** The date of an end of which only the time is given: on the day it began, or in the night after it. */
export function endDate(start: { date: string; time?: EventTime }, time: EventTime) {
  return addDays(start.date, isBefore(time, start.time) ? 1 : 0)
}
/** A stored date and time as a moment ("2015-12-05T22:00"), on the hour while the minute is not known; '' when it is none. */
export function momentOf(s: string): string {
  const { date, time } = splitWhen(s)
  return time?.h !== undefined && isFullDate(date) ? joinWhen(date, { h: time.h, min: time.min ?? 0 }) : ''
}
/** The end as stored, with the date that follows from the start if only its time is given. */
export function endOf(e: Dated): string {
  const { date, time } = splitWhen(e.end)
  return time && !date ? joinWhen(endDate(splitWhen(e.start), time), time) : e.end
}

/** Something of the date is known, but not its year. */
const yearless = (s: string) => {
  const p = knownParts(splitWhen(s).date)
  return !!p && !p.y
}

/** First and last moment a stored date can mean (without what `approx` adds). */
export function span(s: string): [Date, Date] | null {
  const p = parseWhen(s)
  if (!p) return null
  const { y, m, d, time } = p
  if (time?.h !== undefined && d) {
    const at = (h: number, min: number) => new Date(y, m! - 1, d, h, min)
    return time.min === undefined ? [at(time.h, 0), at(time.h + 1, 0)] : [at(time.h, time.min), at(time.h, time.min)]
  }
  return [new Date(y, (m ?? 1) - 1, d ?? 1), d ? new Date(y, m! - 1, d + 1) : new Date(y, m ?? 12, 1)]
}

/** What has a beginning and an end, as stored ('' when not known). */
export type Dated = { start: string; end: string; startApprox: string; endApprox: string }

/** When it begins, for sorting; null without a date. */
export const startsAt = (e: Dated) => (span(e.start) ?? span(e.end))?.[0].getTime() ?? null

/** Still to come, or going on. Without a known day only once all of the time it can mean lies ahead. */
export function isUpcoming(e: EventInfo, now = new Date()) {
  const start = span(e.start), end = span(endOf(e))
  if (!start) return !!end && end[0] > now
  if (start[0] > now) return true
  const day = parseWhen(e.start)!
  if (!day.d) return false
  if (end) return end[1] > now
  // no end given: until the end of its day
  return new Date(day.y, day.m! - 1, day.d + 1) > now
}

export const weekday = (p: Partial<PartialDate>) => (p.y && p.m && p.d ? WEEKDAYS_SHORT[new Date(p.y, p.m - 1, p.d).getDay()] : '')

const UNIT = tr('dates.o-clock-suffix')
/** "22:05", "22" without the minute, "?:05" without the hour */
const clock = (t: EventTime) => (t.min === undefined ? `${t.h}${tr('dates.whole-hour')}` : `${t.h ?? '?'}:${pad(t.min)}`)
/** "22:00", or with its hours "22:00 (−1/+2 Std.)"; `unit` (" Uhr") follows the time itself */
function timeText(t: EventTime, approx: Approx, unit = '') {
  if (!isApprox(approx)) return clock(t) + unit
  const hours = approx.earlier === approx.later ? `±${approx.later}` : [approx.earlier && `−${approx.earlier}`, approx.later && `+${approx.later}`].filter(Boolean).join('/')
  return tr('dates.hours-suffix', { t: clock(t) + unit, hours })
}

function dateText(s: string, approx: string, withYear = true) {
  const { date, time } = splitWhen(s), p = parseDateParts(date)
  const text = formatApproxDate(p, time?.h !== undefined ? EXACT : parseApprox(approx))
  const day = weekday(p)
  return `${day ? `${day} ` : ''}${withYear ? text : dropYear(text)}`
}

/** All that is known of a stored date and time; null when it is nothing. */
function knownWhen(s: string): (Partial<PartialDate> & { time?: EventTime }) | null {
  const { date, time } = splitWhen(s), p = knownParts(date)
  return p || time ? { ...p, time } : null
}

/**
 * When it is in words: "Di. 22. Dez. 2026 · 9:00–10:00 Uhr"; a night counts to the day it began
 * ("Fr. 18. Dez. 2026 · 22:00–5:00 Uhr"); over several days "Fr. 18. Dez. – So. 20. Dez. 2026";
 * without a date "22:00–5:00 Uhr".
 */
export function whenText(e: Dated): string {
  const s = knownWhen(e.start), n = knownWhen(e.end)
  if (!s && !n) return ''
  const one = (iso: string, approx: string, withYear = true) => {
    const { time } = splitWhen(iso)
    return [dateText(iso, approx, withYear), time && timeText(time, parseHours(approx), UNIT)].filter(Boolean).join(', ')
  }
  if (!s) return tr('dates.until', { x: one(e.end, e.endApprox) })
  const from = splitWhen(e.start).date, to = splitWhen(e.end).date
  const days = daysBetween(from, to)
  const night = days === 1 && (n?.time?.h ?? 12) < 12 && isBefore(n?.time, s.time)
  if (!to || from === to || night) {
    const first = s.time && timeText(s.time, parseHours(e.startApprox), n?.time ? '' : UNIT), last = n?.time && timeText(n.time, parseHours(e.endApprox), UNIT)
    const times = first && last ? `${first}–${last}` : first || (last ? tr('dates.until', { x: last }) : '')
    return [dateText(e.start, e.startApprox), times].filter(Boolean).join(' · ')
  }
  // the year once when both have the same one
  return `${one(e.start, e.startApprox, s.y !== n?.y || !s.m || !n?.m)} – ${one(e.end, e.endApprox)}`
}

/** Begins on a later day than today (a month or year that has begun does not lie ahead). */
export function isAfterToday(e: Dated, now = new Date()) {
  const at = startsAt(e)
  return at !== null && at >= new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime()
}

/** The end lies before the start. */
export function endsBeforeStart(e: EventInfo) {
  const s = span(e.start), n = span(e.end)
  // a date without a time ends right before the next one begins
  return !!s && !!n && (n[0] < n[1] ? n[1] <= s[0] : n[1] < s[0])
}

// ---------------------------------------------------------------- the event

export type EventRole = 'host' | 'guest'
export type EventInfo = Dated & { id: string; t: YThing; title: string }

export function eventOf(id: string, t: YThing): EventInfo {
  const start = dateOf(t, 'start')?.[1], end = dateOf(t, 'end')?.[1]
  return {
    id,
    t,
    title: displayName(t),
    start: start ? propValue(start).trim() : '',
    end: end ? propValue(end).trim() : '',
    startApprox: String(start?.get('approx') ?? ''),
    endApprox: String(end?.get('approx') ?? ''),
  }
}

/**
 * Who organised it or was there, each once. Someone merged into another contact counts as that
 * one; deleted contacts are left out (they are back once restored). `nick`: the nickname they went by.
 */
export function eventPeople(doc: Y.Doc, t: YThing, role: EventRole): { propId: string; id: string; nick?: Nick }[] {
  const seen = new Set<string>()
  const out: { propId: string; id: string; nick?: Nick }[] = []
  for (const [propId, p] of propsOf(t, role)) {
    const id = resolveWho(doc, propValue(p))
    if (seen.has(id) || isDeleted(getThing(doc, id))) continue
    seen.add(id)
    out.push({ propId, id, nick: nickOf(doc, propValue(p), p.get('as') as string | undefined) })
  }
  return out
}

/** Addresses invited in the calendar app that belong to nobody in the address book (yet). */
export const guestEmails = (t: YThing) => propsOf(t, 'guestEmail').map(([propId, p]) => ({ propId, mail: propValue(p).trim(), name: String(p.get('label') ?? '') }))
/** That address is this person's: they were there, and it is noted as theirs. */
export function assignGuestEmail(doc: Y.Doc, user: string, t: YThing, propId: string, mail: string, id: string) {
  const who = getThing(doc, id)
  if (!who) return
  doc.transact(() => {
    if (!propsOf(who, 'email').some(([, p]) => propValue(p).trim().toLowerCase() === mail.toLowerCase())) addProp(doc, user, who, 'email', { value: mail })
    addToEvent(doc, user, t, 'guest', id)
    removeProp(doc, user, t, propId)
  })
}

/** The place in one line: its name and town, else the address. */
export function eventPlace(t: YThing): string {
  const p: YProp | undefined = propsOf(t, 'adr')[0]?.[1]
  if (!p) return ''
  const name = propValue(p).trim(), parts = partsOf(p)
  if (name) return [name, parts.locality].filter((x, i, all) => x && all.indexOf(x) === i).join(', ')
  return hasParts(parts) ? addressText('', parts).replace(/\s*\n\s*/g, ', ') : ''
}

/** Newest first, so what lies furthest ahead is on top; those without a year come last, after them those without a date. */
export const newestFirst = (a: Dated & { title: string }, b: Dated & { title: string }) => {
  const at = (e: Dated) => startsAt(e) ?? (yearless(e.start || e.end) ? -1e15 : -1e16)
  return at(b) - at(a) || a.title.localeCompare(b.title, locale)
}

export const liveEvents = (doc: Y.Doc) => liveThings(doc, KIND.event).map(([id, t]) => eventOf(id, t))

/**
 * The first and the last day on which something takes place, also if only in part, as in the night after it
 * began; one that is over at midnight isn't on the next day any more. Undefined when its day isn't known.
 */
export function firstAndLastDay(e: Dated): [string, string] | undefined {
  const first = splitWhen(e.start).date, { date, time } = splitWhen(endOf(e))
  if (!isFullDate(first)) return undefined
  const last = time?.h === 0 && !time.min ? addDays(date, -1) : date
  return [first, isFullDate(last) && last > first ? last : first]
}

/** More days than these are not listed one by one. */
const LISTED = 31
/** The days after its first one on which an event stands in a list again; one that goes on for longer only at the beginning of each month. */
export function laterDays(e: Dated): string[] {
  const [first, last] = firstAndLastDay(e) ?? ['', ''], n = daysBetween(first, last) ?? 0
  if (n < LISTED) return Array.from({ length: n }, (_, i) => addDays(first, i + 1))
  const out: string[] = []
  for (let day = first; ; ) {
    day = `${addDays(`${day.slice(0, 7)}-01`, 31).slice(0, 7)}-01`
    if (day > last) return out
    out.push(day)
  }
}

/** Events with a time of day that take place on this day ("2026-12-22"), at least in part. */
export function eventsOnDay(doc: Y.Doc, date: string): EventInfo[] {
  const timed = memoDoc(doc, 'timedEvents', { keys: ['date', 'title'] }, () => liveEvents(doc).filter((e) => momentOf(e.start)))
  return timed.filter((e) => splitWhen(e.start).date <= date && (splitWhen(endOf(e)).date || splitWhen(e.start).date) >= date)
}

/** The date it is sorted by, as far as it is known. */
export const sortedBy = (e: Dated) => parseDateParts(splitWhen(span(e.start) || !span(e.end) ? e.start || e.end : e.end).date)

/** The month an event stands under: "Dezember 2026", only "2015" when the month is not known. */
export function monthOf(e: Dated) {
  const { y, m } = sortedBy(e)
  return !y ? (yearless(e.start || e.end) ? tr('events.no-year') : tr('common.no-date')) : m ? monthText(y, m) : String(y)
}

/** Whether every typed word appears in one of the texts; without words all do. */
export function wordSearch(query: string) {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return (texts: string[]) => {
    if (!words.length) return true
    const text = fold(texts.join(' \n'))
    return words.every((w) => text.includes(w))
  }
}

/** Events in which every typed word appears: in the name, the place, someone's name, the notes or the month. */
export function searchEvents(doc: Y.Doc, events: EventInfo[], query: string) {
  if (!query.trim()) return events
  const found = wordSearch(query)
  return events.filter((e) => {
    const people = (['host', 'guest'] as const).flatMap((role) => eventPeople(doc, e.t, role)).flatMap(({ id }) => {
      const t = getThing(doc, id)
      return [displayName(t), ...propsOf(t, 'nickname').map(([, p]) => propValue(p))]
    })
    const places = propsOf(e.t, 'adr').map(([, p]) => `${propValue(p)}\n${addressText('', partsOf(p))}`)
    const unknown = guestEmails(e.t).map((g) => `${g.name} ${g.mail}`)
    return found([e.title, monthOf(e), ...places, ...people, ...unknown, ...propsOf(e.t, 'note').map(([, p]) => propValue(p))])
  })
}

// ---------------------------------------------------------------- parts of an event

const liveEvent = (doc: Y.Doc, id: string) => {
  const t = getThing(doc, id)
  return t && kindOf(t) === KIND.event && !isDeleted(t) ? t : undefined
}
const partOf = (doc: Y.Doc, id: string) => {
  const main = val(liveEvent(doc, id), 'partOf')
  return main !== id && liveEvent(doc, main) ? main : ''
}
/** The event this one is directly a part of. */
export function mainEventOf(doc: Y.Doc, e: EventInfo): EventInfo | undefined {
  const main = partOf(doc, e.id)
  if (!main) return undefined
  // two devices at once may have made two events parts of each other: then the one with the first id is the main one
  const seen = [e.id]
  for (let up = main; up; up = partOf(doc, up)) {
    if (up === e.id && seen.every((x) => x >= e.id)) return undefined
    if (seen.includes(up)) break
    seen.push(up)
  }
  return eventOf(main, getThing(doc, main)!)
}
/** All events it is a part of, the closest first. */
export function eventsAbove(doc: Y.Doc, e: EventInfo): EventInfo[] {
  const main = mainEventOf(doc, e)
  return main ? [main, ...eventsAbove(doc, main)] : []
}

/** Its parts, in the order they begin. */
export function subEvents(doc: Y.Doc, id: string): EventInfo[] {
  const byMain = memoDoc(doc, 'subEvents', { keys: ['partOf'] }, () => {
    const map = new Map<string, string[]>()
    for (const e of liveEvents(doc)) {
      const main = mainEventOf(doc, e)
      if (main) map.set(main.id, [...(map.get(main.id) ?? []), e.id])
    }
    return map
  })
  return (byMain.get(id) ?? []).map((x) => eventOf(x, getThing(doc, x)!)).sort((a, b) => (startsAt(a) ?? 0) - (startsAt(b) ?? 0) || a.title.localeCompare(b.title, locale))
}

/** Its parts, and the parts of those. */
export const allSubEvents = (doc: Y.Doc, id: string): EventInfo[] => subEvents(doc, id).flatMap((e) => [e, ...allSubEvents(doc, e.id)])

/** It begins on one of the days of the main event. */
export function isWithin(e: EventInfo, main: EventInfo) {
  const at = startsAt(e), from = span(main.start) ?? span(main.end), to = span(main.end) ?? from
  if (at === null) return true
  if (!from || !to) return false
  const day = (d: Date, add = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + add).getTime()
  // a date without a time already ends where the next one begins
  const until = to[1].getTime() - to[0].getTime() > DAY / 2 ? to[1].getTime() : day(to[1], 1)
  return at >= day(from[0]) && at < until
}

/** The events a list shows on their own: all but the parts, which stand under their main event. */
export const ownEvents = (doc: Y.Doc, events: EventInfo[]) => events.filter((e) => !mainEventOf(doc, e))

export type PartsOfDay = { date: string; title: string; parts: { event: EventInfo; time: string; more: string }[] }
/**
 * Parts as a timetable: day by day, each with its time of day and in `more` what that leaves out
 * ("±1 Std. · bis 0:30 Uhr"). The year is only named when it is another one than that of the main event.
 * A part with only a time of day is on the day the main event begins.
 */
export function partsByDay(parts: EventInfo[], main: EventInfo): PartsOfDay[] {
  const days = new Map<string, PartsOfDay>()
  const year = parseWhen(main.start)?.y, mainDate = splitWhen(main.start).date
  const minute = (s: string) => {
    const { time } = splitWhen(s)
    return time?.h === undefined ? -1 : time.h * 60 + (time.min ?? 0)
  }
  const dated = parts
    .map((e) => (e.start.startsWith('T') ? { ...e, start: mainDate + e.start } : e))
    .sort((a, b) => (startsAt(a) ?? 0) - (startsAt(b) ?? 0) || (splitWhen(a.start).date === splitWhen(b.start).date ? minute(a.start) - minute(b.start) : 0))
  for (const event of dated) {
    const { date, time } = splitWhen(event.start), end = knownWhen(event.end), endsOn = splitWhen(event.end).date
    if (!days.has(date)) {
      const p = knownParts(date)
      days.set(date, { date, title: p ? dateText(event.start, event.startApprox, p.y !== year || !p.m) : tr('common.no-date'), parts: [] })
    }
    const apart = daysBetween(date, endsOn)
    // the end right after midnight still belongs to the evening
    const sameNight = !endsOn || endsOn === date || (apart === 1 && (end?.time?.h ?? 12) < 12 && isBefore(end?.time, time))
    const until = !end ? '' : !sameNight ? dateText(event.end, event.endApprox, end.y !== year || !end.m) : end.time ? timeText(end.time, parseHours(event.endApprox), UNIT) : ''
    const approx = time ? timeText(time, parseHours(event.startApprox)).slice(clock(time).length).trim().replace(/^\(|\)$/g, '') : ''
    days.get(date)!.parts.push({ event, time: time ? clock(time) : '', more: [approx, until && tr('dates.until', { x: until })].filter(Boolean).join(' · ') })
  }
  return [...days.values()]
}

/** Names offered for a new part: the usual ones, then those used before. */
export const subEventLabels = (doc: Y.Doc) =>
  memoDoc(doc, 'subEventLabels', { keys: ['partOf', 'title'] }, () => {
    const used = liveEvents(doc).filter((e) => mainEventOf(doc, e)).map((e) => val(e.t, 'title').trim())
    return [...new Set(['Einlass', 'Aufbau', 'Abbau', 'Anmeldeschluss', ...used.filter(Boolean)])].slice(0, 10)
  })

/** A new part, on the day the main event begins. */
export const createSubEvent = (doc: Y.Doc, user: string, main: EventInfo, title: string) =>
  createThing(doc, user, KIND.event, [
    { key: 'title', value: title },
    { key: 'date', label: DATE_LABELS.start, value: splitWhen(main.start).date },
    { key: 'partOf', value: main.id },
  ])
export const linkSubEvent = (doc: Y.Doc, user: string, main: string, t: YThing) => setVal(doc, user, t, 'partOf', main)
export const unlinkSubEvent = (doc: Y.Doc, user: string, t: YThing) => setVal(doc, user, t, 'partOf', '')
/** What can become a part of `main`: events that are no part yet and don't contain it. The nearest in time first. */
export function linkableEvents(doc: Y.Doc, main: EventInfo) {
  const at = startsAt(main) ?? Date.now()
  const above = new Set(eventsAbove(doc, main).map((e) => e.id))
  const away = (e: EventInfo) => Math.abs((startsAt(e) ?? Infinity) - at)
  return liveEvents(doc)
    .filter((e) => e.id !== main.id && !above.has(e.id) && !mainEventOf(doc, e))
    .sort((a, b) => (away(a) === away(b) ? 0 : away(a) - away(b)))
}

/** Move events by some days; one without a known day stays. */
export function moveEvents(doc: Y.Doc, user: string, events: EventInfo[], days: number) {
  doc.transact(() => {
    for (const e of events)
      for (const which of ['start', 'end'] as const) {
        const { date, time } = splitWhen(e[which])
        if (date) setDate(doc, user, e.t, which, joinWhen(addDays(date, days), time))
      }
  })
}

/**
 * Move an event by some minutes, and make it so much longer. What it consists of moves along as far as it
 * lies within it; an end that isn't known stays so, unless it is made longer.
 */
export function shiftEvent(doc: Y.Doc, user: string, e: EventInfo, by: number, longer: number) {
  const parts = by ? allSubEvents(doc, e.id).filter((p) => isWithin(p, e)) : []
  const later = (s: string, min: number) => {
    const moment = momentOf(s)
    // without a time of day only whole days count
    if (!moment) {
      const { date, time } = splitWhen(s)
      return date ? joinWhen(addDays(date, Math.round((min * 60_000) / DAY)), time) : s
    }
    const at = new Date(Date.parse(`${moment}Z`) + min * 60_000).toISOString(), min2 = Number(at.slice(14, 16))
    return joinWhen(at.slice(0, 10), { h: Number(at.slice(11, 13)), min: splitWhen(s).time?.min === undefined && !min2 ? undefined : min2 })
  }
  doc.transact(() => {
    for (const x of [e, ...parts]) if (by && x.start) setDate(doc, user, x.t, 'start', later(x.start, by))
    for (const x of parts) if (by && x.end) setDate(doc, user, x.t, 'end', later(endOf(x), by))
    // an hour is what is shown without an end
    const end = endOf(e) || (longer ? later(e.start, 60) : '')
    if (end) setDate(doc, user, e.t, 'end', later(end, by + longer))
  })
}

export function deleteEvent(doc: Y.Doc, user: string, id: string, withParts: boolean) {
  const parts = withParts ? allSubEvents(doc, id) : []
  doc.transact(() => {
    for (const e of parts) softDeleteThing(doc, user, e.id)
    softDeleteThing(doc, user, id)
  })
}
/** Bring an event back, with the parts that were deleted together with it. */
export function restoreEvent(doc: Y.Doc, user: string, id: string) {
  const at = Number(getThing(doc, id)?.get('deletedAt'))
  const together = [...getRoots(doc).things].filter(([, t]) => kindOf(t) === KIND.event && Math.abs(Number(t.get('deletedAt')) - at) < 1000)
  const ids = new Set([id])
  // a Set also visits what is added on the way: the parts of parts
  for (const main of ids) for (const [x, t] of together) if (val(t, 'partOf') === main) ids.add(x)
  doc.transact(() => {
    for (const x of ids) softDeleteThing(doc, user, x, false)
  })
}

/** Events of a person or an organisation, newest first, with what they were there. */
export function eventsOf(doc: Y.Doc, id: string): { event: EventInfo; roles: EventRole[] }[] {
  const all = memoDoc(doc, 'eventsByThing', { keys: ['host', 'guest'] }, () => {
    const map = new Map<string, Map<string, EventRole[]>>()
    for (const [eid, t] of liveThings(doc, KIND.event))
      for (const role of ['host', 'guest'] as const)
        for (const p of eventPeople(doc, t, role)) {
          const mine = map.get(p.id) ?? new Map<string, EventRole[]>()
          mine.set(eid, [...(mine.get(eid) ?? []), role])
          map.set(p.id, mine)
        }
    return map
  })
  const mine = all.get(id)
  return [...(mine ?? [])]
    .map(([eid, roles]) => ({ event: eventOf(eid, getThing(doc, eid)!), roles }))
    // a part of an event that is listed anyway says nothing more
    .filter(({ event }) => !eventsAbove(doc, event).some((e) => mine!.has(e.id)))
    .sort((a, b) => newestFirst(a.event, b.event))
}

/** Names used so far, the latest first. */
export const eventTitles = (doc: Y.Doc) =>
  memoDoc(doc, 'eventTitles', { keys: ['title', 'date'] }, () => [...new Set(liveEvents(doc).sort(newestFirst).map((e) => val(e.t, 'title').trim()).filter(Boolean))])

/** A new event, today until another day is entered; or `at` that time. */
export function createEvent(doc: Y.Doc, user: string, who?: { id: string; role: EventRole }, at?: { start: string; end: string }) {
  const now = new Date()
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  // made on somebody's page: it goes where they are
  return nextTo(doc, [who?.id], () =>
    createThing(doc, user, KIND.event, [
      { key: 'date', label: DATE_LABELS.start, value: at?.start ?? today },
      ...(at?.end ? [{ key: 'date', label: DATE_LABELS.end, value: at.end }] : []),
      ...(who ? [{ key: who.role, value: who.id }] : []),
    ]),
  )
}
/** Nothing was entered but when it is. */
export const isEmptyEvent = (t: YThing | undefined) => !!t && kindOf(t) === KIND.event && !isDeleted(t) && !['title', 'host', 'guest', 'adr', 'note', 'partOf', 'guestEmail'].some((k) => propsOf(t, k).some(([, p]) => propValue(p).trim() || hasParts(partsOf(p))))

export function addToEvent(doc: Y.Doc, user: string, t: YThing, role: EventRole, id: string) {
  if (!eventPeople(doc, t, role).some((p) => p.id === id)) addProp(doc, user, t, role, { value: id })
}
export function removeFromEvent(doc: Y.Doc, user: string, t: YThing, role: EventRole, id: string) {
  doc.transact(() => {
    // after two contacts were merged, both of their entries mean this one
    for (const [propId, p] of propsOf(t, role)) if (resolveWho(doc, propValue(p)) === id) removeProp(doc, user, t, propId)
  })
}
