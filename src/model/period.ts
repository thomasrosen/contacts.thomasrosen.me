/*
 * When a connection started and ended. Stored on the link as props `start` / `end`: an ISO 8601
 * date cut off after the last part that is known – "2023", "2023-10" or a full "2023-10-04".
 * - no end   → still ongoing (if there is a start)
 * - no start → only known when it ended
 * - neither  → no dates known
 * Missing parts count as the first (January, 1st) when calculating.
 *
 * No part is needed: the year may be left out ("--10-04", "--10", "---04" as in vCard), and so may the
 * month between a year and a day ("2023-XX-04" as in EDTF). Without a year a date can be shown and comes
 * round every year, but nothing is counted from it.
 *
 * Any date can be approximate, stored next to it as `approx` in years, in months with an "m" or in
 * days with a "d" (none = exact): "+5" = the real date lies up to 5 years after the given one, "-5" =
 * up to 5 years before it, "+2/-5" = between 5 years before and 2 years after it, "+3m" = up to 3
 * months after it, "+14d" = up to 14 days after it. Months only count when the date has a month, days
 * when it has a day. Older data stored the number without a sign; it then
 * meant "later" for a start and "earlier" for an end (see parseApprox).
 */

import { tr } from '../i18n'
import { dateText as formatPartialDate, dayOnly, dropYear } from '../i18n/when'

export { MONTH_NAMES } from '../i18n/when'
export { formatPartialDate }

/** The steps offered for "up to … later / earlier", in days, in months and in years. */
export const APPROX_DAYS = [1, 2, 3, 7, 14]
export const APPROX_MONTHS = [1, 2, 3, 6, 9]
export const APPROX_YEARS = [1, 2, 5, 10, 15, 20, 25, 50, 100]

/**
 * How approximate a date is: the real one lies up to `later` months after and up to `earlier` months
 * before it. Below one month it is days, each a hundredth (see daysAsApprox).
 */
export type Approx = { later: number; earlier: number }
export const EXACT: Approx = { later: 0, earlier: 0 }
export const daysAsApprox = (days: number) => days / 100
/** The days of an approximation below a month; 0 when it is given in months or years. */
export const approxDays = (months: number) => (Math.abs(months) < 1 ? Math.round(months * 100) : 0)
export const isApprox = (a?: Approx) => !!a && (a.later > 0 || a.earlier > 0)

/**
 * Months from a stored `approx` ("+2", "-5", "+2/-5", "+3m", "+3d"; '' = exact). `unsigned`: the direction of a
 * number stored without a sign (+1 later, -1 earlier), from before both directions were possible.
 */
export const parseApprox = (s: string | undefined, unsigned: 1 | -1 = 1): Approx => {
  const out = { ...EXACT }
  for (const part of (s ?? '').replace(/−/g, '-').replace(/\s/g, '').split('/')) {
    const [, number, unit] = /^(.*?)([dm]?)$/.exec(part)!
    const n = Math.round(Number(number)) * ({ d: daysAsApprox(1), m: 1 }[unit] ?? 12)
    if (!part || !Number.isFinite(n) || !n) continue
    const signed = /^[+-]/.test(part) ? n : n * unsigned
    if (signed > 0) out.later = signed
    else out.earlier = -signed
  }
  return out
}

const wholeYears = (months: number) => months % 12 === 0
const approxPart = (months: number) => (approxDays(months) ? `${approxDays(months)}d` : wholeYears(months) ? String(months / 12) : `${months}m`)
/** Stored form: "+5", "-5", "+2/-5", "+3m", "+3d", or '' when exact. */
export const approxString = (a: Approx) => [a.later ? `+${approxPart(a.later)}` : '', a.earlier ? `-${approxPart(a.earlier)}` : ''].filter(Boolean).join('/')

/** What of an approximation counts for a date: without a known day no days, without a month only whole years. */
export const approxOf = (a: Approx, { m, d }: DateParts): Approx => {
  const counts = (n: number) => (wholeYears(n) || (m && (d || !approxDays(n))) ? n : 0)
  return { later: counts(a.later), earlier: counts(a.earlier) }
}

/** Approximation of the start and the end of a period. */
export type PeriodApprox = { start?: Approx; end?: Approx }

/** The known parts of a date; any of them may be missing. */
export type DateParts = { y?: number; m?: number; d?: number }

