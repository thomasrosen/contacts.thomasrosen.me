import type * as Y from 'yjs'
import { calendarFilter } from '@/model/calendarFilter'
import { wordSearch } from '@/model/events'
import { FactCalendar } from '@/model/factCalendar'
import type { Fact } from '@/model/facts'
import type { Filter } from '@/model/filter'
import type { HolidayChoice } from '@/model/holidays'
import { val } from '@/model/ops'
import { changedHolidays, type AnyHoliday } from '@/model/ownHolidays'
import { dayText, specialDaysOf, type ListKind, type SpecialDay } from '@/model/specialDays'
import { byStart, expand } from './calendar/lib/recurrence'
import { addMonths, DAY, dayFrom, dayOf, isoDay, monthStart } from './calendar/lib/time'
import type { Occurrence } from './calendar/lib/types'
import { COLORS, occurrenceOf, wholeDays } from './eventOccurrence'

/** Whose or what an entry is, to open it. */
export type Item = { kind: 'event'; id: string; /** its own date can be changed by carrying it */ movable: boolean } | { kind: 'day'; day: SpecialDay } | { kind: 'holiday'; holiday: AnyHoliday } | { kind: 'fact'; fact: Fact }

/**
 * Everything the calendar shows, asked for by days and worked out month by month: events of which the day
 * is known, special days in any year and holidays. An event that is repeated appears on all its dates.
 */
export class CalendarItems {
  private months = new Map<number, Occurrence[]>()
  private single = new Map<number, Occurrence[]>()
  private series: Occurrence[] = []
  private items = new Map<string, Item>()
  private doc: Y.Doc
  private keep: ReturnType<typeof calendarFilter>
  private query: string
  readonly facts: FactCalendar
  private holidays: HolidayChoice

  constructor(doc: Y.Doc, filter: Filter, hidden: ListKind[], holidays: HolidayChoice) {
    this.doc = doc
    this.keep = calendarFilter(doc, filter, hidden)
    this.query = filter.query
    this.facts = new FactCalendar(this.keep.facts())
    this.holidays = holidays
    for (const e of this.keep.events()) {
      const o = occurrenceOf(e), rrule = val(e.t, 'rrule').trim()
      if (!o) continue
      if (rrule) this.series.push({ ...o, event: { ...o.event, rrule } })
      else {
        this.items.set(o.key, { kind: 'event', id: e.id, movable: true })
        for (let m = monthStart(dayOf(o.start - o.fuzzyStart.before)); m <= dayOf(o.end + o.fuzzyEnd.after - 1); m = addMonths(m, 1)) {
          const list = this.single.get(m)
          if (list) list.push(o)
          else this.single.set(m, [o])
        }
      }
    }
  }

  /** What is behind an entry. */
  item(o: Occurrence) {
    return this.items.get(o.key)
  }

  private repeated(from: number, to: number): Occurrence[] {
    return this.series.flatMap((s) => {
      let dates: Occurrence[]
      try {
        dates = expand([s.event], [], from, to)
      } catch {
        // a rule from another calendar that can't be read: its first date
        dates = s.start < to && s.end > from ? [s] : []
      }
      return dates.map((o) => {
        this.items.set(o.key, { kind: 'event', id: s.event.id, movable: false })
        return { ...o, color: s.color, recurring: true }
      })
    })
  }

  private month(m: number) {
    let list = this.months.get(m)
    if (list) return list
    const next = addMonths(m, 1), from = isoDay(m), to = isoDay(next - 1)
    list = [...(this.single.get(m) ?? []), ...this.repeated(m * DAY, next * DAY)]
    for (const d of this.keep.days(specialDaysOf(this.doc, Number(from.slice(0, 4))))) {
      if (d.start.length < 10 || d.start < from || d.start > to) continue
      const title = d.what === 'Datum' ? d.title : `${d.title} · ${dayText(this.doc, d.what)}`
      this.items.set(d.id, { kind: 'day', day: d })
      list.push(wholeDays(d.id, title, COLORS[d.kind], d.start))
    }
    const year = Number(from.slice(0, 4))
    // those that began in the year before may go on
    for (const f of [...this.facts.daysOf(year - 1), ...this.facts.daysOf(year)]) {
      if (f.start > to || (f.end || f.start) < from) continue
      this.items.set(f.id, { kind: 'fact', fact: f.fact })
      const o = wholeDays(f.id, f.title, COLORS.fact, f.start, f.end || f.start)
      list.push({ ...o, event: { ...o.event, pick: f.fact.id } })
    }
    if (!this.keep.narrowed) {
      const found = wordSearch(this.query)
      for (const h of changedHolidays(this.doc, from, to, this.holidays)) {
        if (!found([h.name])) continue
        this.items.set(h.id, { kind: 'holiday', holiday: h })
        list.push({ ...wholeDays(h.id, h.name, COLORS.holiday, h.date), rank: 1 })
      }
    }
    this.months.set(m, list)
    return list
  }

  /** All of it that can be chosen, of any time. */
  picks() {
    return [...this.keep.events().filter((e) => occurrenceOf(e)).map((e) => e.id), ...this.facts.onDays().map((f) => f.id)]
  }

  /** What is about whole months, by the first day of the month; what is about a year stands at its January. */
  notes(): Map<number, { key: string; title: string }[]> {
    const out = new Map<number, { key: string; title: string }[]>()
    const add = (month: string, facts: Fact[]) => {
      const m = dayFrom(`${month}-01`)
      out.set(m, [...(out.get(m) ?? []), ...facts.map((f) => ({ key: f.id, title: f.text }))])
    }
    for (const [y, facts] of this.facts.byYear) add(`${y}-01`, facts)
    for (const [m, facts] of this.facts.byMonth) add(m, facts)
    return out
  }

  days(first: number, last = first): Occurrence[] {
    const found = new Map<string, Occurrence>()
    for (let m = monthStart(first); m <= last; m = addMonths(m, 1))
      for (const o of this.month(m)) if (o.start - o.fuzzyStart.before < (last + 1) * DAY && o.end + o.fuzzyEnd.after > first * DAY) found.set(o.key, o)
    return [...found.values()].sort(byStart)
  }
}
