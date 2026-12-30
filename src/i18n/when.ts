import { baseOf, dateStyle, locale, LOCALES } from './locale'

/*
 * How dates and times are written: the words (months, weekdays) in the language of the app, the order as
 * chosen in the settings: "26. Juli 2026", "26 July 2026" or "2026-07-26". German and English write a day
 * with or without a dot, as chosen; in other languages only one of them is right: "26. července 2026",
 * "26 de julio de 2026", "1er mai 2026".
 */

const iso = dateStyle === 'iso', dots = dateStyle === 'de-DE'
const base = baseOf(locale)
const two = (n: number) => String(n).padStart(2, '0')

/** Within a date, as "Sept." and "So."; on its own it would be "Sep". */
const inDate = (options: Intl.DateTimeFormatOptions, part: 'month' | 'weekday', date: Date) =>
  new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', ...options, timeZone: 'UTC' }).formatToParts(date).find((p) => p.type === part)!.value
const alone = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' })
  return (date: Date) => f.format(date)
}
const months = Array.from({ length: 12 }, (_, m) => new Date(Date.UTC(2023, m, 1)))
/** From Sunday on, like getDay(). */
const days = Array.from({ length: 7 }, (_, d) => new Date(Date.UTC(2023, 0, 1 + d)))

/** "September" */
export const MONTH_NAMES = months.map(alone({ month: 'long' }))
/** After a day, where that is another word: "září", but "24. září", "červenec", but "24. července" */
const AFTER_DAY = months.map((m) => inDate({ month: 'long' }, 'month', m))
/** "v lednu": how Czech says "in January" */
const CZECH_IN = 'lednu únoru březnu dubnu květnu červnu červenci srpnu září říjnu listopadu prosinci'.split(' ')
/** As in "im Juli", "v červenci" */
export const MONTHS_IN = base === 'cs' ? CZECH_IN : MONTH_NAMES
/** In every language of the app, for finding a date in a text: twelve of each, those of the languages first. */
export const MONTHS_EVERYWHERE = [
  ...LOCALES.map((l) => months.map((m) => new Intl.DateTimeFormat(l, { month: 'long', timeZone: 'UTC' }).format(m))),
  ...LOCALES.filter((l) => baseOf(l) === 'cs').flatMap((l) => [months.map((m) => new Intl.DateTimeFormat(l, { day: 'numeric', month: 'long', timeZone: 'UTC' }).formatToParts(m).find((p) => p.type === 'month')!.value), CZECH_IN]),
]
/** "Sept."; Czech writes the whole word, or a number after a day: "září 2026", "24. 9. 2026" */
export const MONTHS_SHORT = base === 'cs' ? [...MONTH_NAMES] : months.map((m) => inDate({}, 'month', m))
/** "Sep" */
export const MONTHS_TINY = months.map(alone({ month: 'short' }))
/** "Sonntag" first */
export const WEEKDAYS = days.map(alone({ weekday: 'long' }))
/** "So." first */
export const WEEKDAYS_SHORT = days.map((d) => inDate({ weekday: 'short' }, 'weekday', d))
/** "So" first */
export const WEEKDAYS_TINY = days.map(alone({ weekday: 'short' }))

/** The order in which a date is typed, and what stands between its parts. */
export const DATE_ORDER: ('d' | 'm' | 'y')[] = iso ? ['y', 'm', 'd'] : ['d', 'm', 'y']
export const DATE_SEPARATOR = iso ? '-' : dots ? '.' : '/'

export type Parts = { y?: number; m?: number; d?: number }
/** "26.", "26" or "1er" */
const dayNumber = (d: number) => (base === 'cs' || ((base === 'de' || base === 'en') && dots) ? `${d}.` : base === 'fr' && d === 1 ? '1er' : String(d))
/** "26. Juli 2026", "Juli 2026", "2026", "26. Juli", "Juli"; a day without its month: "26.?.2026", "26.?." */
export function dateText({ y, m, d }: Parts, names: string[] = MONTHS_SHORT): string {
  if (iso) return m && !y && !d ? names[m - 1] : [y ? String(y).padStart(4, '0') : '', m ? two(m) : d ? '??' : '', d ? two(d) : ''].filter(Boolean).join('-')
  if (d && !m) return dots ? `${d}.?.${y ?? ''}` : [d, '?', y].filter(Boolean).join('/')
  if (base === 'cs' && d && m && names === MONTHS_SHORT) return [`${d}. ${m}.`, y].filter(Boolean).join(' ')
  return [d && dayNumber(d), m && (d && names === MONTH_NAMES ? AFTER_DAY : names)[m - 1], y].filter(Boolean).join(base === 'es' && names === MONTH_NAMES ? ' de ' : ' ')
}
/** The month as a heading: "Juli 2026", also where dates are only numbers. */
export const monthText = (y: number, m: number) => `${MONTH_NAMES[m - 1]}${base === 'es' ? ' de' : ''} ${y}`
/** "26.–28. Juli": only the day of the first of two dates in the same month; '' where a date is written in full. */
export const dayOnly = (d: number) => (iso ? '' : dayNumber(d))
/** Without its year, where that is clear already; "2026-07-26" stays whole. */
export const dropYear = (text: string) => (iso ? text : text.replace(/( de)? \d{4}$/, ''))

/** "26.07.2026", "26/07/2026", "2026-07-26" */
export const numericDate = ({ y, m, d }: { y: number; m: number; d: number }) => (iso ? `${y}-${two(m)}-${two(d)}` : [two(d), two(m), y].join(DATE_SEPARATOR))

const asDate = (at: number | string | Date) => (at instanceof Date ? at : new Date(at))
const partsOf = (at: Date) => ({ y: at.getFullYear(), m: at.getMonth() + 1, d: at.getDate() })
/** "18:05" */
export const clockText = (at: number | string | Date) => {
  const t = asDate(at)
  return `${two(t.getHours())}:${two(t.getMinutes())}`
}
/** When something was done: "26.07.2026, 18:05", "2026-07-26 18:05" */
export const stampText = (at: number | string | Date) => `${numericDate(partsOf(asDate(at)))}${iso ? '' : ','} ${clockText(at)}`
/** The day something was done: "26. Juli 2026" */
export const dayText = (at: number | string | Date) => dateText(partsOf(asDate(at)))
const WEEKDAY_COMMA = base === 'es' ? !iso : (base === 'de' || base === 'en') && dots
/** "Sonntag, 26. Juli", "Sunday 26 July 2026", "Sonntag 2026-07-26" */
export function weekdayText(at: number | string | Date, year = false): string {
  const t = asDate(at), p = partsOf(t)
  return `${WEEKDAYS[t.getDay()]}${WEEKDAY_COMMA ? ',' : ''} ${dateText(year || iso ? p : { m: p.m, d: p.d }, MONTH_NAMES)}`
}
