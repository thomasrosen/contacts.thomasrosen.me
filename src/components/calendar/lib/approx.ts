import type { I18n } from './i18n'
import type { Fuzzy } from './types'

/** A length of time as one says it: 2 h, 3 days, 1 year. */
export type Span = { n: number; unit: 'h' | 'd' | 'w' | 'm' | 'y' }
/** How inexact a date is: up to `before` earlier and up to `after` later. */
export type Approx = { before?: Span; after?: Span }

export const EXACT: Fuzzy = { before: 0, after: 0 }
const MINUTES = { h: 60, d: 1440, w: 10080, m: 43830, y: 525960 }
const minutes = (s?: Span) => (s ? s.n * MINUTES[s.unit] : 0)

/** What can be chosen, from little to much. */
export const APPROX_STEPS: Span[] = (
  [['h', [1, 2, 3, 6, 12]], ['d', [1, 2, 3]], ['w', [1, 2]], ['m', [1, 2, 3, 6, 9]], ['y', [1, 2, 5, 10, 15, 20, 25, 50, 100]]] as [Span['unit'], number[]][]
).flatMap(([unit, ns]) => ns.map((n) => ({ n, unit })))
export const sameSpan = (a?: Span, b?: Span) => a?.n === b?.n && a?.unit === b?.unit

/** Reads "+2h/-1h", "+3d", "+3m" (months) or "+1/-1" (years); anything else is exact. */
export function parseApprox(s = ''): Approx {
  const a: Approx = {}
  for (const [, sign, n, unit] of s.matchAll(/([+-])(\d+)([hdwm]?)/g)) if (Number(n)) a[sign === '+' ? 'after' : 'before'] = { n: Number(n), unit: (unit || 'y') as Span['unit'] }
  return a
}

const written = (s: Span) => `${s.n}${s.unit === 'y' ? '' : s.unit}`
export const approxString = ({ before, after }: Approx) => [after && `+${written(after)}`, before && `-${written(before)}`].filter(Boolean).join('/')

export const fuzzyFrom = (s?: string): Fuzzy => {
  if (!s) return EXACT
  const a = parseApprox(s)
  return { before: minutes(a.before), after: minutes(a.after) }
}

export const spanText = ({ n, unit }: Span, { t }: I18n) => t.duration[({ h: 'hours', d: 'days', w: 'weeks', m: 'months', y: 'years' } as const)[unit]](n)

/** "±1 h", "−1 h / +2 h" */
export function approxShort(s: string | undefined, { t }: I18n) {
  const { before, after } = parseApprox(s), text = (x: Span) => `${x.n} ${t.duration.short[x.unit]}`
  if (after && sameSpan(before, after)) return `±${text(after)}`
  return [before && `−${text(before)}`, after && `+${text(after)}`].filter(Boolean).join(' / ')
}

/** "± 1 h", "up to 2 h later" */
export function approxText(s: string | undefined, i18n: I18n) {
  const { before, after } = parseApprox(s), { t, list } = i18n
  if (!before && !after) return ''
  if (after && sameSpan(before, after)) return t.approx.both(spanText(after, i18n))
  return list([before && t.approx.earlier(spanText(before, i18n)), after && t.approx.later(spanText(after, i18n))].filter((x) => !!x) as string[])
}