/** "2023-10-04", "2023-10", "2023", "2023-XX-04", "--10-04", "--10", "---04" → its parts ({} when empty or unknown). A day may come without a month. */
export function parseDateParts(s: string | undefined): DateParts {
  const t = (s ?? '').trim()
  const full = /^(\d{4})(?:-?(\d{2})(?:-?(\d{2}))?)?$/.exec(t) ?? /^(\d{4})-(\d{2})-(\d{2})/.exec(t)
  const noYear = /^--(\d{2})(?:-?(\d{2}))?$/.exec(t)
  const noMonth = /^(?:(\d{4})-XX|--)-(\d{2})$/.exec(t)
  const ok = (m?: number, d?: number) => ({ m: m && m >= 1 && m <= 12 ? m : undefined, d: m && m >= 1 && m <= 12 && d && d >= 1 && d <= 31 ? d : undefined })
  if (full) return { y: Number(full[1]), ...ok(full[2] ? Number(full[2]) : undefined, full[3] ? Number(full[3]) : undefined) }
  if (noMonth) return { y: noMonth[1] ? Number(noMonth[1]) : undefined, d: Number(noMonth[2]) >= 1 && Number(noMonth[2]) <= 31 ? Number(noMonth[2]) : undefined }
  if (noYear) return ok(Number(noYear[1]), noYear[2] ? Number(noYear[2]) : undefined)
  return {}
}

/** The parts of a stored date, or null when none is known. */
export function knownParts(s: string | undefined): DateParts | null {
  const p = parseDateParts(s)
  return p.y || p.m || p.d ? p : parsePartialDate(s)
}

/** The stored form of date parts, whichever are known. No part at all → ''. */
export function toIsoDate({ y, m, d }: DateParts): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  if (!y && !m && !d) return ''
  const year = y ? String(y).padStart(4, '0') : '-'
  if (!m) return d ? `${year}-${y ? 'XX-' : '-'}${pad(d)}` : year
  return `${year}-${pad(m)}${d ? `-${pad(d)}` : ''}`
}

/** Days of a month (with a leap year when the year is unknown, so the 29th of February is allowed). */
export const daysInMonth = (m: number, y?: number) => new Date(y ?? 2000, m, 0).getDate()

export type PartialDate = { y: number; m?: number; d?: number }

export function parsePartialDate(s: string | undefined): PartialDate | null {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/.exec((s ?? '').trim())
  if (!m) return null
  const y = Number(m[1]), mo = m[2] ? Number(m[2]) : undefined, d = m[3] ? Number(m[3]) : undefined
  if (mo !== undefined && (mo < 1 || mo > 12)) return { y }
  return { y, m: mo, d }
}

export function toIsoPartial(p: PartialDate | null): string {
  if (!p) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return String(p.y).padStart(4, '0') + (p.m ? `-${pad(p.m)}` + (p.d ? `-${pad(p.d)}` : '') : '')
}

const monthIndex = (p: PartialDate) => p.y * 12 + ((p.m ?? 1) - 1)
/** the last month a date can mean: December when only the year is known */
const lastMonth = (p: PartialDate) => p.y * 12 + ((p.m ?? 12) - 1)
const nowPartial = (): PartialDate => {
  const d = new Date()
  return { y: d.getFullYear(), m: d.getMonth() + 1 }
}

/** Length in months: a range given in months counts both ends ("Juni – Sept." = 4 months). */
export function durationMonths(start: PartialDate | null, end: PartialDate | null): number | null {
  if (!start) return null
  const e = end ?? nowPartial()
  const inclusive = start.m && (e.m || !end) ? 1 : 0
  const n = monthIndex(e) - monthIndex(start) + inclusive
  return n >= 0 ? n : null
}

export function formatDuration(months: number) {
  const y = Math.floor(months / 12), m = months % 12
  const parts = [y && tr('dates.duration-years', { n: y }), m && tr('dates.duration-months', { n: m })].filter(Boolean)
  return parts.join(' ') || tr('dates.under-a-month')
}

/** The date that many months (or days, see Approx) later or earlier; without a month only whole years can be given. */
export const shift = (p: PartialDate, months: number): PartialDate => {
  const days = approxDays(months)
  if (days) {
    const x = new Date(Date.UTC(p.y, (p.m ?? 1) - 1, (p.d ?? 1) + days))
    return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() }
  }
  if (wholeYears(months)) return { ...p, y: p.y + months / 12 }
  const i = monthIndex(p) + months
  return { y: Math.floor(i / 12), m: (((i % 12) + 12) % 12) + 1 }
}

/**
 * A date that may be approximate: "2010", "2010…2015" when it lies up to 5 years after it (+5),
 * "2001…2026" when up to 25 years before (−25), "2005…2012" for +2/−5, "März…Sept. 2015" for months,
 * "20. … 23. Dez. 2026" for days.
 * The span can be kept within `[min, max]` (months, see monthIndex). Without a year there is none.
 */
