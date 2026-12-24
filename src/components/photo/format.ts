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
