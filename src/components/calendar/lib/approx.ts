import type { I18n } from './i18n'
import type { Fuzzy } from './types'

/** How inexact a date is: up to `before` earlier and up to `after` later, in one unit. */
export type Approx = { before: number; after: number; unit: 'h' | 'm' | 'y' }

export const EXACT: Fuzzy = { before: 0, after: 0 }
const MINUTES = { h: 60, m: 43830, y: 525960 }

/** Reads "+2h/-1h" (hours), "+3m" (months) or "+1/-1" (years); anything else is exact. */
export function parseApprox(s = ''): Approx {
  const a: Approx = { before: 0, after: 0, unit: 'y' }
  for (const [, sign, n, unit] of s.matchAll(/([+-])(\d+)([hm]?)/g)) {
    a[sign === '+' ? 'after' : 'before'] = Number(n)
    a.unit = (unit || 'y') as Approx['unit']
  }
  return a
}

export function approxString({ before, after, unit }: Approx) {
  const u = unit === 'y' ? '' : unit
  return [after && `+${after}${u}`, before && `-${before}${u}`].filter(Boolean).join('/')
}

export const fuzzyFrom = (s?: string): Fuzzy => {
  if (!s) return EXACT
  const a = parseApprox(s)
  return { before: a.before * MINUTES[a.unit], after: a.after * MINUTES[a.unit] }
}

/** "± 1 h", "up to 2 h later" */
export function approxText(s: string | undefined, { t, list }: I18n) {
  const { before, after, unit } = parseApprox(s)
  const n = { h: t.duration.hours, m: t.duration.months, y: t.duration.years }[unit]
  if (!before && !after) return ''
  if (before === after) return t.approx.both(n(after))
  return list([before && t.approx.earlier(n(before)), after && t.approx.later(n(after))].filter((x) => !!x) as string[])
}
