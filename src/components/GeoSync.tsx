import { useEffect, useRef } from 'react'
import { useApp } from '@/context'
import { loadGeo, setGeoKey, syncGeo } from '@/model/geoCache'
import { loadPlaces, setGeoFetchKey } from '@/model/geoFetch'
import { addressPlaceKeys } from '@/model/geoPeople'
import { runPlaceQueue, usePlaceQueue } from '@/model/placeQueue'
import { useSyncStatus } from './Settings'

/**
 * Keeps the map data on this device up to date: downloads what others loaded (on start, when back
 * online, every 10 minutes) and loads the places of addresses that are entered here.
 * Addresses that were already there are not loaded automatically (that is "Karten für alle
 * Adressen laden" in the settings, or the button next to a place).
 */
export function GeoSync() {
  const { doc, user, accessKey } = useApp()
  const { online } = useSyncStatus()
  useEffect(() => {
    setGeoKey(accessKey)
    setGeoFetchKey(accessKey)
  }, [accessKey])

  useEffect(() => {
    void loadGeo()
    if (!online) return
    void syncGeo()
    const t = setInterval(() => void syncGeo(), 10 * 60 * 1000)
    return () => clearInterval(t)
  }, [online])

  // the exact spots of imported places
  const searching = usePlaceQueue((s) => s.total > 0)
  useEffect(() => (online && searching ? runPlaceQueue(doc, user, accessKey) : undefined), [online, searching, doc, user, accessKey])

  // new places of addresses typed on this device: loaded a few seconds after typing stops
  const known = useRef<Set<string> | null>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let localChange = false
    const check = () => {
      const all = addressPlaceKeys(doc)
      const fresh = known.current ? [...all.values()].filter((t) => !known.current!.has(t.key)) : []
      known.current = new Set(all.keys())
      // what arrives from others is theirs to load (and comes with the next download)
      if (localChange && fresh.length && navigator.onLine) void loadPlaces(fresh)
      localChange = false
    }
    const onTx = (tr: { local: boolean }) => {
      if (tr.local) localChange = true
      clearTimeout(timer)
      timer = setTimeout(check, 4000)
    }
    // the addresses that are there when the app starts are the starting point
    const start = setTimeout(check, 1500)
    doc.on('afterTransaction', onTx)
    return () => {
      clearTimeout(timer)
      clearTimeout(start)
      doc.off('afterTransaction', onTx)
    }
  }, [doc])
  return null
}
