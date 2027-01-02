import { bookedOn, bookingsIn, byPerson, byShop, byTime, currencies, prices, rise, sum, type Booked, type Booking, type Share } from '../../model/booking'
import { bookingPatch, noBookingPatch } from '../../model/bookingEdit'
import { settled } from '../../model/bookingWho'
import type { Media } from '../../model/media'
import { getThing, propsOf, resolveWho } from '../../model/ops'
import { KIND } from '../../model/schema'
import { addressWords } from '../../model/seller'
import { fold } from '../../model/text'
import { topicNames } from '../../model/topics'
import { booking, ref } from '../describe'
import { action, bad, media, mediaName, sees, thing, type Context } from '../run'
import { date, id, list, maybe, moment, number, object, oneOf, text } from '../schema'

/* What was spent: bookings on receipts, sums of them, and what things cost. */

const bookings = async (c: Context): Promise<Booked[]> => settled(c.doc, bookingsIn((await c.library.all()).filter((m) => sees(c, m))))
/** Of several photos of one receipt the one that has the booking. */
const holder = async (c: Context, m: Media) => (m.props.piece ? ((all) => bookedOn(m, (id) => all.find((x) => x.id === id && sees(c, x))))(await c.library.all()) : m)
const shown = (c: Context, m: Media, b: Booked | undefined) => ({ id: m.id, name: mediaName(m), booking: b && booking(c, b.b) })
const one = async (c: Context, m: Media) => shown(c, m, (await bookings(c)).find((x) => x.m.id === m.id))
const round = (n: number) => Math.round(n * 1000) / 1000
/** With an id only for whoever may read that entry. */
const named = (c: Context, id: string | undefined, name = '') => (id && ref(c, id).name ? ref(c, id) : { name })

const item = object({
  text: text('What it is called on the receipt, as printed.', { maxLength: 300 }),
  thing: maybe(text('Id of the thing it is ("Brötchen"), so that its prices are compared over time. Leave out if you are not sure: a thing of the same name is found by itself. Empty: none.', { maxLength: 100 })),
  quantity: maybe(number('How many, or how much of "unit". Left out: 1.', 0.0001, 1_000_000)),
  unit: maybe(text('Like "kg", "g", "l"; left out for pieces.', { maxLength: 20 })),
  amount: number('What all of it cost together. Below 0: a discount, a deposit that came back.', -1e9, 1e9),
})
const range = { from: maybe(date('From this day, month or year on.')), to: maybe(date('Up to and with this day, month or year.')) }
const within = (x: Booked, i: { from?: string; to?: string }) => (!i.from || x.date >= i.from) && (!i.to || x.date.slice(0, i.to.length) <= i.to)

