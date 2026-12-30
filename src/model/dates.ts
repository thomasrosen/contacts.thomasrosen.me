/*
 * The dates of a person or an organisation (props `date`, the label says which one: "Geburtstag",
 * "Gegründet" …) in words: the date itself, how long ago or how old, and whether the day comes
 * round again soon. Works with dates of which only a part is known and with approximate ones.
 */
import { tr } from '../i18n'
import { approxDays, approxOf, EXACT, formatApproxDate, formatPartialDate, isApprox, MONTH_NAMES, parseDateParts, type Approx, type DateParts, type PartialDate } from './period'

export type OwnDate = { id: string; label: string; value: string; approx: Approx }
export type DateInWords = { date: string; note: string; soon: string }

/** Where something begins and where it ends; both have their fixed place in the list. */
const FIRST = ['geburtstag', 'gegründet'], LAST = ['todestag', 'aufgelöst']
/** Days people celebrate every year. */
const YEARLY = ['geburtstag', 'hochzeitstag', 'jahrestag', 'jubiläum']
const SOON_DAYS = 30

/** How a date's label reads; imported contacts bring "nameday" along. */
export const dateLabel = (label: string) => (/^name[ -]?day$/i.test(label.trim()) ? 'Namenstag' : label.trim())

const keyOf = (d: OwnDate) => d.label.trim().toLowerCase()
/** 1604 is Apple's marker for "year left out" */
const partsOf = (d: OwnDate): DateParts => {
  const p = parseDateParts(d.value)
  return p.y === 1604 ? { ...p, y: undefined } : p
}
const dated = (d: OwnDate | undefined): { p: PartialDate; approx: Approx } | null => {
  const p = d && partsOf(d)
  // a day without its month doesn't narrow it down
  return p?.y ? { p: { y: p.y, m: p.m, d: p.m && p.d }, approx: approxOf(d!.approx, p) } : null
}

/** First and last day a date can mean. */
function bounds({ p, approx }: { p: PartialDate; approx: Approx }): [Date, Date] {
  // days are given apart from months
  const split = (n: number) => (approxDays(n) ? { months: 0, days: approxDays(n) } : { months: n, days: 0 })
  const before = split(approx.earlier), after = split(approx.later)
  const from = new Date(p.y, (p.m ?? 1) - 1 - before.months, (p.d ?? 1) - before.days)
  const to = p.d ? new Date(p.y, p.m! - 1 + after.months, p.d + after.days) : new Date(p.y, (p.m ?? 12) + after.months, 0)
  return [from, to]
}
/** The first day a date can mean ("≈" included) as "1990-10-04", '' without a year. */
export function firstDay(value: string, approx: Approx): string {
  const d = dated({ id: '', label: '', value, approx }), from = d && bounds(d)[0]
  return from ? `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-${String(from.getDate()).padStart(2, '0')}` : ''
}
const fullYears = (a: Date, b: Date) => b.getFullYear() - a.getFullYear() - (b.getMonth() < a.getMonth() || (b.getMonth() === a.getMonth() && b.getDate() < a.getDate()) ? 1 : 0)

/** Full years between two dates as [fewest, most]; null when the second can only be before the first. */
function yearsBetween(a: [Date, Date], b: [Date, Date]): [number, number] | null {
  const most = fullYears(a[0], b[1])
  return most < 0 ? null : [Math.max(0, fullYears(a[1], b[0])), most]
}
/** "36 Jahre", "1 Jahr", "35–40 Jahren", "weniger als 1 Jahr" */
function yearsText([lo, hi]: [number, number], dative = false) {
  if (!hi) return tr(dative ? 'dates.of-under-a-year' : 'dates.under-a-year')
  if (lo === hi) return tr(dative ? 'dates.of-years' : 'dates.duration-years', { n: hi })
  if (lo) return tr(dative ? 'dates.of-years-range' : 'dates.years-range', { a: lo, b: hi })
  return tr(dative ? 'dates.of-at-most-years' : 'dates.at-most-years', { n: hi })
}

/** Days until the day comes round again, 0 = today. The 29th of February counts as the 1st of March in other years. */
function daysUntil(m: number, d: number, today: Date): { days: number; year: number } {
  const at = (y: number) => Math.round((Date.UTC(y, m - 1, d) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000)
  const y = today.getFullYear(), days = at(y)
  return days >= 0 ? { days, year: y } : { days: at(y + 1), year: y + 1 }
}

/** One of the dates in words; `all` are all dates of the same contact (an age ends with the day of death). */
export function dateInWords(d: OwnDate, all: OwnDate[], now = new Date()): DateInWords {
  const p = partsOf(d), key = keyOf(d), full = dated(d)
  const find = (label: string) => dated(all.find((x) => keyOf(x) === label && parseDateParts(x.value).y))
  const date = full && isApprox(full.approx) ? formatApproxDate(full.p, full.approx) : formatPartialDate(p, MONTH_NAMES)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const over = LAST.some((label) => all.some((x) => keyOf(x) === label && x.value))

  let note = ''
  const start = key === 'todestag' ? find('geburtstag') : key === 'aufgelöst' ? find('gegründet') : null
  const lasted = full && start && yearsBetween(bounds(start), bounds(full))
  const ago = full && yearsBetween(bounds(full), [today, today])
  if (lasted) note = tr(key === 'todestag' ? 'dates.aged' : 'dates.after', { x: yearsText(lasted, true) })
  else if (FIRST.includes(key)) note = !ago || over ? '' : key === 'geburtstag' ? tr('dates.age', { x: yearsText(ago) }) : tr('dates.exists-for', { x: yearsText(ago, true) })
  else if (ago) note = tr('dates.ago', { x: yearsText(ago, true) })

  let soon = ''
  if (YEARLY.includes(key) && !over && p.m && p.d && !isApprox(full?.approx ?? EXACT)) {
    const { days, year } = daysUntil(p.m, p.d, today)
    const n = p.y ? year - p.y : 0
    if (days <= SOON_DAYS && (!p.y || n > 0)) {
      const when = days === 0 ? tr('common.today-lower') : days === 1 ? tr('common.tomorrow-lower') : tr('common.in-days', { days, n: days })
      soon = !n ? when : key === 'geburtstag' ? tr('dates.turns', { when, n }) : tr('dates.anniversary', { when, n })
    }
  }
  return { date, note, soon }
}

/** In the order they happened: birth first, death last; those without a year before the end. */
export function sortDates(dates: OwnDate[]): OwnDate[] {
  const rank = (d: OwnDate) => {
    if (FIRST.includes(keyOf(d))) return -Infinity
    if (LAST.includes(keyOf(d))) return Infinity
    const full = dated(d)
    return full ? bounds(full)[0].getTime() : Number.MAX_VALUE
  }
  return dates.map((d, i) => ({ d, i, r: rank(d) })).sort((a, b) => (a.r === b.r ? a.i - b.i : a.r < b.r ? -1 : 1)).map((x) => x.d)
}
