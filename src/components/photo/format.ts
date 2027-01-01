import { WEEKDAYS } from '@/i18n/when'
import { locale, tr } from '@/i18n'
import { unit } from '@/lib/bytes'
import { dateInWords, sortDates, type OwnDate } from '@/model/dates'
import { joinWhen, splitWhen } from '@/model/events'
import { TAKEN, type Media, type MediaDate } from '@/model/media'
import { formatPartialDate, parseApprox, parseDateParts, toIsoDate } from '@/model/period'

const NUMBER = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
/** "3,4 MB" */
export function bytes(n: number) {
  const units = [tr('photoFormat.byte'), unit('KB'), unit('MB'), unit('GB'), unit('TB')]
  let i = 0
  while (n >= 1000 && i < units.length - 1) {
    n /= 1000
    i++
  }
  return `${NUMBER.format(i < 2 ? Math.round(n) : n)} ${units[i]}`
}
export const number = (n: number) => NUMBER.format(n)
/** "15:42", '' when no time is known. */
export function clock(value: string) {
  const { time } = splitWhen(value)
  if (time?.h === undefined) return ''
  return time.min === undefined ? tr('photoFormat.oclock', { h: time.h }) : `${String(time.h).padStart(2, '0')}:${String(time.min).padStart(2, '0')}`
}
/** "1:05", '' when it is not known. */
export function length(seconds = 0) {
  if (!seconds) return ''
  const s = Math.max(1, Math.round(seconds))
  return time(s)
}
/** Where in a video: "0:00", "1:02:07" */
export function time(seconds: number) {
  const s = Math.floor(seconds), h = Math.floor(s / 3600), two = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`
}
/** "Freitag · 25. Dez. 2026"; `near`: "Heute" and "Gestern", else without the weekday. */
export function dayWords(value: string, near = false) {
  const p = parseDateParts(splitWhen(value).date), words = formatPartialDate(p)
  if (!p.y || !p.m || !p.d) return words
  const day = new Date(p.y, p.m - 1, p.d)
  if (!near) return `${WEEKDAYS[day.getDay()]} · ${words}`
  const ago = Math.round((new Date().setHours(0, 0, 0, 0) - day.getTime()) / 86_400_000)
  return ago === 0 ? tr('common.today') : ago === 1 ? tr('common.yesterday') : words
}

/** "Sonntag · 6. Dezember 2026 · 15:42" */
export function whenWords(d: MediaDate, all: OwnDate[]) {
  if (d.approx) return approxWords(d, all)
  return [dayWords(d.value), clock(d.value)].filter(Boolean).join(' · ') || tr('common.no-date-yet-lower')
}
function approxWords(d: MediaDate, all: OwnDate[]) {
  const { date } = splitWhen(d.value)
  const words = dateInWords({ id: d.id, label: d.label ?? '', value: date, approx: parseApprox(d.approx ?? '', 1) }, all)
  return [words.date, clock(d.value), words.note].filter(Boolean).join(' · ') || tr('common.no-date-yet-lower')
}
/** The dates somebody gave a file, in order, the one everybody means first. */
export function datesOf(m: Media) {
  const dates = m.props.dates ?? [], own: OwnDate[] = dates.map((d) => ({ id: d.id, label: d.label ?? '', value: splitWhen(d.value).date, approx: parseApprox(d.approx ?? '', 1) }))
  return { own, sorted: sortDates(own).map(({ id }) => dates.find((d) => d.id === id)!).sort((a, b) => Number(b.label === TAKEN) - Number(a.label === TAKEN)) }
}
/** The same of a moment: when a text was written. */
export function whenWritten(at: number) {
  const d = new Date(at)
  return whenWords({ id: '', value: joinWhen(toIsoDate({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() }), { h: d.getHours(), min: d.getMinutes() }) }, [])
}
