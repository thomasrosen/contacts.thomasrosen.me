import { Temporal } from 'temporal-polyfill'

/**
 * Time as whole numbers: minutes and days since 1970-01-01, as a clock on the wall shows them. This
 * keeps layout maths simple and never jumps with daylight saving time. Temporal does the calendar part.
 */
export const DAY = 1440
export const HOUR = 60

export const dayOf = (min: number) => Math.floor(min / DAY)
export const minuteOfDay = (min: number) => min - dayOf(min) * DAY

const EPOCH = Temporal.PlainDate.from('1970-01-01')
/** Asked for thousands of times, so without a Temporal object for each. */
export const dayFrom = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000
export const dateFrom = (day: number) => EPOCH.add({ days: day })
/** The first day that a partly known date can mean: "2026" is "2026-01-01". */
export const wholeDate = (iso: string) => `${iso.slice(0, 10)}${'-01-01'.slice(iso.slice(0, 10).length - 4)}`.slice(0, 10)
export const isoDay = (day: number) => dateFrom(day).toString()

/** "2026-12-24T19:00" in minutes; a date alone is its first minute. */
export const minutesFrom = (iso: string) => {
  const [h = 0, m = 0] = iso.length > 10 ? iso.slice(11).split(':').map(Number) : []
  return dayFrom(iso) * DAY + h * HOUR + m
}
export const isoMinutes = (min: number) => `${isoDay(dayOf(min))}T${clock(min)}`

/** First and last minute that a date of which only a part is known can mean: "2019", "2019-04", "2019-04-02". */
export function partialRange(iso: string): [number, number] {
  if (iso.length > 10) return [minutesFrom(iso), minutesFrom(iso)]
  const [y, m, d] = iso.split('-')
  const from = Temporal.PlainDate.from(`${y}-${m ?? '01'}-${d ?? '01'}`)
  const to = from.add(d ? { days: 1 } : m ? { months: 1 } : { years: 1 })
  return [dayFrom(from.toString()) * DAY, dayFrom(to.toString()) * DAY]
}

/** Now, on this device's clock. */
export const nowMinutes = () => {
  const now = new Date()
  return Math.floor((now.getTime() / 60000 - now.getTimezoneOffset()))
}
export const today = () => dayOf(nowMinutes())

/** 0 = Monday … 6 = Sunday (1970-01-01 was a Thursday). */
export const weekdayOf = (day: number) => (((day + 3) % 7) + 7) % 7
export const isWeekend = (day: number) => weekdayOf(day) > 4
export const weekStart = (day: number) => day - weekdayOf(day)
export const weekNumber = (day: number) => dateFrom(day).weekOfYear!
export const addMonths = (day: number, months: number) => dayFrom(dateFrom(day).add({ months }).toString())
export const monthStart = (day: number) => day - new Date(day * 86_400_000).getUTCDate() + 1

/** "19:00" */
export const clock = (min: number) => {
  const m = minuteOfDay(min)
  return `${String(Math.floor(m / HOUR)).padStart(2, '0')}:${String(Math.floor(m % HOUR)).padStart(2, '0')}`
}
