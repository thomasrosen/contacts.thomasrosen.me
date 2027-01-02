import type * as Y from 'yjs'
import type { Booked, Booking, Item } from './booking'
import { displayName, liveThings, memoDoc } from './ops'
import { KIND } from './schema'
import { live } from './seller'
import { fold } from './text'
import { stem, topicNames } from './topics'

/*
 * Who and what a booking means, worked out from the address book whenever it is looked at: who somebody
 * merged is by now, which thing an item is. Kept is only what somebody said, and that then counts for all
 * items printed the same way. Which organisation a receipt is from is kept when it is read (seller.ts).
 */

const itemKey = (i: Item) => fold(i.text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** All bookings with the organisations and things they mean; `''`: none, somebody said. */
export function settled(doc: Y.Doc, list: Booked[]): Booked[] {
  const shops = new Map<string, string>(), things = new Map<string, string>()
  // the newest first: what was said last counts
  for (const { b } of list) {
    if (b.to && b.shop && !shops.has(fold(b.shop))) shops.set(fold(b.shop), b.to)
    for (const i of b.items ?? []) if (i.thing !== undefined && itemKey(i) && !things.has(itemKey(i))) things.set(itemKey(i), i.thing)
  }
  const names = memoDoc(doc, 'topicStems', { keys: ['label'] }, () => new Map(liveThings(doc, KIND.topic).flatMap(([id, t]) => topicNames(t).map((n): [string, string] => [stem(n), id]))))
  const called = memoDoc(doc, 'orgsCalled', { keys: ['name'] }, () => new Map(liveThings(doc, KIND.org).map(([id, t]) => [fold(displayName(t)), id])))
  /** Nobody knew yet when it was read, or there is only a name on it. */
  const byName = (b: Booking) => (b.shop ? (live(doc, shops.get(fold(b.shop)), KIND.org) ?? called.get(fold(b.shop))) : undefined)
  return list.map(({ m, b, date }) => {
    const to = b.to === '' ? '' : (live(doc, b.to, KIND.org) ?? byName(b))
    const from = b.from?.flatMap((id) => live(doc, id, KIND.person) ?? [])
    const items = b.items?.map((i) => {
      const said = i.thing ?? things.get(itemKey(i)), thing = said === '' ? '' : (live(doc, said, KIND.topic) ?? names.get(stem(i.text)))
      return { ...i, thing }
    })
    return { m, date, b: { ...b, to, from, items } }
  })
}
