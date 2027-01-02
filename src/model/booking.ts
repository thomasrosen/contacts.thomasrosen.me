import type { Media } from './media'
import { takenAt } from './media'
import { fold } from './text'

/*
 * What was spent: a booking stands with the photo or file that proves it (`props.booking`), one each.
 * From somebody to an organisation, with the items on it. No accounts and no second side: that can come
 * later as further fields. What can be worked out (the price of one piece, sums) is not kept, and what
 * belongs to the organisation (its address, its tax number) is kept there.
 */

/** One line of a receipt. `amount` is for all of them together. */
export type Item = { text: string; /** the thing it is; '': none, else it is found by its name (bookingWho.ts) */ thing?: string; quantity?: number; /** none: pieces */ unit?: string; amount: number }
export type Booking = {
  /** All of it, below zero when money came back. */
  amount: number
  /** ISO 4217 */
  currency: string
  /** When it was paid, by the clock there: "2026-10-04T12:30" */
  date?: string
  /** who bought */
  from?: string[]
  /** the organisation it went to, which knows its address, phone number and so on (seller.ts); '': none */
  to?: string
  /** which of its addresses: the id of the entry there */
  at?: string
  /** what it is called on the receipt */
  shop?: string
  items?: Item[]
  /** read by this device, nobody looked at it yet */
  auto?: boolean
}

/** Money is counted in hundredths, so that sums stay exact. */
export const cents = (n: number) => Math.round(n * 100)
export const sum = (list: number[]) => list.reduce((all, n) => all + cents(n), 0) / 100
/** What of the total no item says. */
export const missing = ({ amount, items }: Pick<Booking, 'amount' | 'items'>) => (items?.length ? sum([amount, ...items.map((i) => -i.amount)]) : 0)

export const priceOf = (i: Pick<Item, 'amount' | 'quantity'>) => i.amount / (i.quantity || 1)
/** Like "g" and "kg", so that prices can be compared. */
const SAME: Record<string, [unit: string, by: number]> = { g: ['kg', 1000], ml: ['l', 1000] }
/** The price of one piece, kilogram or litre. */
export function unitPrice(i: Item): { price: number; unit: string } {
  const unit = i.unit?.trim().toLowerCase() ?? '', [to, by] = SAME[unit] ?? [unit, 1]
  return { price: priceOf(i) * by, unit: to }
}

/** Without what is empty, and with numbers as they are kept. */
export function tidy(b: Booking): Booking {
  const text = (s?: string) => s?.replace(/\s+/g, ' ').trim() || undefined
  const items = b.items?.filter((i) => text(i.text) || i.thing).map((i) => given({ text: text(i.text) ?? '', thing: i.thing, quantity: i.quantity && i.quantity !== 1 ? i.quantity : i.unit ? 1 : undefined, unit: text(i.unit), amount: cents(i.amount) / 100 }))
  return given({
    amount: cents(b.amount) / 100,
    currency: text(b.currency)?.toUpperCase() || 'EUR',
    date: text(b.date),
    from: b.from?.length ? [...new Set(b.from)] : undefined,
    to: b.to,
    at: (b.to && b.at) || undefined,
    shop: text(b.shop),
    items: items?.length ? items : undefined,
    auto: b.auto || undefined,
  })
}
const given = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T

// ---------------------------------------------------------------- all of them

export type Booked = { m: Media; b: Booking; /** when, else when the photo was taken or added: "2026-10-04" and maybe a time */ date: string }
const two = (n: number) => String(n).padStart(2, '0')
const dayOf = (at: number) => {
  const d = new Date(at)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}
const byId = (all: Media[]) => {
  let map: Map<string, Media> | undefined
  return (id: string) => (map ??= new Map(all.map((m) => [m.id, m]))).get(id)
}
/**
 * Several photos can show one receipt together (`piece`, paper.ts), and it is one booking: what somebody
 * entered, else what was read, with the first of them that has one.
 */
export function bookedOn(m: Media, of: (id: string) => Media | undefined): Media {
  const ids = m.props.piece?.all ?? [], all = ids.flatMap((id) => { const x = id === m.id ? m : of(id); return x && !x.deletedAt && x.props.piece?.all.join() === ids.join() ? [x] : [] })
  return all.length > 1 ? (all.find((x) => x.props.booking && !x.props.booking.auto) ?? all.find((x) => x.props.booking) ?? all[0]) : m
}
/** The newest first. */
export const bookingsIn = (all: Media[], of = byId(all)): Booked[] =>
  all
    .flatMap((m) => (m.props.booking && bookedOn(m, of) === m && !m.deletedAt && !m.purged ? [{ m, b: m.props.booking, date: m.props.booking.date || takenAt(m) || dayOf(m.createdAt) }] : []))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.m.createdAt - a.m.createdAt))

