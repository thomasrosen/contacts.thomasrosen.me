/*
 * When a connection started and ended. Stored on the link as props `start` / `end`: an ISO 8601
 * date cut off after the last part that is known – "2023", "2023-10" or a full "2023-10-04".
 * The UI currently offers year and month; a full date can be stored later without migration.
 * - no end   → still ongoing (if there is a start)
 * - no start → only known when it ended
 * - neither  → no dates known
 * Missing parts count as the first (January, 1st) when calculating.
 *
 * A date can be approximate, stored next to it as a whole number of years (see APPROX_YEARS;
 * none = exact). The dates stay the outer bounds of the period: an approximate end is the latest
 * it can be, the real end lies up to that many years before ("Bis 2026, ≈ −25" = sometime between
 * 2001 and 2026); an approximate start is the earliest, the real start lies up to that many
 * years after it.
 */

/** The steps offered for "up to … years earlier". */
export const APPROX_YEARS = [1, 2, 5, 10, 15, 20, 25, 50, 100]

export const parseApprox = (s: string | undefined) => {
  const n = Number((s ?? '').trim())
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

/** Approximation in years of the start and the end of a period (0 = exact). */
export type PeriodApprox = { start?: number; end?: number }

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

const MONTHS = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.']
export const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']

export function formatPartialDate(p: PartialDate) {
  if (!p.m) return String(p.y)
  return `${p.d ? `${p.d}. ` : ''}${MONTHS[p.m - 1]} ${p.y}`
}

const monthIndex = (p: PartialDate) => p.y * 12 + ((p.m ?? 1) - 1)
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
  const parts = [y ? `${y} ${y === 1 ? 'Jahr' : 'Jahre'}` : '', m ? `${m} ${m === 1 ? 'Monat' : 'Monate'}` : ''].filter(Boolean)
  return parts.join(' ') || 'unter 1 Monat'
}

/** An end that may be approximate: "2026", or "2001…2026" when it lies up to 25 years before. */
export const formatApproxEnd = (p: PartialDate, years = 0, notBefore?: number) => (years ? `${Math.max(p.y - years, notBefore ?? -Infinity)}…${formatPartialDate(p)}` : formatPartialDate(p))
/** A start that may be approximate: "2010", or "2010…2015" when it lies up to 5 years after. */
export const formatApproxStart = (p: PartialDate, years = 0, notAfter?: number) => (years ? `${formatPartialDate(p)}…${Math.min(p.y + years, notAfter ?? Infinity)}` : formatPartialDate(p))

/**
 * "Juni 2026 – heute · 6 Monate", "2020 – 2022 · 2 Jahre", "bis Sept. 2025", or '' when unknown.
 * Approximate dates show their span ("2001…2026"); the length then is an upper bound ("bis zu …").
 */
export function formatPeriod(startIso: string, endIso: string, approx: PeriodApprox = {}) {
  const start = parsePartialDate(startIso), end = parsePartialDate(endIso)
  if (!start && !end) return ''
  const as = start ? approx.start ?? 0 : 0, ae = end ? approx.end ?? 0 : 0
  const range = start
    ? `${formatApproxStart(start, as, (end ?? nowPartial()).y)} – ${end ? formatApproxEnd(end, ae, start.y) : 'heute'}`
    : `bis ${formatApproxEnd(end!, ae)}`
  const months = durationMonths(start, end)
  if (months === null) return range
  // the dates are the outer bounds, so the real period can only be shorter
  const bound = as || ae ? 'bis zu ' : ''
  return `${range} · ${bound}${formatDuration(months)}`
}

/**
 * Sort key, newest first: ongoing entries first, then by end, then by start.
 * Entries without any date come last (key -Infinity).
 */
export function periodSortKey(startIso: string, endIso: string): [number, number] {
  const start = parsePartialDate(startIso), end = parsePartialDate(endIso)
  if (!start && !end) return [-Infinity, -Infinity]
  const e = end ? monthIndex(end) : Infinity
  return [e, start ? monthIndex(start) : -Infinity]
}

export const comparePeriods = (a: [number, number], b: [number, number]) => b[0] - a[0] || b[1] - a[1] || 0

/** Total time covered by several periods (earliest start to latest end), e.g. for one organisation. */
export function totalSpan(periods: { start: string; end: string }[]) {
  const starts = periods.map((p) => parsePartialDate(p.start)).filter((p): p is PartialDate => !!p)
  if (!starts.length) return ''
  const first = starts.reduce((a, b) => (monthIndex(b) < monthIndex(a) ? b : a))
  const ongoing = periods.some((p) => p.start && !p.end)
  const ends = periods.map((p) => parsePartialDate(p.end)).filter((p): p is PartialDate => !!p)
  const last = ongoing || !ends.length ? null : ends.reduce((a, b) => (monthIndex(b) > monthIndex(a) ? b : a))
  const months = durationMonths(first, last)
  return months !== null ? formatDuration(months) : ''
}
