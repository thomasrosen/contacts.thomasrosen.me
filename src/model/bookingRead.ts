import { missing, tidy, type Booking } from './booking'
import { isPdf, isPicture, isSvg, type Media, type TextPart } from './media'
import { strong } from './mediaMend'
import { isReceipt, labelId, MODELS } from './mediaLabels'
import { wholePicture } from './mediaPictures'
import { mediaOf, patchMedia } from './mediaStore'
import { hasText, textNow } from './mediaText'
import { readPicture } from './ocr'
import { paperOpen, paperSrc } from './paper'
import { linesOn, lookOpen, textOpen } from './photoLook'
import { readReceipt, type Printed } from './receipt'
import { fold } from './text'

/*
 * Makes a booking of every photo and PDF of a receipt by itself, on this device: what is written there
 * was read before (photoLook.ts), receipt.ts knows what it means. Where the items do not add up to the
 * total, the picture is read once more in parts: small prices far to the right get lost in all of it.
 */

/** Counts up when receipts should be read once more; what somebody entered or changed by hand stays. */
export const BOOKING_VERSION = 1

const known = new Map<string, { parts: TextPart[]; is: boolean }>()
/** Whether what is written there is a receipt. */
function saysReceipt(m: Media) {
  const parts = textNow(m.id)?.parts ?? [], before = known.get(m.id)
  if (before?.parts === parts) return before.is
  const is = isReceipt(fold(parts.map((p) => p.text).join(' \n')))
  known.set(m.id, { parts, is })
  return is
}

/** Nobody looked yet whether it is a receipt. First its text is read and the sheet of paper on it found. */
export const bookingOpen = (m: Media) =>
  ((isPicture(m) && !isSvg(m)) || isPdf(m)) &&
  (m.props.bookingBy ?? 0) < BOOKING_VERSION &&
  !m.props.bookingOff &&
  (!m.props.booking || !!m.props.booking.auto) &&
  !!hasText(m.id) &&
  (isPdf(m) || (!textOpen(m) && !(strong() && lookOpen(m)) && !paperOpen(m))) &&
  saysReceipt(m)

/** One part is about as high as what the reading looks at in full; they overlap so that no line is cut. */
const PART = 1500, OVER = 0.08, MOST = 8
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

const complete = (b?: Booking) => !!b?.items?.length && Math.abs(missing(b)) < 0.011
/** What of two readings says more. */
function better(a: Booking | undefined, b: Booking | undefined): Booking | undefined {
  if (!a || !b) return a ?? b
  const [first, other] = complete(a) || (!complete(b) && (a.items?.length ?? 0) > (b.items?.length ?? 0)) ? [a, b] : [b, a]
  return { ...other, items: undefined, ...first }
}

/** What a photo or PDF says was spent. */
export async function readBooking(m: Media): Promise<Booking | undefined> {
  if (!isPicture(m)) return readReceipt((textNow(m.id)?.parts ?? []).map(({ text }) => ({ text })))
  const first = readReceipt(linesOn(m), m.w && m.h ? m.w / m.h : 1)
  if (complete(first)) return first
  const src = m.props.paper && (await paperSrc(m)), picture = src ? await createImageBitmap(await (await fetch(src)).blob()) : await wholePicture(m, strong() ? 4000 : 3000)
  if (!picture) return first
  try {
    return better(readReceipt(await readParts(picture), picture.width / picture.height), first)
  } finally {
    picture.close()
  }
}

/** Reads it and keeps the booking. Without a date it is no receipt but a menu or a price list. False: that can't be done now. */
export async function placeBooking(m: Media, by: string): Promise<boolean> {
  try {
    const found = await readBooking(m), now = mediaOf(m.id) ?? m
    // somebody was faster
    if (now.props.bookingOff || (now.props.booking && !now.props.booking.auto)) return true
    const booking = found?.date ? tidy({ ...found, auto: true }) : undefined
    const { auto = [] } = now.props, purchase = labelId('purchase')
    patchMedia(m.id, {
      by,
      props: { bookingBy: BOOKING_VERSION, ...(booking ? { booking, ...(booking.items && !auto.some((a) => a.id === purchase) ? { auto: [...auto, { id: purchase, by: MODELS.text }] } : {}) } : {}) },
    })
    return true
  } catch (err) {
    console.error('booking', err)
    return false
  }
}
