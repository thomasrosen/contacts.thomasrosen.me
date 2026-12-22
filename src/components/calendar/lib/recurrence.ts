import { RRuleTemporal } from 'rrule-temporal'
import { Temporal } from 'temporal-polyfill'
import { EXACT, fuzzyFrom } from './approx'
import type { I18n } from './i18n'
import { addMonths, dateFrom, DAY, dayFrom, dayOf, isoMinutes, minutesFrom, monthStart, weekdayOf } from './time'
import type { CalendarEvent, CalendarSource, Occurrence } from './types'

const CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']

/** The clock on the wall, written as if it were UTC: rules then never shift with daylight saving time. */
const zoned = (min: number) => Temporal.PlainDateTime.from(isoMinutes(min)).toZonedDateTime('UTC')
const fromZoned = (z: { epochMilliseconds: number }) => z.epochMilliseconds / 60000

const rules = new Map<string, RRuleTemporal>()
function ruleOf(e: CalendarEvent, start: number) {
  const key = `${e.start}|${e.rrule}`
  let r = rules.get(key)
  if (!r) rules.set(key, (r = new RRuleTemporal({ rruleString: e.rrule!, dtstart: zoned(start) as never })))
  return r
}

/** How long an event without an end is drawn. */
const DEFAULT_LENGTH = 60

function occurrence(e: CalendarEvent, color: string, start: number, length: number, allDay: boolean): Occurrence {
  return {
    key: e.rrule ? `${e.id}@${start}` : e.id,
    event: e,
    color,
    allDay,
    recurring: !!e.rrule,
    start,
    end: start + length,
    fuzzyStart: allDay ? EXACT : fuzzyFrom(e.startApprox),
    fuzzyEnd: allDay ? EXACT : fuzzyFrom(e.endApprox),
  }
}

/** Every date of the events that touches [from, to), in minutes. Series are worked out by rrule-temporal. */
export function expand(events: CalendarEvent[], sources: CalendarSource[], from: number, to: number): Occurrence[] {
  const colors = new Map(sources.map((s) => [s.id, s.color]))
  const out: Occurrence[] = []
  for (const e of events) {
    // dates of which the day isn't known belong only into the timeline
    if (e.start.length < 10) continue
    const allDay = e.start.length === 10
    const start = minutesFrom(e.start)
    const length = allDay ? (dayFrom(e.end ?? e.start) + 1) * DAY - start : Math.max(5, (e.end && e.end.length > 10 ? minutesFrom(e.end) : start + DEFAULT_LENGTH) - start)
    const color = colors.get(e.calendar) ?? '#888'
    const push = (s: number) => {
      const o = occurrence(e, color, s, length, allDay)
      if (o.start - o.fuzzyStart.before < to && o.end + o.fuzzyEnd.after > from) out.push(o)
    }
    if (!e.rrule) push(start)
    else {
      const gone = new Set(e.exdates?.map((x) => x.slice(0, 10)))
      if (start >= to) continue
      for (const z of ruleOf(e, start).between(zoned(from - length - DAY) as never, zoned(to) as never, true)) {
        if (!gone.has(z.toPlainDate().toString())) push(fromZoned(z))
      }
    }
  }
  return out.sort(byStart)
}

/** All-day first, then by start, the longer one first. */
export const byStart = (a: Occurrence, b: Occurrence) => Number(b.allDay) - Number(a.allDay) || a.start - b.start || b.end - a.end || (a.event.title < b.event.title ? -1 : 1)

/**
 * The dates of a set of events, worked out month by month when they are asked for and kept. Views that
 * scroll without an end ask it for each week or day they show.
 */
