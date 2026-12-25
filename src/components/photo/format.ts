import { splitWhen } from '@/model/events'

const NUMBER = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 })
/** "3,4 MB" */
export function bytes(n: number) {
  const units = ['Byte', 'KB', 'MB', 'GB', 'TB']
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
  return time.min === undefined ? `${time.h} Uhr` : `${String(time.h).padStart(2, '0')}:${String(time.min).padStart(2, '0')}`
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