export const moneyActions = [
  action({
    name: 'set_booking',
    title: 'api.set-booking',
    about: 'Says what was spent, on the photo or file that proves it (a receipt, a bill, a screenshot of a bank); one for each. The app reads receipts by itself: get_media gives that as "booking", with "auto" while nobody checked it. What is given replaces what was there, the rest stays; "items" replaces all items. Copy what is printed and leave out what is not there. Whom the money went to is an organisation: look for it first (search, by name, address or phone), else create it, and put the address (the most important part), phone, mail and tax number on the receipt into its fields, not here. Without a receipt put a short text into the library first (add_file).',
    effect: 'change',
    needs: [],
    input: object({
      id: id('Id of the photo or file.'),
      amount: maybe(number('The total. Needed for a new one. Below 0: money that came back.', -1e9, 1e9)),
      currency: maybe(text('ISO 4217, like "EUR" (the usual).', { pattern: '^[A-Za-z]{3}$', maxLength: 3 })),
      date: maybe(moment('When it was paid.')),
      from: maybe(list(id('Id of a person.'), 'Who bought it. Only if you were told.', 20)),
      to: maybe(text('Id of the organisation the money went to. Empty: none.', { maxLength: 100 })),
      at: maybe(text('Which of its addresses, if it has several: the id of that field. Left out: the one it has.', { maxLength: 100 })),
      shop: maybe(text('What it is called on the receipt, as printed.', { maxLength: 300 })),
      items: maybe(list(item, 'What was bought, line by line.', 500)),
    }),
    run: async (c, { id, ...i }) => {
      const m = await holder(c, await media(c, id, 'write')), before = m.props.booking
      for (const p of i.from ?? []) thing(c, p, 'read', [KIND.person])
      if (i.to) thing(c, i.to, 'read', [KIND.org])
      const to = i.to ?? before?.to
      if (i.at && !(to && propsOf(getThing(c.doc, resolveWho(c.doc, to)), 'adr').some(([id]) => id === i.at))) throw bad('"at" is no address of that organisation')
      for (const x of i.items ?? []) if (x.thing) thing(c, x.thing, 'read', [KIND.topic])
      const amount = i.amount ?? before?.amount ?? (i.items?.length ? sum(i.items.map((x) => x.amount)) : undefined)
      if (amount === undefined) throw bad('"amount" is missing')
      return one(c, await c.library.change(m.id, bookingPatch(c.user, { ...before, ...(i.to !== undefined && { at: undefined }), ...i, amount, currency: i.currency ?? before?.currency ?? 'EUR' } as Booking)))
    },
  }),
  action({
    name: 'remove_booking',
    title: 'api.remove-booking',
    about: 'Says that a photo or file proves no spending: what was entered or read there goes, and it is not read again. The file stays.',
    effect: 'danger',
    needs: [],
    input: object({ id: id('Id of the photo or file.') }),
    preview: async (c, i) => `Takes the booking off "${mediaName(await media(c, i.id, 'delete'))}"`,
    run: async (c, i) => {
      const m = await media(c, (await holder(c, await media(c, i.id, 'delete'))).id, 'delete')
      return shown(c, await c.library.change(m.id, noBookingPatch(m, c.user)), undefined)
    },
  }),
  action({
    name: 'get_spending',
    title: 'api.get-spending',
    about: 'What was spent: in all, by month or year, by shop and by who bought, and the bookings themselves, the newest first. Each currency on its own. What several bought together counts in full for each of them.',
    effect: 'read',
    needs: ['photos.read', 'files.read'],
    input: object({ ...range, by: maybe(oneOf(['month', 'year'], 'Sums for each month (the usual) or year.')), who: maybe(id('Only what this person bought, or what was spent at this organisation.')), words: maybe(text('Only where these words stand in the name of the shop, its address or an item.', { maxLength: 200 })) }),
    run: async (c, i) => {
      const now = (id: string) => resolveWho(c.doc, id), words = fold(i.words ?? '').split(/\s+/).filter(Boolean), who = i.who && now(i.who)
      const all = (await bookings(c)).filter((x) => within(x, i) && (!who || x.b.to === who || x.b.from?.includes(who)) && words.every((w) => fold([x.b.shop, x.b.to && named(c, x.b.to).name && addressWords(c.doc, x.b), x.b.to && named(c, x.b.to).name, ...(x.b.items ?? []).map((n) => n.text)].join(' ')).includes(w)))
      const shares = (list: Share[]) => list.slice(0, 100).map((s) => ({ ...named(c, s.id, s.name), amount: s.amount, bookings: s.n }))
      return {
        sums: currencies(all).map((currency) => {
          const list = all.filter((x) => x.b.currency === currency)
          return { currency, amount: sum(list.map((x) => x.b.amount)), bookings: list.length, times: byTime(list, i.by ?? 'month').map(({ key, amount, n }) => ({ when: key, amount, bookings: n })), shops: shares(byShop(list, now)), people: shares(byPerson(list, now).filter((s) => s.id)) }
        }),
        bookings: all.slice(0, 200).map((x) => ({ id: x.m.id, date: x.date, amount: x.b.amount, currency: x.b.currency, at: named(c, x.b.to, x.b.shop), items: x.b.items?.length })),
        more: all.length > 200 ? all.length - 200 : undefined,
      }
    },
  }),
  action({
    name: 'get_prices',
    title: 'api.get-prices',
    about: 'What things cost, by the receipts: the lowest, highest and average price of one piece, kilogram or litre, how much it rose from the first to the last time, and each purchase. Of one thing, or of everything whose name has these words.',
    effect: 'read',
    needs: ['photos.read', 'files.read'],
    input: object({ thing: maybe(id('Id of a thing.')), words: maybe(text('Words in the name of the thing or of the item.', { maxLength: 200 })), ...range }),
    run: async (c, i) => {
      if (i.thing) thing(c, i.thing, 'read', [KIND.topic])
      const now = (id: string) => resolveWho(c.doc, id), words = fold(i.words ?? '').split(/\s+/).filter(Boolean), only = i.thing && now(i.thing)
      const names = (x: string | undefined) => (x && ref(c, x).name ? topicNames(getThing(c.doc, x)!) : [])
      const found = prices((await bookings(c)).filter((x) => within(x, i)), now).filter((p) => (!only || p.thing === only) && words.every((w) => fold([p.text, ...names(p.thing)].join(' ')).includes(w)))
      return {
        prices: found.slice(0, 50).map((p) => ({
          ...named(c, p.thing, p.text),
          per: p.unit || 'piece',
          currency: p.currency,
          lowest: round(p.min),
          average: round(p.average),
          highest: round(p.max),
          risePercent: rise(p) === undefined ? undefined : Math.round(rise(p)! * 1000) / 10,
          purchases: p.bought.slice(0, 100).map((b) => ({ date: b.date, price: round(b.price), at: named(c, b.to, b.shop), file: b.m.id })),
        })),
        more: found.length > 50 ? found.length - 50 : undefined,
      }
    },
  }),
]
