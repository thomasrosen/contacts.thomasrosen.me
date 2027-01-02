import { describe, expect, test } from 'vitest'
import { bookingsIn, byPerson, byShop, byTime, currencies, missing, prices, rise, tidy, type Booking, type Item } from '@/model/booking'
import type { Media } from '@/model/media'
import { amountIn, readReceipt, whenIn, type Printed } from '@/model/receipt'
import { settled } from '@/model/bookingWho'
import { checked, autoProps, displayName, getThing, mergeThings, propsOf, propValue, softDeleteThing } from '@/model/ops'
import { addressWords, findSeller, moveAddress, placeSeller, type Seller } from '@/model/seller'
import { sourcesOf } from '@/model/sources'
import { topicFor } from '@/model/topics'
import { addInvented, ME, newBook, org } from './book'
import invented from '../invented.json' with { type: 'json' }

type Receipt = { shop: string; street: string; town: string; tel?: string; mail?: string; taxNo?: string; date: string; total: number; items: Item[] }
const [bakery, market] = invented.receipts as Receipt[]
/** What it says about the shop. */
const from = (r: Receipt): Seller => ({ name: r.shop, address: `${r.street}, ${r.town}`, tel: r.tel, email: r.mail, taxNo: r.taxNo })
const money = (n: number) => n.toFixed(2).replace('.', ',')
/** The receipt as a picture's text is read: names and prices apart, the right side `lower` by so much. */
function printed(r: Receipt, lower = 0): Printed[] {
  const out: Printed[] = []
  let y = 2
  const say = (text: string, x = 5, w = text.length * 2) => out.push({ text, at: [x, y + (lower * (x + w / 2)) / 100, w, 2] }), down = (by = 2.4) => void (y += by)
  for (const head of [r.shop, r.street, r.town, r.tel && `Tel. ${r.tel}`, r.mail, r.taxNo && `UID Nr.:${r.taxNo}`]) if (head) (say(head, 30), down())
  say('EUR', 76)
  down()
  for (const i of r.items) {
    say(i.text.toUpperCase())
    say(`${money(i.amount)} B`, 74, 14)
    down()
    if (i.unit) (say(`${money(i.quantity!)} ${i.unit} x ${money(i.amount / i.quantity!)} EUR/${i.unit}`, 9), down())
    else if (i.quantity) (say(`${i.quantity} Stk x`, 9), say(money(i.amount / i.quantity), 32), down())
  }
  say('SUMME')
  say('EUR', 55)
  say(money(r.total), 74, 10)
  down()
  say('Geg. VISA')
  say(money(r.total), 74, 10)
  down(4)
  say('B= 7,0%')
  say(money(r.total / 1.07), 35)
  say(money(r.total - r.total / 1.07), 56)
  say(money(r.total), 74, 10)
  down(4)
  const [day, time] = r.date.split('T')
  say(day.split('-').reverse().join('.'))
  say(time, 39)
  return out
}
const what = (b?: Booking) => b?.items?.map(({ text, quantity, unit, amount }) => ({ text: text.toLowerCase(), quantity, unit, amount }))
const asked = (r: Receipt) => r.items.map((i) => ({ text: i.text.toLowerCase(), quantity: i.quantity, unit: i.unit, amount: i.amount }))

describe('reading receipts', () => {
  test('amounts and dates as they are printed', () => {
    expect(['1,29', '0, 99', '1. 89', '1.234,50', '-0,25', '0,25-', 'x'].map(amountIn)).toEqual([1.29, 0.99, 1.89, 1234.5, -0.25, -0.25, undefined])
    expect(whenIn('04.10.2024 8:15')).toBe('2024-10-04T08:15')
    expect(whenIn('2024-10-04T08:15:22')).toBe('2024-10-04T08:15')
    expect(whenIn('39.14.2024')).toBeUndefined()
  })

  test('from, to, items and the address', () => {
    const { booking: b, seller } = readReceipt(printed(bakery))!
    expect(b).toMatchObject({ amount: 6.24, currency: 'EUR', date: bakery.date, shop: bakery.shop })
    expect(seller).toEqual(from(bakery))
    expect(what(b)).toEqual(asked(bakery))
    expect(what(readReceipt(printed(market))?.booking)).toEqual(asked(market))
  })

  test('a sheet lying askew', () => {
    for (const lower of [-1.5, -1, 1, 1.5]) expect(what(readReceipt(printed(bakery, lower))?.booking)).toEqual(asked(bakery))
    // further off the lines themselves say how they run
    const tilted = (lower: number) => printed(bakery, lower).map((l): Printed => ({ ...l, tilt: [(Math.atan(lower / 100 / 0.5) * 180) / Math.PI, l.at![2], 2] }))
    for (const lower of [-9, 5]) expect(what(readReceipt(tilted(lower), 0.5)?.booking)).toEqual(asked(bakery))
  })

  test('a badly read price: what is missing, when it is only one', () => {
    const lines = printed(bakery), without = lines.filter((l) => l.text !== '3,29 B')
    expect(what(readReceipt(without)?.booking)).toEqual(asked(bakery))
    expect([readReceipt(without)?.guessed, readReceipt(lines)?.guessed]).toEqual([true, false])
    const torn = lines.flatMap((l): Printed[] => (l.text === '3,29 B' ? [{ text: '3,', at: [74, l.at![1], 5, 2] }, { text: '29', at: [80, l.at![1], 4, 2] }] : l.text === '0,99 B' ? [{ ...l, text: '0 99' }] : [l]))
    expect(what(readReceipt(torn)?.booking)).toEqual(asked(bakery))
  })

  test('the text of a PDF, without places', () => {
    const text = [market.shop, market.street, market.town, ...market.items.map((i) => `${i.text}   ${money(i.amount)} €`), `Gesamtbetrag ${money(market.total)} €`, 'Datum: 11.03.2023'].join('\n')
    const { booking: b, seller } = readReceipt([{ text }])!
    expect(b).toMatchObject({ amount: 3.75, date: '2023-03-11', shop: market.shop })
    expect(seller.address).toBe(`${market.street}, ${market.town}`)
    expect(b.items?.map((i) => i.amount)).toEqual([0.78, 2.97])
  })

  test('no total, no booking', () => expect(readReceipt([{ text: 'Brötchen 0,49' }, { text: 'Kaffee 0,99' }])?.booking).toBeUndefined())
})

