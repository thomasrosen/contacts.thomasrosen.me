import { tidy, type Booking } from './booking'
import type { Media, MediaPatch } from './media'
import { labelId } from './mediaLabels'

/* Changing bookings by hand, in the app and by the API. */

/** What somebody says was spent. What was read of a receipt is theirs from then on. */
export const bookingPatch = (by: string, b: Booking): MediaPatch => ({ by, props: { booking: tidy({ ...b, auto: undefined }), bookingOff: null } })

/** There is none, and it is not looked for again. The label that came with it goes too. */
export const noBookingPatch = (m: Media, by: string): MediaPatch => ({
  by,
  props: { booking: null, bookingOff: true, ...(m.props.auto?.some((a) => a.id === labelId('purchase')) ? { auto: m.props.auto.filter((a) => a.id !== labelId('purchase')) } : {}) },
})
