import type * as Y from 'yjs'
import { bookingsIn, missing, tidy } from './booking'
import { isPdf, isPicture, isSvg, type Media } from './media'
import { strong } from './mediaMend'
import { isReceipt, labelId, MODELS } from './mediaLabels'
import { wholePicture } from './mediaPictures'
import { library, mediaOf, patchMedia } from './mediaStore'
import { hasText, textNow } from './mediaText'
import { readPicture } from './ocr'
import { leadOf, paperKey, paperOpen, paperShown, wholeOf } from './paper'
import { paperLines } from './paperLines'
import { pieceOpen } from './paperTogether'
import { linesOn, lookOpen, textOpen } from './photoLook'
import { readReceipt, type Printed } from './receipt'
import { placeSeller } from './seller'
import { fold } from './text'

/*
 * Makes a booking of every photo and PDF of a receipt by itself, on this device: what is written there
 * was read before (photoLook.ts), receipt.ts knows what it means. Of a photo the sheet of paper found on
 * it (paper.ts) is read once more in parts: there the lines are straight, and small prices far to the
 * right do not get lost. So is a photo without one where the items do not add up to the total.
 */

/** Counts up when receipts should be read once more; what somebody entered or changed by hand stays. */
export const BOOKING_VERSION = 1

const known = new Map<string, { parts: unknown[]; is: boolean }>()
/** All photos of the document, which can be in several. */
const photosOf = (m: Media) => wholeOf(m)?.parts.map((p) => p.m) ?? [m]
/** Whether what is written there is a receipt, in all photos of it together: the first may show only its top. */
function saysReceipt(m: Media) {
  const parts = photosOf(m).map((x) => textNow(x.id)?.parts), before = known.get(m.id)
  if (before?.parts.length === parts.length && parts.every((p, i) => p === before.parts[i])) return before.is
  const is = isReceipt(fold(parts.flatMap((p) => p ?? []).map((p) => p.text).join(' \n')))
  known.set(m.id, { parts, is })
  return is
}

/** Its text is read, and the sheet of paper on it found. */
const ready = (m: Media) => !!hasText(m.id) && (isPdf(m) || (!textOpen(m) && !(strong() && lookOpen(m)) && !paperOpen(m)))
/** Nobody looked yet whether it is a receipt, or it was another sheet then. Of several photos of one only the first is asked about. */
export const bookingOpen = (m: Media) =>
  ((isPicture(m) && !isSvg(m)) || isPdf(m)) &&
  ((m.props.bookingBy ?? 0) < BOOKING_VERSION || (m.props.bookingOf ?? '') !== (paperKey(m) ?? '')) &&
  leadOf(m).id === m.id &&
  photosOf(m).every((x) => !x.props.bookingOff && (!x.props.booking || !!x.props.booking.auto) && ready(x)) &&
  saysReceipt(m) &&
  !pieceOpen(m)

/** One part is about as high as what the reading looks at in full; they overlap so that no line is cut. */
const PART = 1500, OVER = 0.08, MOST = 12
async function readParts(picture: ImageBitmap): Promise<Printed[]> {
  const { width, height } = picture, n = Math.min(MOST, Math.max(1, Math.round(height / PART))), high = height / n, out: Printed[] = []
  for (let i = 0; i < n; i++) {
    const top = Math.max(0, Math.round((i - OVER) * high)), end = Math.min(height, Math.round((i + 1 + OVER) * high))
    for (const l of await readPicture(await createImageBitmap(picture, 0, top, width, end - top))) {
      const k = (end - top) / height, y = (top / height) * 100 + l.at[1] * k, h = l.at[3] * k, mid = ((y + h / 2) / 100) * n
      if (mid >= i && (mid < i + 1 || i === n - 1)) out.push({ text: l.text, at: [l.at[0], y, l.at[2], h], ...(l.tilt ? { tilt: [l.tilt[0], l.tilt[1], l.tilt[2] * k] } : {}) })
    }
  }
  return out
}

type Read = ReturnType<typeof readReceipt>
/** What the first says, and where it says nothing the other. */
const both = <T extends object>(a: T, b: T): T => ({ ...b, ...Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined)) })
/** Every price was read, and together they are the total. */
const complete = (r: Read) => !!r?.booking.items?.length && !r.guessed && Math.abs(missing(r.booking)) < 0.011
/** What of two readings says more; `a` where both say as much. */
function better(a: Read, b: Read): Read {
  if (!a || !b) return a ?? b
  const [first, other] = complete(a) || (!complete(b) && (a.booking.items?.length ?? 0) >= (b.booking.items?.length ?? 0)) ? [a, b] : [b, a]
  return { guessed: first.guessed, booking: { ...other.booking, items: undefined, ...first.booking }, seller: both(first.seller, other.seller) }
}

/** Nothing more to look for. */
const enough = (r: Read) => complete(r) && !!r!.booking.date

/** What a photo or PDF says was spent. Where the document on a photo is known only that is read, never the photo: there the lines are straight, so each price stands next to its name. */
export async function readBooking(m: Media): Promise<Read> {
  if (!isPicture(m)) return readReceipt((textNow(m.id)?.parts ?? []).map(({ text }) => ({ text })))
  const whole = wholeOf(m)
  if (m.props.paper || whole) {
    const shown = await paperShown(m)
    if (!shown || (whole && !shown.whole)) throw new Error('the document can not be drawn now')
    const sheet = await createImageBitmap(await (await fetch(shown.src)).blob()), ratio = sheet.width / sheet.height
    try {
      const close = readReceipt(await readParts(sheet), ratio)
      // small print below the total is sometimes only made out when all of it is looked at; of several photos that was done with each
      return enough(close) ? close : better(close, readReceipt(whole ? paperLines(m) : await readPicture(sheet), ratio))
    } finally {
      sheet.close()
    }
  }
  const first = readReceipt(linesOn(m), m.w && m.h ? m.w / m.h : 1)
  if (enough(first)) return first
  const picture = await wholePicture(m, strong() ? 4000 : 3000)
  if (!picture) return first
  try {
    return better(readReceipt(await readParts(picture), picture.width / picture.height), first)
  } finally {
    picture.close()
  }
}

/** Reads it and keeps the booking, with the organisation it is from, which is made if it is new. Without a date it is no receipt but a menu or a price list. False: that can't be done now. */
export async function placeBooking(doc: Y.Doc, m: Media, by: string): Promise<boolean> {
  try {
    const of = paperKey(m) ?? '', found = await readBooking(m), now = mediaOf(m.id) ?? m, others = photosOf(now).filter((x) => x.id !== m.id)
    // somebody was faster
    if ([now, ...others].some((x) => x.props.bookingOff || (x.props.booking && !x.props.booking.auto))) return true
    const booking = found?.booking.date ? tidy({ ...found.booking, ...placeSeller(doc, by, found.seller, now, bookingsIn(library().live)), auto: true }) : undefined
    const { auto = [] } = now.props, purchase = labelId('purchase')
    patchMedia(m.id, {
      by,
      props: { bookingBy: BOOKING_VERSION, bookingOf: of || null, ...(booking ? { booking, ...(booking.items && !auto.some((a) => a.id === purchase) ? { auto: [...auto, { id: purchase, by: MODELS.text }] } : {}) } : {}) },
    })
    // read on its own before the others were found: now it is one booking
    for (const x of others) if (x.props.booking) patchMedia(x.id, { by, props: { bookingBy: BOOKING_VERSION, booking: null } })
    return true
  } catch (err) {
    console.error('booking', err)
    return false
  }
}