/** Amounts of different money are never added up: the one most was paid with is counted, the others are named. */
export function currencies(list: Booked[]): string[] {
  const n = new Map<string, number>()
  for (const { b } of list) n.set(b.currency, (n.get(b.currency) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1]).map(([c]) => c)
}

export type Share = { key: string; /** an organisation or a person */ id?: string; /** else what it is called */ name: string; amount: number; n: number }
function shares(list: Booked[], of: (x: Booked) => Omit<Share, 'amount' | 'n'>[]): Share[] {
  const all = new Map<string, Share>()
  for (const x of list)
    for (const s of of(x)) {
      const had = all.get(s.key) ?? { ...s, amount: 0, n: 0 }
      all.set(s.key, { ...had, amount: sum([had.amount, x.b.amount]), n: had.n + 1 })
    }
  return [...all.values()].sort((a, b) => b.amount - a.amount)
}
/** Where the money went: by organisation, else by the name on the receipt. `now`: who somebody merged is by now. */
export const byShop = (list: Booked[], now = (id: string) => id) =>
  shares(list, ({ b }) => (b.to ? [{ key: now(b.to), id: now(b.to), name: b.shop ?? '' }] : [{ key: `=${fold(b.shop ?? '')}`, name: b.shop ?? '' }]))
/** Who bought; what several bought together counts for each of them. */
export const byPerson = (list: Booked[], now = (id: string) => id) =>
  shares(list, ({ b }) => (b.from?.length ? [...new Set(b.from.map(now))].map((id) => ({ key: id, id, name: '' })) : [{ key: '', name: '' }]))

/** What was spent in each month ("2026-10") or year ("2026") from the first to the last one, those without anything too. */
export function byTime(list: Booked[], by: 'month' | 'year'): { key: string; amount: number; n: number }[] {
  const long = by === 'month' ? 7 : 4, all = new Map<string, { amount: number; n: number }>()
  for (const { b, date } of list) {
    if (date.length < long) continue
    const key = date.slice(0, long), had = all.get(key) ?? { amount: 0, n: 0 }
    all.set(key, { amount: sum([had.amount, b.amount]), n: had.n + 1 })
  }
  const keys = [...all.keys()].sort(), last = keys.at(-1)
  const out: { key: string; amount: number; n: number }[] = []
  for (let key = keys[0]; key && last && key <= last; ) {
    out.push({ key, ...(all.get(key) ?? { amount: 0, n: 0 }) })
    const y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7))
    key = by === 'year' ? String(y + 1).padStart(4, '0') : m === 12 ? `${y + 1}-01` : `${y}-${two(m + 1)}`
  }
  return out
}

// ---------------------------------------------------------------- prices

/** What one piece cost once. */
export type Bought = { m: Media; item: Item; date: string; price: number; currency: string; to?: string; shop?: string }
export type Price = {
  key: string
  thing?: string
  /** as it was printed last */
  text: string
  currency: string
  unit: string
  min: number
  max: number
  average: number
  /** the newest first */
  bought: Bought[]
}
/** Everything that was bought, with its lowest, highest and average price of one piece, kilogram …: what was bought most often first. Each unit and each currency is a line of its own. */
export function prices(list: Booked[], now = (id: string) => id): Price[] {
  const all = new Map<string, Price>()
  for (const { m, b, date } of list)
    for (const item of b.items ?? []) {
      const { price, unit } = unitPrice(item)
      // a deposit that came back, a discount
      if (price <= 0) continue
      const thing = item.thing && now(item.thing), key = [thing ?? `=${fold(item.text)}`, unit, b.currency].join('|')
      const had: Price = all.get(key) ?? { key, thing, text: item.text, currency: b.currency, unit, min: price, max: price, average: 0, bought: [] }
      had.min = Math.min(had.min, price)
      had.max = Math.max(had.max, price)
      had.bought.push({ m, item, date, price, currency: b.currency, to: b.to && now(b.to), shop: b.shop })
      all.set(key, had)
    }
  for (const p of all.values()) p.average = p.bought.reduce((n, x) => n + x.price, 0) / p.bought.length
  return [...all.values()].sort((a, b) => b.bought.length - a.bought.length || (a.bought[0].date < b.bought[0].date ? 1 : -1))
}

/** How much more the last one cost than the first one: 0.25 is a quarter. Nothing when it was bought only once. */
export function rise({ bought }: Price): number | undefined {
  const first = bought.at(-1)!, last = bought[0]
  return first.date.slice(0, 10) === last.date.slice(0, 10) ? undefined : last.price / first.price - 1
}
