import { endOf, eventPlace, isFullDate, momentOf, parseHours, splitWhen, type EventInfo } from '@/model/events'
import { eventType } from '@/model/ownHolidays'
import { DAY, dayFrom, HOUR, minutesFrom } from './calendar/lib/time'
import type { Occurrence } from './calendar/lib/types'

/** Events by their type; what comes round by itself has others. */
export const COLORS = { event: '#2962FF', birthday: '#FF1F7A', anniversary: '#C724F2', death: '#52525B', other: '#B9772E', holiday: '#00C853', trip: '#FF8A00', fact: '#7C4DFF' }

/** Beside a time only hours count; days or years may still be noted from before it was given. */
const hoursOff = (approx: string) => {
  const { earlier, later } = parseHours(approx)
  return { before: earlier * HOUR, after: later * HOUR }
}
const NONE = { before: 0, after: 0 }

/** Something that takes whole days, from the first to the last ("2026-12-24"). */
export const wholeDays = (key: string, title: string, color: string, first: string, last = first): Occurrence => ({
  key,
  event: { id: key, calendar: '', title, start: first, end: last },
  color,
  allDay: true,
  recurring: false,
  start: dayFrom(first) * DAY,
  end: (Math.max(dayFrom(last), dayFrom(first)) + 1) * DAY,
  fuzzyStart: NONE,
  fuzzyEnd: NONE,
})

/** An event as the calendar components know it; undefined when its day isn't known. */
export function occurrenceOf(e: EventInfo): Occurrence | undefined {
  const { date } = splitWhen(e.start), from = momentOf(e.start), last = splitWhen(e.end)
  if (!isFullDate(date)) return undefined
  const place = eventPlace(e.t), color = COLORS[eventType(e.t) || 'event']
  if (!from) {
    const until = last.date && isFullDate(last.date) ? last.date : date
    const o = wholeDays(e.id, e.title, color, date, until)
    return { ...o, event: { ...o.event, pick: e.id, place: place ? { name: place } : undefined } }
  }
  // of an end only the day may be known: then it goes on until that day is over
  const to = momentOf(endOf(e)) || (last.date > date && isFullDate(last.date) ? `${last.date}T23:59` : '')
  const start = minutesFrom(from), end = to ? Math.max(start + 5, minutesFrom(to)) : undefined
  return {
    key: e.id,
    event: { id: e.id, pick: e.id, calendar: '', title: e.title, start: from, end: end ? to : undefined, startApprox: e.startApprox, endApprox: e.endApprox, place: place ? { name: place } : undefined },
    color,
    allDay: false,
    recurring: false,
    start,
    end: end ?? start + HOUR,
    fuzzyStart: hoursOff(e.startApprox),
    // without an end the block runs out
    fuzzyEnd: end ? hoursOff(e.endApprox) : { before: HOUR / 2, after: HOUR / 2 },
  }
}
