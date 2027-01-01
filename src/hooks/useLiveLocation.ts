import { useEffect } from 'react'
import type * as Y from 'yjs'
import { create } from 'zustand'
import type { BookProvider } from '@/browser/provider'
import type { LngLat } from '@/model/geoData'
import { movedOn, saveLive } from '@/model/live'
import { resolveWho } from '@/model/ops'
import { addressAt, Busy } from '@/model/placeFind'
import { useKeyOwner } from './useAreas'

/*
 * Writes down where this device is (src/model/live.ts), if that is switched on here. A web page only knows while
 * it is open and seen: it looks when the app is opened and every few minutes after that, and not all the time
 * like the map (whereAmI.ts), which would use up the battery.
 */

const ON = 'liveLocation', LAST = 'liveLocation.last'
/** Looks this often, so a train ride is not a whole list. */
const EVERY = 5 * 60_000
/** Known only to more metres than this, it may be a street further. */
const ROUGH = 200

type State = { on: boolean; /** the browser or the system does not let the app know */ denied: boolean }
export const useLive = create<State>(() => ({ on: localStorage.getItem(ON) === '1', denied: false }))

/** Switches it on or off on this device. What is written down stays. */
export function setLive(on: boolean) {
  if (on) localStorage.setItem(ON, '1')
  else localStorage.removeItem(ON)
  localStorage.removeItem(LAST)
  useLive.setState({ on, denied: false })
}

/** Where this device last was. Of its own: one that lies at home must not say so each time another one is out. */
const last = (): LngLat | undefined => {
  const [lng, lat] = (localStorage.getItem(LAST) ?? '').split(',').map(Number)
  return lat !== undefined && Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : undefined
}

const position = () => new Promise<GeolocationPosition>((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: true, timeout: 30_000 }))

function watchLive(doc: Y.Doc, provider: BookProvider, user: string) {
  let on = true, busy = false, looked = 0
  const look = async () => {
    if (busy || document.visibilityState !== 'visible' || !provider.synced || Date.now() - looked < EVERY) return
    busy = true
    looked = Date.now()
    try {
      const { coords } = await position(), at: LngLat = [coords.longitude, coords.latitude]
      if (!on) return
      useLive.setState({ denied: false })
      if (coords.accuracy > ROUGH || !movedOn(last(), at)) return
      const parts = await addressAt(at).catch((e: unknown) => {
        // asked too often just now: the next time
        if (e instanceof Busy) throw e
        // without a net the spot is all there is
        return {}
      })
      if (!on) return
      saveLive(doc, user, at, parts)
      localStorage.setItem(LAST, at.join())
    } catch (e) {
      if (on && (e as GeolocationPositionError).code === 1) useLive.setState({ denied: true })
    } finally {
      busy = false
    }
  }
  const now = () => void look()
  now()
  const timer = setInterval(now, 30_000)
  document.addEventListener('visibilitychange', now)
  provider.on('sync', now)
  return () => {
    on = false
    clearInterval(timer)
    document.removeEventListener('visibilitychange', now)
    provider.off('sync', now)
  }
}

/** Only for the account that is signed in: who looks at the app as somebody else is not where they are. */
export function useMayLive(doc: Y.Doc, user: string) {
  const own = useKeyOwner(user)
  return !!user && resolveWho(doc, own) === resolveWho(doc, user)
}

export function useLiveLocation(doc: Y.Doc, provider: BookProvider, user: string) {
  const on = useLive((s) => s.on), mine = useMayLive(doc, user)
  useEffect(() => {
    if (!on || !mine) return
    if (!('geolocation' in navigator)) return useLive.setState({ denied: true })
    return watchLive(doc, provider, resolveWho(doc, user))
  }, [doc, provider, user, on, mine])
}
