import { getHolidays } from 'feiertagejs'
import { addMonths, isoDay, isoMinutes, today, weekStart, DAY, dateFrom, dayFrom } from '@/components/calendar/lib/time'
import type { CalendarEvent, CalendarPerson, CalendarSource, EventIconName } from '@/components/calendar/lib/types'
import raw from './data.json'

/** Invented events for trying out the calendar. They lie around today, so the page never looks old. */

type RawEvent = {
  id: string; calendar: string; title: string; week: number; day: number; from?: string; to?: string; allDay?: boolean; days?: number; years?: number; rrule?: string; exWeeks?: number[]
  startApprox?: string; endApprox?: string; icon?: string; status?: string; host?: string; people?: string[]; note?: string; place?: CalendarEvent['place']; phases?: { title: string; from: string; to: string }[]
}

const names = raw.people as Record<string, string>
export const PEOPLE: CalendarPerson[] = Object.entries(names).map(([id, name]) => ({ id, name }))
const person = (id: string, i = 0): CalendarPerson => ({ id, name: names[id], status: i % 5 === 3 ? 'maybe' : 'yes' })

const monday = weekStart(today())
/** "27:00" is three at night, a day later. */
const at = (day: number, time: string) => {
  const [h, m] = time.split(':').map(Number)
  return isoMinutes(day * DAY + h * 60 + m)
}

/** "KARFREITAG" as the library calls it; it has German names only. */
const HOLIDAYS: Record<string, string> = {
  NEUJAHRSTAG: "New Year's Day", KARFREITAG: 'Good Friday', OSTERSONNTAG: 'Easter Sunday', OSTERMONTAG: 'Easter Monday', TAG_DER_ARBEIT: 'Labour Day', CHRISTIHIMMELFAHRT: 'Ascension Day', PFINGSTSONNTAG: 'Whit Sunday', PFINGSTMONTAG: 'Whit Monday', DEUTSCHEEINHEIT: 'German Unity Day', REFORMATIONSTAG: 'Reformation Day', ERSTERWEIHNACHTSFEIERTAG: 'Christmas Day', ZWEITERWEIHNACHTSFEIERTAG: 'Boxing Day',
}
const holidayName = (name: string) => HOLIDAYS[name] ?? name.toLowerCase()

export const SOURCES: CalendarSource[] = raw.sources

export const EVENTS: CalendarEvent[] = [
  ...(raw.events as RawEvent[]).map((r): CalendarEvent => {
    let day = monday + r.week * 7 + r.day
    if (r.years) day = addMonths(day, r.years * 12)
    const from = r.from ?? '00:00'
    return {
      id: r.id, calendar: r.calendar, title: r.title, note: r.note, place: r.place, rrule: r.rrule, startApprox: r.startApprox, endApprox: r.endApprox,
      icon: r.icon as EventIconName, status: r.status as CalendarEvent['status'],
      start: r.allDay ? isoDay(day) : at(day, from),
      end: r.allDay ? isoDay(day + (r.days ?? 1) - 1) : at(day, r.to ?? from),
      host: r.host ? person(r.host) : undefined,
      people: r.people?.map(person),
      exdates: r.exWeeks?.map((w) => isoDay(monday + w * 7 + r.day)),
      phases: r.phases?.map((p) => ({ title: p.title, start: at(day, p.from), end: at(day, p.to) })),
    }
  }),
  ...[-1, 0, 1].flatMap((y) =>
    getHolidays(dateFrom(today()).year + y, 'HH').map((h): CalendarEvent => ({ id: `h-${h.dateString}`, calendar: 'feiertage', title: holidayName(h.name), start: h.dateString, end: h.dateString, icon: 'holiday' })),
  ),
]

export const LIFE = {
  groups: raw.life.groups as CalendarSource[],
  eras: raw.life.eras as { title: string; start: string; end?: string }[],
  items: raw.life.items as CalendarEvent[],
}

/** The days around today, for examples. */
export const TODAY = dayFrom(isoDay(today()))