describe('statistics', () => {
  const made = (id: string, booking: Booking): Media => ({ id, name: `${id}.jpg`, mime: 'image/jpeg', size: 1, props: { booking: tidy(booking) }, links: [], createdAt: 0, createdBy: 'ich', updatedAt: 0, updatedBy: 'ich', ready: true, preview: 'ok' }) as unknown as Media
  const of = (r: Receipt, more: Partial<Booking> = {}): Booking => ({ amount: r.total, currency: 'EUR', date: r.date, shop: r.shop, items: r.items.map((i) => ({ ...i, thing: i.text === 'Brötchen' ? 'bun' : undefined })), ...more })
  const list = bookingsIn([made('a', of(market)), made('b', of(bakery, { to: 'bäckerei', from: ['anna', 'laura'] })), made('c', { amount: 2, currency: 'CHF', date: '2024-10-05' })])

  test('the newest first, other money on its own', () => {
    expect(list.map((x) => x.m.id)).toEqual(['c', 'b', 'a'])
    expect(currencies(list)).toEqual(['EUR', 'CHF'])
  })

  test('several photos of one receipt are one booking: what somebody entered, else the first', () => {
    const part = (id: string, all: string[], booking?: Booking) => { const m = made(id, booking ?? { amount: 1, currency: 'EUR' }); return { ...m, props: { ...m.props, booking: booking && tidy(booking), piece: { all } } } as unknown as Media }
    const auto: Booking = { amount: 1, currency: 'EUR', auto: true }, ids = (...all: Media[]) => bookingsIn(all).map((x) => x.m.id)
    expect(ids(part('a', ['a', 'b'], auto), part('b', ['a', 'b'], auto))).toEqual(['a'])
    expect(ids(part('a', ['a', 'b'], auto), part('b', ['a', 'b'], { ...auto, auto: undefined }))).toEqual(['b'])
    expect(ids(part('a', ['a', 'b']), part('b', ['a', 'b'], auto))).toEqual(['b'])
    // taken apart again
    expect(ids(part('a', ['a', 'b'], auto), made('b', auto))).toEqual(['a', 'b'])
  })

  test('by time, shop and person', () => {
    const euro = list.filter((x) => x.b.currency === 'EUR')
    expect(byTime(euro, 'year')).toEqual([{ key: '2023', amount: 3.75, n: 1 }, { key: '2024', amount: 6.24, n: 1 }])
    expect(byTime(euro, 'month')).toHaveLength(20)
    expect(byShop(euro).map((s) => [s.id, s.name, s.amount])).toEqual([['bäckerei', bakery.shop, 6.24], [undefined, market.shop, 3.75]])
    expect(byPerson(euro).map((s) => [s.id, s.amount])).toEqual([['anna', 6.24], ['laura', 6.24], [undefined, 3.75]])
  })

  test('prices of one piece', () => {
    const [bun] = prices(list)
    expect(bun).toMatchObject({ thing: 'bun', currency: 'EUR', min: 0.39, max: 0.49 })
    expect(bun.average).toBeCloseTo(0.44)
    expect(rise(bun)).toBeCloseTo(0.256, 2)
    expect(prices(list).find((p) => p.text === 'Äpfel')).toMatchObject({ unit: 'kg', bought: [{ date: market.date }] })
  })

  test('what no item says', () => {
    expect(missing(of(bakery))).toBe(0)
    expect(missing({ amount: 2, items: [{ text: 'Kaffee', amount: 0.99 }] })).toBe(1.01)
  })
})

