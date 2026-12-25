import { createContext, use } from 'react'
import { DAY, dateFrom, HOUR, minuteOfDay, today } from './time'

/**
 * Every word the calendar shows. A further language is one more object of this type; plural forms and
 * word order are up to the functions in it. Names of days and months come from the browser (Intl).
 */
export type Messages = {
  today: string
  tomorrow: string
  yesterday: string
  now: string
  allDay: string
  week: (n: number) => string
  more: (n: number) => string
  repeats: string
  newEvent: string
  noEvents: string
  search: string
  clear: string
  close: string
  back: string
  edit: string
  done: string
  delete: string
  previous: string
  next: string
  views: { month: string; week: string; days: string; day: string; list: string; timeline: string; past: string }
  view: string
  calendars: string
  showAll: string
  hideAll: string
  event: {
    title: string
    starts: string
    ends: string
    approx: string
    exact: string
    repeat: string
    location: string
    openMap: string
    guests: string
    addGuest: string
    host: string
    alert: string
    noAlert: string
    alertBefore: (duration: string) => string
    atStart: string
    calendar: string
    notes: string
    addNote: string
    more: string
    less: string
    declined: string
    tentative: string
    parts: string
  }
  duration: { days: (n: number) => string; hours: (n: number) => string; minutes: (n: number) => string; weeks: (n: number) => string; months: (n: number) => string; years: (n: number) => string; short: Record<'h' | 'd' | 'w' | 'm' | 'y', string> }
  date: { d: string; m: string; y: string; day: string; month: string; year: string; pick: string; device: string }
  approx: { before: string; after: string; earlier: (d: string) => string; later: (d: string) => string; both: (d: string) => string }
  repeat: {
    never: string
    custom: string
    frequency: string
    every: string
    on: string
    ends: string
    onDate: string
    after: string
    times: (n: number) => string
    units: Record<'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY', { name: string; each: string; many: (n: number) => string }>
    /** The whole rule as a sentence, from its parts. */
    sentence: (every: string, on: string, end: string) => string
    onDays: (days: string) => string
    weekdays: string
    onMonthDays: (days: number[], list: (xs: string[]) => string) => string
    inMonths: (months: string) => string
    /** Groups of weekdays: "the first weekday of the month". */
    sets: { day: string; weekday: string; weekend: string }
    /** Two ways to say when: by dates, or by "the third Thursday". */
    each: string
    onThe: string
    nth: (nth: number) => string
    weekday: string
    onNth: (nth: number, weekday: string) => string
    onYearDay: (date: string) => string
    until: (date: string) => string
    upcoming: string
  }
  timeline: { zoomIn: string; zoomOut: string; all: string; legend: string; scale: string }
}

const n = (one: string, other: string) => (x: number) => `${x} ${x === 1 ? one : other}`
const ORDINAL = new Intl.PluralRules('en', { type: 'ordinal' })
const nth = (x: number) => `${x}${{ one: 'st', two: 'nd', few: 'rd', other: 'th', zero: 'th', many: 'th' }[ORDINAL.select(x)]}`

