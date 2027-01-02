import type * as Y from 'yjs'
import { tr } from '@/i18n'
import { intoAreas } from '@/model/areas/route'
import { textParts } from '@/model/address'
import type { Booking } from '@/model/booking'
import { bookingPatch, noBookingPatch } from '@/model/bookingEdit'
import { areasOfFile, type Media } from '@/model/media'
import { mediaOf, patchMedia } from '@/model/mediaStore'
import { addText } from '@/model/mediaText'
import { addProp, findOrCreateOrg, getThing, propsOf } from '@/model/ops'
import { addAddress } from '@/model/places'

export const dropBooking = (m: Media, user: string) => patchMedia(m.id, noBookingPatch(mediaOf(m.id) ?? m, user))

/** Without a receipt it stands with an empty text, which can say what it was for. */
export async function keepBooking(m: Media | undefined, user: string, b: Booking): Promise<string> {
  if (m) {
    patchMedia(m.id, bookingPatch(user, b))
    return m.id
  }
  return addText({ name: `${b.shop || tr('money.booking')}${b.date ? ` ${b.date.slice(0, 10)}` : ''}.md`, by: user, props: { booking: bookingPatch(user, b).props!.booking! } })
}

/** The organisation a receipt is from, new in the address book, with what the receipt says about it. */
export function orgFromReceipt(doc: Y.Doc, user: string, name: string, b: Booking, m?: Media): string {
  return intoAreas(doc, m ? areasOfFile(m) : [], () => {
    const id = findOrCreateOrg(doc, user, name), t = getThing(doc, id)!, parts = b.address ? textParts(b.address) : undefined
    if (b.address && !propsOf(t, 'adr').length) addAddress(doc, user, id, { ...(parts as Record<string, string> | undefined), value: parts ? '' : b.address })
    for (const key of ['tel', 'email'] as const) if (b[key] && !propsOf(t, key).length) addProp(doc, user, t, key, { value: b[key]! })
    return id
  })
}
