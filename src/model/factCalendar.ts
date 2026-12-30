import { daysBetween, isFullDate, type Dated } from './events'
import type { Fact } from './facts'
import { parseDateParts } from './period'

/*
 * Where facts stand in the calendar, by the time they are about (factWhen.ts). Only what is about a few
 * days stands on days. A month, or a season, stands once at each of its months, a year at the year:
 * so nothing is repeated on every single day. "Seit 2021" stands where it begins, "bis März" where it ends.
 */

export type FactPlace = {
  /** the first and the last day */
  days?: [string, string]
  /** "05-03": every year on that day */
  yearly?: string
  /** "2027-01" */
  months: string[]
  years: number[]
}

const pad = (n: number) => String(n).padStart(2, '0')
/** More days than these are a part of the month, more months a part of the year, more years only their first one. */
const DAYS = 7, MONTHS = 6, YEARS = 5

export function placeOf({ start, end }: { start: string; end: string }): FactPlace | null {
  const from = start || end, to = end || start, a = parseDateParts(from), b = parseDateParts(to)
  if (!from) return null
  if (!a.y || !b.y) return a.m && a.d ? { yearly: `${pad(a.m)}-${pad(a.d)}`, months: [], years: [] } : null
  if (to < from) return null
  if (isFullDate(from) && isFullDate(to) && (daysBetween(from, to) ?? DAYS) < DAYS) return { days: [from, to], months: [], years: [] }
  if (a.m && b.m) {
    const first = a.y * 12 + a.m - 1, count = b.y * 12 + b.m - first
    if (count <= MONTHS) return { months: Array.from({ length: count }, (_, i) => `${Math.floor((first + i) / 12)}-${pad(((first + i) % 12) + 1)}`), years: [] }
  }
  const count = b.y - a.y + 1
  return { months: [], years: count > YEARS ? [a.y] : Array.from({ length: count }, (_, i) => a.y! + i) }
}

/** A fact on its days, in the shape events have. */
export type FactDay = Dated & { id: string; title: string; fact: Fact }
const dayOf = (fact: Fact, start: string, end: string): FactDay => ({ id: `${fact.id}:${start}`, title: fact.text, fact, start, end: end === start ? '' : end, startApprox: '', endApprox: '' })

/** Facts by where they stand. */
export class FactCalendar {
  readonly byMonth = new Map<string, Fact[]>()
  readonly byYear = new Map<number, Fact[]>()
  private days = new Map<number, FactDay[]>()
  private yearly: { fact: Fact; day: string }[] = []

  constructor(facts: Fact[]) {
    const add = <K, V>(to: Map<K, V[]>, key: K, v: V) => void (to.get(key)?.push(v) ?? to.set(key, [v]))
    for (const f of facts) {
      const at = placeOf(f)
      if (!at) continue
      if (at.days) add(this.days, Number(at.days[0].slice(0, 4)), dayOf(f, ...at.days))
      if (at.yearly) this.yearly.push({ fact: f, day: at.yearly })
      for (const m of at.months) add(this.byMonth, m, f)
      for (const y of at.years) add(this.byYear, y, f)
    }
  }

  /** Those on days that begin in this year. */
  daysOf(year: number): FactDay[] {
    return [...(this.days.get(year) ?? []), ...this.yearly.flatMap(({ fact, day }) => (isFullDate(`${year}-${day}`) ? [dayOf(fact, `${year}-${day}`, `${year}-${day}`)] : []))]
  }

  /** Those that are about certain days, in any year. */
  onDays(): Fact[] {
    return [...new Set([...[...this.days.values()].flat(), ...this.yearly].map((d) => d.fact))]
  }

  /** The years that have some, without those that come round. */
  years(): number[] {
    return [...new Set([...this.days.keys(), ...this.byYear.keys(), ...[...this.byMonth.keys()].map((m) => Number(m.slice(0, 4)))])]
  }

  /** Everything in a stretch of time: in a week or on a day only what is about days. */
  within(from: string, to: string, days: boolean): Fact[] {
    const out = new Set<Fact>(), first = Number(from.slice(0, 4)), last = Number(to.slice(0, 4))
    if (!days) {
      if (from.slice(5) === '01-01') for (let y = first; y <= last; y++) for (const f of this.byYear.get(y) ?? []) out.add(f)
      for (const [m, facts] of this.byMonth) if (m >= from.slice(0, 7) && m <= to.slice(0, 7)) for (const f of facts) out.add(f)
    }
    for (let y = first - 1; y <= last; y++) for (const d of this.daysOf(y)) if (d.start <= to && (d.end || d.start) >= from) out.add(d.fact)
    return [...out]
  }
}
