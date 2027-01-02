import { useMemo } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { bookingsIn, type Booked } from '@/model/booking'
import { settled } from '@/model/bookingWho'
import { library, useMediaVersion } from '@/model/mediaStore'

/** All bookings, the newest first, with the organisations and things they mean. */
export function useBookings(): Booked[] {
  const { doc } = useApp(), version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const booked = useMemo(() => bookingsIn(library().live), [media])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => settled(doc, booked), [doc, version, booked])
}
