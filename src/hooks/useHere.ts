import { useEffect, useState } from 'react'
import { follow, useWhere } from '@/components/whereAmI'
import { distance, type LngLat } from '@/model/geoData'

/** So many metres one has to go until a list is sorted again: else it would never stand still. */
const STEP = 100

/** Where one is right now, for as long as that is wanted (`on`): the browser asks whether it may be known. */
export function useHere(on: boolean): { at?: LngLat; denied: boolean; /** asks again after it was denied */ retry: () => void } {
  const [at, setAt] = useState<LngLat>(), [asked, setAsked] = useState(0), denied = useWhere((w) => w.state === 'denied')
  useEffect(() => {
    if (!on) return
    const take = () => {
      const { at: now } = useWhere.getState()
      if (now) setAt((last) => (last && distance(last, now) < STEP ? last : now))
    }
    const stop = follow(), off = useWhere.subscribe(take)
    take()
    return () => {
      off()
      stop()
    }
  }, [on, asked])
  return { at: on ? at : undefined, denied: on && denied, retry: () => setAsked((n) => n + 1) }
}