export class OccurrenceIndex {
  private months = new Map<number, Occurrence[]>()
  private singles?: Map<number, Occurrence[]>
  private series: CalendarEvent[]
  private events: CalendarEvent[]
  private sources: CalendarSource[]
  constructor(events: CalendarEvent[], sources: CalendarSource[]) {
    this.events = events.filter((e) => !e.rrule)
    this.series = events.filter((e) => e.rrule)
    this.sources = sources
  }
  private month(m: number) {
    let list = this.months.get(m)
    if (list) return list
    if (!this.singles) {
      this.singles = new Map()
      for (const o of expand(this.events, this.sources, -Infinity, Infinity)) {
        const last = dayOf(o.end + o.fuzzyEnd.after)
        for (let at = monthStart(dayOf(o.start - o.fuzzyStart.before)); at <= last; at = addMonths(at, 1)) {
          const known = this.singles.get(at)
          if (known) known.push(o)
          else this.singles.set(at, [o])
        }
      }
    }
    list = [...(this.singles.get(m) ?? []), ...expand(this.series, this.sources, m * DAY, addMonths(m, 1) * DAY)]
    this.months.set(m, list)
    return list
  }
  /** Those that touch the days from `first` to `last` (both included). */
  days(first: number, last = first): Occurrence[] {
    const found = new Map<string, Occurrence>()
    for (let m = monthStart(first); m <= last; m = addMonths(m, 1)) {
      for (const o of this.month(m)) if (o.start - o.fuzzyStart.before < (last + 1) * DAY && o.end + o.fuzzyEnd.after > first * DAY) found.set(o.key, o)
    }
    return [...found.values()].sort(byStart)
  }
}

// ---------------------------------------------------------------- rules in the editor

export type Freq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY'
/** What the editor can set of a rule. */
export type RepeatRule = {
  freq: Freq
  interval: number
  /** Weekdays, 0 = Monday; empty: the one of the first date. */
  days: number[]
  /** In a month or year: by the date, or "on the third Thursday" (`nth`: 1–5, −1 for the last, with `days`). */
  by: 'date' | 'weekday'
  nth?: number
  /** Dates in the month; empty: the one of the first date. */
  monthDays: number[]
  /** Months of the year, 1–12; empty: the one of the first date. */
  months: number[]
  count?: number
  until?: string
}

const ALL = [0, 1, 2, 3, 4, 5, 6]
/** Groups of weekdays that stand for "day", "weekday" and "weekend day". */
export const DAY_SETS = { day: ALL, weekday: ALL.slice(0, 5), weekend: ALL.slice(5) }
/** The group that a choice of weekdays is, if it is one. */
export const daySet = (days: number[]) => (Object.keys(DAY_SETS) as (keyof typeof DAY_SETS)[]).find((k) => DAY_SETS[k].join() === days.join())

const numbers = (s?: string) => (s ? s.split(',').map(Number).filter(Number.isFinite).sort((a, b) => a - b) : [])

export function parseRule(rrule: string): RepeatRule {
  const p = Object.fromEntries(rrule.split(';').map((x) => x.split('=') as [string, string]))
  const byDay = p.BYDAY?.split(',') ?? []
  return {
    freq: (p.FREQ as Freq) ?? 'WEEKLY',
    interval: Number(p.INTERVAL ?? 1),
    days: byDay.map((d) => CODES.indexOf(d.slice(-2))).filter((d) => d >= 0).sort(),
    by: (p.FREQ === 'MONTHLY' || p.FREQ === 'YEARLY') && byDay.length ? 'weekday' : 'date',
    nth: Number(p.BYSETPOS ?? byDay[0]?.slice(0, -2)) || undefined,
    monthDays: numbers(p.BYMONTHDAY),
    months: numbers(p.BYMONTH),
    count: p.COUNT ? Number(p.COUNT) : undefined,
    until: p.UNTIL ? `${p.UNTIL.slice(0, 4)}-${p.UNTIL.slice(4, 6)}-${p.UNTIL.slice(6, 8)}` : undefined,
  }
}

