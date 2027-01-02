import type * as Y from 'yjs'
import { norm, textParts } from './address'
import type { Booked, Booking, Item } from './booking'
import { displayName, getThing, kindOf, liveThings, memoDoc, propsOf, propValue, resolveWho } from './ops'
import { addressesAt, houseOf, orgAddress } from './places'
import { KIND } from './schema'
import { fold } from './text'
import { stem, topicNames } from './topics'

/*
 * Who and what a booking means, worked out from the address book whenever it is looked at: which
 * organisation stands at the address of the receipt, which thing an item is. Kept is only what somebody
 * said, and that then counts for all other receipts of the same shop and all items printed the same way.
 */

/** In the address book nobody is there for it, somebody said: `to` and `thing` are ''. */
const live = (doc: Y.Doc, id: string | undefined, kind: string) => {
  const now = id && resolveWho(doc, id), t = now ? getThing(doc, now) : undefined
  return t && kindOf(t) === kind ? now : undefined
}

const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w && !/^(gmbh|ag|kg|ohg|eg|ev|e|v|co|mbh|ug|se)$/.test(w))
/** "Mustermarkt Nord GmbH" and "Mustermarkt" */
function sameShop(a: string, b: string) {
  const [short, long] = [words(a), words(b)].sort((x, y) => x.length - y.length)
  return short.join('').length > 2 && short.every((w) => long.includes(w))
}

const digits = (s: string) => s.replace(/\D/g, '').replace(/^(00|0)/, '')
/** Organisations by their phone numbers (the last digits) and mail addresses. */
const reached = (doc: Y.Doc) =>
  memoDoc(doc, 'orgsReached', { keys: ['tel', 'email'] }, () => {
    const out = new Map<string, string>()
    for (const [id, t] of liveThings(doc, KIND.org)) {
      for (const [, p] of propsOf(t, 'tel')) if (digits(propValue(p)).length > 5) out.set(digits(propValue(p)).slice(-8), id)
      for (const [, p] of propsOf(t, 'email')) out.set(propValue(p).trim().toLowerCase(), id)
    }
    return out
  })

/** The organisation a receipt is from: at that address, with that phone number, or by its name where that says enough. */
export function orgFor(doc: Y.Doc, b: Pick<Booking, 'shop' | 'address' | 'tel' | 'email'>): string | undefined {
  const parts = b.address ? textParts(b.address) : undefined, house = parts && houseOf(parts)
  const there = house ? [...new Set(addressesAt(doc, { parts: parts! }).flatMap((e) => (kindOf(e.t) === KIND.org ? [e.id] : [])))] : []
  const named = b.shop ? there.filter((id) => sameShop(displayName(getThing(doc, id)), b.shop!)) : []
  if (named.length === 1) return named[0]
  if (there.length === 1) return there[0]
  const by = reached(doc), known = (b.email && by.get(b.email.trim().toLowerCase())) || (b.tel && digits(b.tel).length > 5 && by.get(digits(b.tel).slice(-8)))
  if (known) return known
  if (!b.shop) return undefined
  // one that says where it is, is somewhere else
  const called = liveThings(doc, KIND.org).filter(([, t]) => norm(displayName(t)) === norm(b.shop) && !(house && orgAddress(t)))
  return called.length === 1 ? called[0][0] : undefined
}

/** The same shop: its name and address as printed. */
const shopKey = (b: Booking) => (b.shop || b.address ? `${fold(b.shop ?? '')}|${norm(b.address)}` : '')
const itemKey = (i: Item) => fold(i.text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** All bookings with the organisations and things they mean; `''`: none, somebody said. */
export function settled(doc: Y.Doc, list: Booked[]): Booked[] {
  const shops = new Map<string, string>(), things = new Map<string, string>()
  // the newest first: what was said last counts
  for (const { b } of list) {
    if (b.to !== undefined && shopKey(b) && !shops.has(shopKey(b))) shops.set(shopKey(b), b.to)
    for (const i of b.items ?? []) if (i.thing !== undefined && itemKey(i) && !things.has(itemKey(i))) things.set(itemKey(i), i.thing)
  }
  const names = memoDoc(doc, 'topicStems', { keys: ['label'] }, () => new Map(liveThings(doc, KIND.topic).flatMap(([id, t]) => topicNames(t).map((n): [string, string] => [stem(n), id]))))
  const found = new Map<string, string | undefined>()
  const shop = (b: Booking) => {
    const key = `${shopKey(b)}|${b.tel ?? ''}|${b.email ?? ''}`
    if (!found.has(key)) found.set(key, orgFor(doc, b))
    return found.get(key)
  }
  return list.map(({ m, b, date }) => {
    const said = b.to ?? shops.get(shopKey(b)), to = said === '' ? '' : (live(doc, said, KIND.org) ?? shop(b))
    const from = b.from?.flatMap((id) => live(doc, id, KIND.person) ?? [])
    const items = b.items?.map((i) => {
      const said = i.thing ?? things.get(itemKey(i)), thing = said === '' ? '' : (live(doc, said, KIND.topic) ?? names.get(stem(i.text)))
      return { ...i, thing }
    })
    return { m, date, b: { ...b, to, from, items } }
  })
}
