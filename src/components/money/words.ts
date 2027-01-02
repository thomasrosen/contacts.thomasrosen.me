import { money, number, tr } from '@/i18n'
import { dateText, clockText } from '@/i18n/when'
import { unitPrice, type Item } from '@/model/booking'
import { parseDateParts } from '@/model/period'

/* How money, amounts and days of a booking are written. */

/** "4. Okt. 2024", with the time where it is known. */
export function whenPaid(date: string, time = false): string {
  const day = dateText(parseDateParts(date.slice(0, 10)))
  return time && date.length > 10 ? `${day}, ${clockText(date)}` : day
}
/** "1,29 €" or "2,99 € / kg" */
export const perUnit = (price: number, currency: string, unit: string) => (unit ? `${money(price, currency)} / ${unit}` : money(price, currency))
/** "2 × 0,95 €", "0,5 kg × 1,99 €"; nothing for a single one. */
export function countOf(i: Item, currency: string): string {
  if (!i.quantity || (i.quantity === 1 && !i.unit)) return ''
  return `${number(i.quantity)}${i.unit ? ` ${i.unit}` : ''} × ${money(i.amount / i.quantity, currency)}${unitPrice(i).unit !== (i.unit ?? '') ? ` (${perUnit(unitPrice(i).price, currency, unitPrice(i).unit)})` : ''}`
}
/** "+25 %" */
export const percent = (part: number) => `${part > 0 ? '+' : part < 0 ? '−' : ''}${number(Math.abs(part) * 100, 0)} %`
export const shopName = (name: string) => name || tr('common.unknown')
