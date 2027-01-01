import { tr } from '../i18n'
import type * as Y from 'yjs'
import { addDays, daysBetween, isFullDate, liveEvents, splitWhen, type EventInfo } from './events'
import { holidaysOf, holidayShown, type Holiday, type HolidayChoice } from './holidays'
import { createThing, getThing, isDeleted, liveThings, propsOf, propValue, removeProp, setVal, val } from './ops'
import { KIND, type YThing } from './schema'

/*
 * What an address book adds to the calculated holidays (holidays.ts). A changed one is a thing of kind
 * 'holiday' that only holds the difference, for all years: another name, by how many days it is moved,
 * a note, that it is hidden. One's own holidays are events of that type.
 */

export const EVENT_TYPES = [
  { value: '', label: tr('common.event') },
  { value: 'holiday', label: tr('common.holiday') },
] as const
export type EventType = (typeof EVENT_TYPES)[number]['value']
/** Older events may still say 'trip', a type there once was: they are just events. */
export const eventType = (t: YThing | undefined): EventType => EVENT_TYPES.find((o) => o.value === val(t, 'eventType'))?.value ?? ''

const YEARLY = 'FREQ=YEARLY'
/** Every year on the same date, without an end or anything else a calendar may have noted. */
export const isYearly = (t: YThing | undefined) => /^FREQ=YEARLY(;INTERVAL=1)?$/.test(val(t, 'rrule').trim())
export function setYearly(doc: Y.Doc, user: string, t: YThing, on: boolean) {
  doc.transact(() => {
    if (on) setVal(doc, user, t, 'rrule', YEARLY)
    else for (const [id] of propsOf(t, 'rrule')) removeProp(doc, user, t, id)
  })
}
export function setEventType(doc: Y.Doc, user: string, t: YThing, type: EventType) {
  doc.transact(() => {
    if (type) setVal(doc, user, t, 'eventType', type)
    else for (const [id] of propsOf(t, 'eventType')) removeProp(doc, user, t, id)
  })
}

/** `original`: as calculated, before anything was changed; `event`: one's own, as an event. */
export type AnyHoliday = Holiday & { original?: Holiday; event?: string }

const idOf = (name: string) => `holiday-${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}`
/** The thing with the changes of a holiday, by its calculated name. */
export const holidayThing = (doc: Y.Doc, name: string) => {
  const t = getThing(doc, idOf(name))
  return t && !isDeleted(t) ? t : undefined
}
export function makeHolidayThing(doc: Y.Doc, user: string, name: string): YThing {
  return getThing(doc, idOf(name)) ?? getThing(doc, createThing(doc, user, KIND.holiday, [], idOf(name)))!
}
/** Changes one thing about a holiday; '' is as calculated again. */
export function changeHoliday(doc: Y.Doc, user: string, name: string, key: 'title' | 'shift' | 'hidden', value: string) {
  if (!value && !holidayThing(doc, name)) return
  doc.transact(() => {
    const t = makeHolidayThing(doc, user, name)
    if (value) setVal(doc, user, t, key, value)
    else for (const [id] of propsOf(t, key)) removeProp(doc, user, t, id)
  })
}
const shiftOf = (t: YThing | undefined) => Math.trunc(Number(val(t, 'shift'))) || 0

export const hiddenHolidays = (doc: Y.Doc) => liveThings(doc, KIND.holiday).filter(([, t]) => val(t, 'hidden'))
export function showHiddenHolidays(doc: Y.Doc, user: string) {
  doc.transact(() => {
    for (const [, t] of hiddenHolidays(doc)) for (const [id, p] of propsOf(t, 'hidden')) if (propValue(p)) removeProp(doc, user, t, id)
  })
}

/** The calculated ones with what was changed about them; without `choice` all of them. */
export function changedHolidays(doc: Y.Doc, from: string, to: string, choice?: HolidayChoice): AnyHoliday[] {
  const changes = new Map(liveThings(doc, KIND.holiday))
  const far = Math.max(0, ...[...changes.values()].map((t) => Math.abs(shiftOf(t))))
  const out: AnyHoliday[] = []
  for (let y = Number(addDays(from, -far).slice(0, 4)); y <= Number(addDays(to, far).slice(0, 4)); y++)
    for (const h of holidaysOf(y)) {
      const t = changes.get(idOf(h.name))
      if ((t && val(t, 'hidden')) || (choice && !holidayShown(h, choice))) continue
      const date = t ? addDays(h.date, shiftOf(t)) : h.date
      if (date >= from && date <= to) out.push(t ? { ...h, date, name: val(t, 'title').trim() || h.name, original: h } : h)
    }
  return out
}

/** The days one of one's own is on, as far as they touch the time from `from` to `to`. */
function* datesOf(e: EventInfo, from: string, to: string) {
  const first = splitWhen(e.start).date, end = splitWhen(e.end).date
  if (!isFullDate(first)) return
  const long = Math.max(0, (isFullDate(end) && daysBetween(first, end)) || 0)
  if (!isYearly(e.t)) {
    if (first <= to && addDays(first, long) >= from) yield first
    return
  }
  for (let y = Math.max(Number(first.slice(0, 4)), Number(from.slice(0, 4)) - 1); y <= Number(to.slice(0, 4)); y++) {
    const date = `${y}${first.slice(4)}`
    // the 29th of February only when there is one
    if (addDays(date, 0) === date && date <= to && addDays(date, long) >= from) yield date
  }
}

/** All holidays from one day to another, both included: calculated, changed and one's own. */
export function holidaysIn(doc: Y.Doc, from: string, to: string, choice?: HolidayChoice): AnyHoliday[] {
  const own = liveEvents(doc)
    .filter((e) => eventType(e.t) === 'holiday')
    .flatMap((e) => [...datesOf(e, from, to)].map((date): AnyHoliday => ({ id: `${e.id}:${date}`, date, name: e.title, groups: [], places: [], part: [], event: e.id })))
  return [...changedHolidays(doc, from, to, choice), ...own].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}