export const en: Messages = {
  today: 'Today',
  tomorrow: 'Tomorrow',
  yesterday: 'Yesterday',
  now: 'Now',
  allDay: 'all-day',
  week: (x) => `W${x}`,
  more: n('more event', 'more events'),
  repeats: 'Repeats',
  newEvent: 'New event',
  noEvents: 'No events',
  search: 'Search',
  clear: 'Clear',
  close: 'Close',
  back: 'Back',
  edit: 'Edit',
  done: 'Done',
  delete: 'Delete event',
  previous: 'Previous',
  next: 'Next',
  views: { month: 'Month', week: 'Week', days: 'Days', day: 'Day', list: 'List', timeline: 'Timeline', past: 'Look back' },
  view: 'View',
  calendars: 'Calendars',
  showAll: 'Show all',
  hideAll: 'Hide all',
  event: {
    title: 'Title',
    starts: 'Starts',
    ends: 'Ends',
    approx: 'Approximate',
    exact: 'Exact',
    repeat: 'Repeat',
    location: 'Location',
    openMap: 'Open map',
    guests: 'Guests',
    addGuest: 'Add guest',
    host: 'Host',
    alert: 'Alert',
    noAlert: 'None',
    alertBefore: (d) => `${d} before`,
    atStart: 'At start',
    calendar: 'Calendar',
    notes: 'Notes',
    addNote: 'Add a note',
    more: 'Show more',
    less: 'Less',
    declined: 'Declined',
    tentative: 'Tentative',
    parts: 'Schedule',
  },
  duration: { days: n('day', 'days'), hours: (x) => `${x} h`, minutes: (x) => `${x} min`, weeks: n('week', 'weeks'), months: n('month', 'months'), years: n('year', 'years'), short: { h: 'h', d: 'd', w: 'w', m: 'mo', y: 'y' } },
  date: { d: 'DD', m: 'MM', y: 'YYYY', day: 'Day (can stay empty)', month: 'Month (can stay empty)', year: 'Year', pick: 'Choose in the calendar', device: 'Device calendar' },
  approx: { before: 'Earlier (−)', after: 'Later (+)', earlier: (d) => `up to ${d} earlier`, later: (d) => `up to ${d} later`, both: (d) => `± ${d}` },
  repeat: {
    never: 'Never',
    custom: 'Custom…',
    frequency: 'Frequency',
    every: 'Every',
    on: 'On',
    ends: 'Ends',
    onDate: 'On date',
    after: 'After',
    times: n('time', 'times'),
    units: {
      DAILY: { name: 'Daily', each: 'Every day', many: (x) => `Every ${x} days` },
      WEEKLY: { name: 'Weekly', each: 'Every week', many: (x) => `Every ${x} weeks` },
      MONTHLY: { name: 'Monthly', each: 'Every month', many: (x) => `Every ${x} months` },
      YEARLY: { name: 'Yearly', each: 'Every year', many: (x) => `Every ${x} years` },
    },
    sentence: (every, on, end) => [every, on, end].filter(Boolean).join(' '),
    onDays: (days) => `on ${days}`,
    weekdays: 'from Monday to Friday',
    onMonthDays: (days, list) => `on the ${list(days.map(nth))}`,
    inMonths: (months) => `in ${months}`,
    sets: { day: 'day', weekday: 'weekday', weekend: 'weekend day' },
    each: 'Dates',
    onThe: 'On the …',
    nth: (x) => (x < 0 ? 'last' : ['first', 'second', 'third', 'fourth', 'fifth'][x - 1]),
    weekday: 'Day of the week',
    onNth: (x, weekday) => `on the ${en.repeat.nth(x)} ${weekday}`,
    onYearDay: (date) => `on ${date}`,
    until: (date) => `until ${date}`,
    upcoming: 'Upcoming',
  },
  timeline: { zoomIn: 'Zoom in', zoomOut: 'Zoom out', all: 'Fit all', legend: 'Legend', scale: 'Scale' },
}

/** The words together with everything that depends on the language: dates, times, lists. */
export function createI18n(locale: string, t: Messages) {
  const formats = new Map<string, Intl.DateTimeFormat>()
  /** Formats a day with Intl. */
  const day = (d: number, options: Intl.DateTimeFormatOptions) => {
    const key = JSON.stringify(options)
    let f = formats.get(key)
    if (!f) formats.set(key, (f = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' })))
    return f.format(d * DAY * 60000)
  }
  const dateOrder = new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(0).flatMap((p) => ({ day: ['d'], month: ['m'], year: ['y'] })[p.type as string] ?? []) as ('d' | 'm' | 'y')[]
  const lists = new Intl.ListFormat(locale, { type: 'conjunction' })
  const weekday = (d: number, style: 'long' | 'short' | 'narrow' = 'long') => day(d, { weekday: style })
  return {
    locale,
    t,
    day,
    weekday,
    /** In which order the parts of a date are written. */
    dateOrder,
    /** The weekday by its number, 0 = Monday (1970-01-05 was one). */
    weekdayName: (i: number, style: 'long' | 'short' | 'narrow' = 'long') => weekday(4 + i, style),
    /** A month by its number, 1–12. */
    monthName: (m: number, style: 'long' | 'short' = 'long') => day(Date.UTC(2000, m - 1, 1) / (DAY * 60000), { month: style }),
    month: (d: number, style: 'long' | 'short' = 'long') => day(d, { month: style }).replace('.', ''),
    monthYear: (d: number) => day(d, { month: 'long', year: 'numeric' }),
    /** "Thursday, 24 December", with the year if it isn't this one */
    longDay: (d: number) => day(d, { weekday: 'long', day: 'numeric', month: 'long', ...(dateFrom(d).year !== dateFrom(today()).year && { year: 'numeric' }) }),
    mediumDay: (d: number) => day(d, { day: 'numeric', month: 'short', year: 'numeric' }),
    /** "Today", "Tomorrow", "Yesterday", else nothing */
    relativeDay: (d: number, now = today()) => ({ [-1]: t.yesterday, 0: t.today, 1: t.tomorrow })[d - now],
    duration: (min: number) => {
      const d = Math.floor(min / DAY), h = Math.floor((min % DAY) / HOUR), m = minuteOfDay(min) % HOUR
      return [d && t.duration.days(d), h && t.duration.hours(h), m && t.duration.minutes(m)].filter(Boolean).join(' ')
    },
    list: (xs: string[]) => lists.format(xs),
    number: (x: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(x),
  }
}
export type I18n = ReturnType<typeof createI18n>

export const I18nContext = createContext<I18n>(createI18n('en-GB', en))
export const useI18n = () => use(I18nContext)
