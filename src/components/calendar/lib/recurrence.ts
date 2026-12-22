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
export type RepeatRule = { freq: Freq; interval: number; days: number[]; monthly: 'date' | 'weekday'; nth?: number; count?: number; until?: string }

export function parseRule(rrule: string): RepeatRule {
  const p = Object.fromEntries(rrule.split(';').map((x) => x.split('=') as [string, string]))
  const byDay = p.BYDAY?.split(',') ?? []
  return {
    freq: (p.FREQ as Freq) ?? 'WEEKLY',
    interval: Number(p.INTERVAL ?? 1),
    days: byDay.map((d) => CODES.indexOf(d.slice(-2))).filter((d) => d >= 0),
    monthly: p.FREQ === 'MONTHLY' && byDay.length ? 'weekday' : 'date',
    nth: Number(byDay[0]?.slice(0, -2)) || undefined,
    count: p.COUNT ? Number(p.COUNT) : undefined,
    until: p.UNTIL ? `${p.UNTIL.slice(0, 4)}-${p.UNTIL.slice(4, 6)}-${p.UNTIL.slice(6, 8)}` : undefined,
  }
}

/** Which one of its weekday in the month a day is: 1–4, or −1 for the last. */
function nthWeekday(day: number) {
  const d = dateFrom(day)
  return d.day > 28 || (d.day > 21 && d.day + 7 > d.daysInMonth) ? -1 : Math.ceil(d.day / 7)
}

export function buildRule(r: RepeatRule, start: string) {
  const day = dayFrom(start)
  const byDay = r.freq === 'WEEKLY' && r.days.length ? [...r.days].sort().map((d) => CODES[d]).join(',') : r.freq === 'MONTHLY' && r.monthly === 'weekday' ? `${nthWeekday(day)}${CODES[weekdayOf(day)]}` : ''
  return [`FREQ=${r.freq}`, r.interval > 1 && `INTERVAL=${r.interval}`, byDay && `BYDAY=${byDay}`, r.count && `COUNT=${r.count}`, r.until && !r.count && `UNTIL=${r.until.replaceAll('-', '')}T235959Z`].filter(Boolean).join(';')
}

/** A rule as a sentence: "Every 2 weeks on Tuesday and Thursday until 1 Mar 2027". */
export function ruleText(rrule: string, start: string, { t, day, list, weekdayName, mediumDay }: I18n) {
  const r = parseRule(rrule), first = dayFrom(start), text = t.repeat
  const unit = text.units[r.freq]
  const on = () => {
    switch (r.freq) {
      case 'DAILY':
        return ''
      case 'WEEKLY':
        if (r.days.length === 5 && Math.max(...r.days) === 4) return text.weekdays
        return text.onDays(list((r.days.length ? [...r.days].sort() : [weekdayOf(first)]).map((d) => weekdayName(d))))
      case 'MONTHLY':
        return r.monthly === 'weekday' ? text.onNth(r.nth ?? nthWeekday(first), weekdayName(r.days[0] ?? weekdayOf(first))) : text.onMonthDay(dateFrom(first).day)
      case 'YEARLY':
        return text.onYearDay(day(first, { day: 'numeric', month: 'long' }))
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
