import { create } from 'zustand'
import type { LngLat } from '@/model/geoData'

/*
 * Where this device is. Whoever shows it (the big map, a picture of a map) follows it, and the
 * browser is only asked once for all of them; when nobody shows it any more, it stops.
 */
export type LocationState = 'off' | 'asking' | 'on' | 'denied'
export const useWhere = create<{ state: LocationState; at: LngLat | null; /** exact to so many metres */ acc: number }>(() => ({ state: 'off', at: null, acc: 0 }))

let watch: number | null = null
let users = 0
function end() {
  if (watch !== null) navigator.geolocation.clearWatch(watch)
  watch = null
}
/** Starts following, and asks for the permission if need be. Returns how to stop. */
export function follow() {
  users++
  if (!('geolocation' in navigator)) useWhere.setState({ state: 'denied' })
  else if (watch === null) {
    useWhere.setState({ state: 'asking' })
    watch = navigator.geolocation.watchPosition(
      ({ coords: { longitude, latitude, accuracy } }) => useWhere.setState({ state: 'on', at: [longitude, latitude], acc: accuracy }),
      (e) => {
        if (e.code !== e.PERMISSION_DENIED) return
        end()
        useWhere.setState({ state: 'denied', at: null })
      },
      { enableHighAccuracy: true, maximumAge: 10000 },
    )
  }
  let on = true
  return () => {
    if (!on) return
    on = false
    if (--users) return
    end()
    useWhere.setState({ state: 'off', at: null })
  }
}

/** Allowed already: it can be shown without a question. */
export const mayFollow = async () => {
  try {
    return (await navigator.permissions.query({ name: 'geolocation' })).state === 'granted'
  } catch {
    return false
  }
}