describe('the shop is an organisation', () => {
  const photo = (id: string) => ({ id, props: {} }) as Media
  const said = (doc: Awaited<ReturnType<typeof newBook>>, id: string) => Object.fromEntries(['name', 'tel', 'email', 'taxNo', 'adr'].map((k) => [k, propsOf(getThing(doc, id), k).length]))

  test('made once, with what the receipt says, its source and a sign; the next receipt finds it', async () => {
    const doc = await newBook(), first = placeSeller(doc, ME, from(bakery), photo('a')), t = getThing(doc, first.to!)!
    expect([displayName(t), propsOf(t, 'taxNo').map(([, p]) => propValue(p)), addressWords(doc, first)]).toEqual([bakery.shop, [bakery.taxNo], `${bakery.street}, ${bakery.town}`])
    expect(autoProps(t)).toHaveLength(5)
    expect(propsOf(t).every(([, p]) => sourcesOf(p)[0]?.media === 'a')).toBe(true)
    // read badly, or only part of it
    for (const s of [from(bakery), { ...from(bakery), name: 'BACKEREI BEISPIEI' }, { name: 'Bäckerei Beispiel GmbH', address: from(bakery).address }, { taxNo: bakery.taxNo }]) expect(placeSeller(doc, ME, s, photo('b'))).toMatchObject({ to: first.to })
    expect(said(doc, first.to!)).toEqual({ name: 1, tel: 1, email: 1, taxNo: 1, adr: 1 })
    checked(doc, ME, autoProps(t))
    expect(autoProps(t)).toEqual([])
  })

  test('one that is there gets what it has not yet; a further branch is a further address', async () => {
    const doc = await newBook()
    addInvented(doc)
    const here = placeSeller(doc, ME, from(bakery), photo('a')), there = placeSeller(doc, ME, { ...from(bakery), address: 'Ringstraße 31, 50674 Köln', tel: undefined, email: undefined }, photo('b'))
    expect([here.to, there.to]).toEqual(['bäckerei', 'bäckerei'])
    expect(said(doc, 'bäckerei')).toEqual({ name: 1, tel: 1, email: 1, taxNo: 1, adr: 2 })
    expect(addressWords(doc, there)).toContain('Ringstraße 31')
  })

  test('two shops never become one', async () => {
    const doc = await newBook(), one = placeSeller(doc, ME, from(bakery), photo('a'))
    // next door in the same house, and a namesake elsewhere with another tax number
    for (const s of [{ name: 'Mustermarkt', address: from(bakery).address }, { name: bakery.shop, address: 'Ringstraße 31, 50674 Köln', taxNo: 'DE123456789' }]) expect(placeSeller(doc, ME, s, photo('b')).to).not.toBe(one.to)
    expect(placeSeller(doc, ME, { name: 'Unbekannt' }, photo('c'))).toEqual({})
  })

  test('merged it stays found, deleted it is not made again', async () => {
    const doc = await newBook(), kept = org(doc, 'Backstube'), { to } = placeSeller(doc, ME, from(bakery), photo('a'))
    mergeThings(doc, ME, [kept, to!])
    expect(findSeller(doc, from(bakery))).toBe(kept)
    softDeleteThing(doc, ME, kept)
    expect(placeSeller(doc, ME, from(bakery), photo('b'))).toEqual({})
  })

  test('somebody says it is another one: the address goes along, and the next receipt knows', async () => {
    const doc = await newBook(), m = photo('a'), first = placeSeller(doc, ME, from(bakery), m), other = org(doc, 'Backstube')
    const b: Booking = { amount: 1, currency: 'EUR', shop: bakery.shop, to: other, at: moveAddress(doc, ME, first, other, m, []) }
    expect([said(doc, first.to!).adr, said(doc, other).adr, !!b.at]).toEqual([0, 1, true])
    expect(findSeller(doc, from(bakery), [{ m, b, date: '' }])).toBe(other)
  })
})

describe('who and what is meant', () => {
  const at = (shop: string, b: Partial<Booking> = {}, id = shop) => ({ m: { id } as Media, date: '2024-10-04', b: { amount: 1, currency: 'EUR', shop, ...b } })

  test('the thing with that name; what was said once counts for all printed the same way', async () => {
    const doc = await newBook(), rolls = topicFor(doc, ME, 'Brötchen'), coffee = topicFor(doc, ME, 'Kaffee'), other = org(doc, 'Mustermarkt')
    const item = (text: string, thing?: string): Item => ({ text, amount: 1, ...(thing !== undefined && { thing }) })
    const list = settled(doc, [at('A', { to: other, items: [item('KFF. GEM.', coffee)] }, '1'), at('A', { items: [item('Kff gem'), item('BRÖTCHEN'), item('Tüte')] }, '2'), at('B', { items: [item('Kaffee', '')] }, '3')])
    expect(list.map((x) => x.b.to)).toEqual([other, other, undefined])
    expect(list[1].b.items!.map((i) => i.thing)).toEqual([coffee, rolls, undefined])
    expect(list[2].b.items![0].thing).toBe('')
  })
})