export function formatApproxDate(parts: DateParts, approx: Approx = EXACT, min = -Infinity, max = Infinity) {
  if (!parts.y) return formatPartialDate(parts)
  const p: PartialDate = { ...parts, y: parts.y }
  const a = approxOf(approx, p)
  /** one edge of the span: the year for whole years, else month and year; null = the date itself */
  const edge = (months: number): PartialDate | null => {
    const q = shift(p, months)
    if (approxDays(months)) return q
    if (wholeYears(months)) {
      const y = months < 0 ? Math.min(p.y, Math.max(q.y, Math.floor(min / 12))) : Math.max(p.y, Math.min(q.y, Math.floor(max / 12)))
      return y === p.y ? null : { y }
    }
    const i = months < 0 ? Math.min(monthIndex(p), Math.max(monthIndex(q), min)) : Math.max(monthIndex(p), Math.min(monthIndex(q), max))
    return i === monthIndex(p) ? null : { y: Math.floor(i / 12), m: (i % 12) + 1 }
  }
  const lo = a.earlier ? edge(-a.earlier) : null, hi = a.later ? edge(a.later) : null
  if (!lo && !hi) return formatPartialDate(p)
  const from = lo ?? p, to = hi ?? p
  if (from.d && to.d && from.m === to.m && from.y === to.y) return `${dayOnly(from.d) || formatPartialDate(from)} … ${formatPartialDate(to)}`
  // the year once when both ends are months of the same one
  const first = formatPartialDate(from)
  return `${from.m && to.m && from.y === to.y ? dropYear(first) : first}${from.d && to.d ? ' … ' : '…'}${formatPartialDate(to)}`
}

/**
 * "Juni 2026 – heute · 6 Monate", "2020 – 2022 · 2 Jahre", "bis Sept. 2025", or '' when unknown.
 * Approximate dates show their span ("2001…2026"); the length then is the longest it can be
 * ("bis zu …"). Without the year of one of them there is no length: "26. Juli – heute".
 */
export function formatPeriod(startIso: string, endIso: string, approx: PeriodApprox = {}) {
  const from = knownParts(startIso), to = knownParts(endIso)
  if (!from && !to) return ''
  const start = parsePartialDate(startIso), end = parsePartialDate(endIso)
  const as = start && approx.start ? approxOf(approx.start, start) : EXACT, ae = end && approx.end ? approxOf(approx.end, end) : EXACT
  const range = from
    ? `${formatApproxDate(from, as, -Infinity, end ? lastMonth(shift(end, ae.later)) : to ? Infinity : monthIndex(nowPartial()))} – ${to ? formatApproxDate(to, ae, start ? monthIndex(shift(start, -as.earlier)) : -Infinity) : tr('common.today-lower')}`
    : tr('dates.until', { x: formatApproxDate(to!, ae) })
  if ((from && !start) || (to && !end)) return range
  // longest possible: from the earliest start to the latest end
  const months = durationMonths(start && shift(start, -as.earlier), end && shift(end, ae.later))
  if (months === null) return range
  // a few days: the two days say it, "1 month" would be wrong
  if (start?.d && end?.d && !isApprox(as) && !isApprox(ae) && Date.UTC(end.y, end.m! - 1, end.d) - Date.UTC(start.y, start.m! - 1, start.d) < 28 * 86400e3) return range
  const length = formatDuration(months)
  return `${range} · ${isApprox(as) || isApprox(ae) ? tr('dates.up-to', { x: length }) : length}`
}

/**
 * Sort key, newest first: ongoing entries first, then by end, then by start.
 * Entries without any date come last (key -Infinity). An end without its year counts as right
 * after the start.
 */
export function periodSortKey(startIso: string, endIso: string): [number, number] {
  const start = parsePartialDate(startIso), end = parsePartialDate(endIso)
  if (!knownParts(startIso) && !knownParts(endIso)) return [-Infinity, -Infinity]
  const s = start ? monthIndex(start) : -Infinity
  return [end ? monthIndex(end) : knownParts(endIso) ? s : Infinity, s]
}

/** The first and last month a period can cover (see monthIndex); an unknown side is open. */
export function periodRange(startIso: string, endIso: string, approx: PeriodApprox = {}): [number, number] {
  const start = parsePartialDate(startIso), end = parsePartialDate(endIso)
  return [
    start ? monthIndex(shift(start, -approxOf(approx.start ?? EXACT, start).earlier)) : -Infinity,
    end ? lastMonth(shift(end, approxOf(approx.end ?? EXACT, end).later)) : Infinity,
  ]
}

export const comparePeriods = (a: [number, number], b: [number, number]) => b[0] - a[0] || b[1] - a[1] || 0

/** Total time covered by several periods (earliest start to latest end), e.g. for one organisation; '' when a year is missing. */
export function totalSpan(periods: { start: string; end: string }[]) {
  if (periods.some((p) => [p.start, p.end].some((s) => knownParts(s) && !parsePartialDate(s)))) return ''
  const starts = periods.map((p) => parsePartialDate(p.start)).filter((p): p is PartialDate => !!p)
  if (!starts.length) return ''
  const first = starts.reduce((a, b) => (monthIndex(b) < monthIndex(a) ? b : a))
  const ongoing = periods.some((p) => p.start && !p.end)
  const ends = periods.map((p) => parsePartialDate(p.end)).filter((p): p is PartialDate => !!p)
  const last = ongoing || !ends.length ? null : ends.reduce((a, b) => (monthIndex(b) > monthIndex(a) ? b : a))
  const months = durationMonths(first, last)
  return months !== null ? formatDuration(months) : ''
}

/** The day it is there and then where this device is: "2027-01-01". */
export function localDay(at: number): string {
  const d = new Date(at), two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}
