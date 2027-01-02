import type * as Y from 'yjs'
import { tr } from '@/i18n'
import { intoAreas } from '@/model/areas/route'
import type { Booking } from '@/model/booking'
import { bookingPatch, noBookingPatch } from '@/model/bookingEdit'
import { areasOfFile, type Media } from '@/model/media'
import { mediaOf, patchMedia } from '@/model/mediaStore'
import { addText } from '@/model/mediaText'
import { findOrCreateOrg } from '@/model/ops'

export const dropBooking = (m: Media, user: string) => patchMedia(m.id, noBookingPatch(mediaOf(m.id) ?? m, user))

/** Without a receipt it stands with an empty text, which can say what it was for. */
export async function keepBooking(m: Media | undefined, user: string, b: Booking): Promise<string> {
  if (m) {
    patchMedia(m.id, bookingPatch(user, b))
    return m.id
  }
  return addText({ name: `${b.shop || tr('money.booking')}${b.date ? ` ${b.date.slice(0, 10)}` : ''}.md`, by: user, props: { booking: bookingPatch(user, b).props!.booking! } })
}

/** The organisation a receipt is from, new in the address book. Its address goes along when the booking is saved (moveAddress). */
export const newShop = (doc: Y.Doc, user: string, name: string, m?: Media): string => intoAreas(doc, m ? areasOfFile(m) : [], () => findOrCreateOrg(doc, user, name))
