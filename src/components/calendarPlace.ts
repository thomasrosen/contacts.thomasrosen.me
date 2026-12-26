import { tr } from '@/i18n'
import { addDays } from '@/model/events'
import { MONTH_NAMES } from '@/model/period'
import { useUi, type CalendarPlace, type CalendarSpan } from '@/state/ui'

/*
 * Where one is in the calendar: which way of looking at it and which day, as kept in state/ui.ts.
 * Everything that leads there goes through goCalendar, so that the back button knows about it.
 */

const pad = (n: number) => String(n).padStart(2, '0')
export const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export const dayIn = (place: CalendarPlace) => place.day || todayIso()
/** Today is kept as "today", so that tomorrow it is that day. */
const kept = (iso: string) => (iso === todayIso() ? '' : iso)

/** Another way of looking or another day, as a step one can go back from. */
export function goCalendar(to: Partial<CalendarPlace>) {
  const { calendar, go } = useUi.getState()
  go({ view: 'events', calendar: { ...calendar, ...to, ...(to.day === undefined ? {} : { day: kept(to.day) }) } })
}
/** Leafing on: where one is now, without a step. */
export function turnCalendar(day: string, span?: CalendarSpan) {
  const { calendar, set } = useUi.getState(), next = { ...calendar, day: kept(day), ...(span && { span }) }
  if (next.day !== calendar.day || next.span !== calendar.span) set({ calendar: next })
}

// ---------------------------------------------------------------- stretches of time

const weekdayOf = (iso: string) => (new Date(`${iso}T12:00Z`).getUTCDay() + 6) % 7
const lastOfMonth = (iso: string) => `${iso.slice(0, 8)}${pad(new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), 0)).getUTCDate())}`

/** `from` and `to`: its first and last day. */
export type Period = { span: CalendarSpan; from: string; to: string }
/** The year, month, week or day in which a day lies. */
export function periodOf(span: CalendarSpan, iso: string): Period {
  if (span === 'year') return { span, from: `${iso.slice(0, 4)}-01-01`, to: `${iso.slice(0, 4)}-12-31` }
  if (span === 'month') return { span, from: `${iso.slice(0, 8)}01`, to: lastOfMonth(iso) }
  if (span === 'day') return { span, from: iso, to: iso }
  const from = addDays(iso, -weekdayOf(iso))
  return { span, from, to: addDays(from, 6) }
}
/** The same day so many years, months, weeks or days later. */
export function turned(span: CalendarSpan, iso: string, by: number): string {
  if (span === 'day' || span === 'week') return addDays(iso, by * (span === 'week' ? 7 : 1))
  const months = Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1 + by * (span === 'year' ? 12 : 1)
  const first = `${String(Math.floor(months / 12)).padStart(4, '0')}-${pad((months % 12) + 1)}-01`, last = lastOfMonth(first)
  return Number(iso.slice(8)) > Number(last.slice(8)) ? last : `${first.slice(0, 8)}${iso.slice(8)}`
}

const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']
export const weekdayName = (iso: string) => WEEKDAYS[weekdayOf(iso)]
const long = (iso: string, year = true) => `${Number(iso.slice(8))}. ${MONTH_NAMES[Number(iso.slice(5, 7)) - 1]}${year ? ` ${Number(iso.slice(0, 4))}` : ''}`

/** "2015", "Juli 2015", "6. – 12. Juli 2015", "24. Dezember 2015" */
export function periodTitle({ span, from, to }: Period): string {
  if (span === 'year') return String(Number(from.slice(0, 4)))
  if (span === 'month') return `${MONTH_NAMES[Number(from.slice(5, 7)) - 1]} ${Number(from.slice(0, 4))}`
  if (span === 'day') return long(from)
  const sameYear = from.slice(0, 4) === to.slice(0, 4)
  return `${from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}.` : long(from, !sameYear)} – ${long(to)}`
}

/** What the lists of the back and forward buttons call it. */
export function calendarTitle(place: CalendarPlace): string {
  const day = dayIn(place)
  if (place.mode === 'list') return tr('common.events')
  return periodTitle(periodOf(place.mode === 'past' ? place.span : place.mode, day))
}