/** Which one of its weekday in the month a day is: 1–4, or −1 for the last. */
export function nthWeekday(day: number) {
  const d = dateFrom(day)
  return d.day > 28 || (d.day > 21 && d.day + 7 > d.daysInMonth) ? -1 : Math.ceil(d.day / 7)
}

export function buildRule(r: RepeatRule, start: string) {
  const day = dayFrom(start), date = dateFrom(day)
  const parts: Record<string, string | number | undefined> = { FREQ: r.freq, INTERVAL: r.interval > 1 ? r.interval : undefined }
  const codes = (days: number[]) => [...days].sort().map((d) => CODES[d]).join(',')
  if (r.freq === 'WEEKLY' && r.days.length) parts.BYDAY = codes(r.days)
  if (r.freq === 'YEARLY' && (r.months.length || r.by === 'weekday')) parts.BYMONTH = r.months.length ? r.months.join(',') : date.month
  if (r.freq === 'MONTHLY' || r.freq === 'YEARLY') {
    if (r.by === 'weekday') {
      const days = r.days.length ? r.days : [weekdayOf(day)], nth = r.nth ?? nthWeekday(day)
      if (days.length === 1) parts.BYDAY = `${nth}${CODES[days[0]]}`
      else Object.assign(parts, { BYDAY: codes(days), BYSETPOS: nth })
    } else if (r.freq === 'MONTHLY' && r.monthDays.length) parts.BYMONTHDAY = r.monthDays.join(',')
    else if (r.freq === 'YEARLY' && r.months.length) parts.BYMONTHDAY = date.day
  }
  if (r.count) parts.COUNT = r.count
  else if (r.until) parts.UNTIL = `${r.until.replaceAll('-', '')}T235959Z`
  return Object.entries(parts).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${v}`).join(';')
}

/** A rule as a sentence: "Every 2 weeks on Tuesday and Thursday until 1 Mar 2027". */
export function ruleText(rrule: string, start: string, { t, day, list, weekdayName, monthName, mediumDay }: I18n) {
  const r = parseRule(rrule), first = dayFrom(start), date = dateFrom(first), text = t.repeat
  const unit = text.units[r.freq]
  const nth = () => {
    const days = r.days.length ? r.days : [weekdayOf(first)], set = daySet(days)
    return text.onNth(r.nth ?? nthWeekday(first), set ? text.sets[set] : list(days.map((d) => weekdayName(d))))
  }
  const on = () => {
    switch (r.freq) {
      case 'DAILY':
        return ''
      case 'WEEKLY':
        if (daySet(r.days) === 'weekday') return text.weekdays
        return text.onDays(list((r.days.length ? r.days : [weekdayOf(first)]).map((d) => weekdayName(d))))
      case 'MONTHLY':
        return r.by === 'weekday' ? nth() : text.onMonthDays(r.monthDays.length ? r.monthDays : [date.day], list)
      case 'YEARLY': {
        if (r.by === 'date' && (!r.months.length || r.months.join() === String(date.month))) return text.onYearDay(day(first, { day: 'numeric', month: 'long' }))
        return `${text.inMonths(list((r.months.length ? r.months : [date.month]).map((m) => monthName(m))))} ${r.by === 'weekday' ? nth() : text.onMonthDays([date.day], list)}`
      }
    }
  }
  return text.sentence(r.interval === 1 ? unit.each : unit.many(r.interval), on(), r.count ? `, ${text.times(r.count)}` : r.until ? text.until(mediumDay(dayFrom(r.until))) : '').replace(' ,', ',')
}

/** The next dates of an event, from a day on. */
export function nextDates(e: CalendarEvent, from: number, n: number) {
  const start = minutesFrom(e.start)
  if (!e.rrule) return [dayOf(start)]
  const out: number[] = []
  let z = ruleOf(e, start).next(zoned(from * DAY) as never, true)
  while (z && out.length < n) {
    out.push(dayOf(fromZoned(z)))
    z = ruleOf(e, start).next(z as never)
  }
  return out
}
