import { useEffect, useMemo, useRef } from 'react'
import type * as Y from 'yjs'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { loadGeo, setGeoKey, syncGeo, useGeoVersion } from '@/model/geoCache'
import type { LngLat } from '@/model/geoData'
import { loadPlaces, setGeoFetchKey } from '@/model/geoFetch'
import { addressPlaceKeys, peoplePlaces } from '@/model/geoPeople'
import { keepSheets, library, useMediaVersion } from '@/model/mediaStore'
import { kindOf, liveThings } from '@/model/ops'
import { runPlaceQueue, usePlaceQueue } from '@/model/placeQueue'
import { livePlaces, parseGeo } from '@/model/places'
import { KIND } from '@/model/schema'
import { fromWorld, onSheet } from '@/model/sheetFit'
import { fitOfMedia } from '@/model/sheetLaid'
import { setTileThings } from '@/model/tiles'
import { useSyncStatus } from './Settings'

/** Every spot on the map: of people, organisations, places and photos. */
function allSpots(doc: Y.Doc): LngLat[] {
  const { places, spots } = peoplePlaces(doc, liveThings(doc).filter(([, t]) => kindOf(t) === KIND.person || kindOf(t) === KIND.org).map(([id]) => id))
  return [
    ...places.flatMap((p) => p.ids.map(() => p.at)),
    ...spots.map((s) => s.at),
    ...livePlaces(doc).flatMap((p) => (p.geo ? [p.geo] : [])),
    ...library().live.flatMap((m) => {
      const at = parseGeo(m.props.geo ?? '')
      return at ? [at] : []
    }),
    // the ground around and under pictures of maps
    ...library().live.flatMap((m) => {
      const fit = fitOfMedia(m)
      return fit ? [0, 25, 50, 75, 100].flatMap((x) => [0, 25, 50, 75, 100].flatMap((y) => (onSheet(fit.area, [x, y]) ? [fromWorld(fit.to([x, y]))] : []))) : []
    }),
  ]
}

/**
 * Keeps the map data on this device up to date: downloads what others loaded (on start, when back
 * online, every 10 minutes) and looks up the places of addresses that are entered here. Also tells
 * the store of map tiles where everything is, so it keeps and fetches the ones around it.
 * Addresses that were already there are not loaded automatically (that is "Adressen
 * auf die Karte setzen" in the settings, or opening the place).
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

  // the tiles around everything there is
  const mediaVersion = useMediaVersion(), geoVersion = useGeoVersion()
  const version = useDocVersion(doc, { debounceMs: 5000 })
  useEffect(() => {
    // after the start has settled
    const t = setTimeout(() => void setTileThings(allSpots(doc)), 6000)
    return () => clearTimeout(t)
  }, [doc, version, mediaVersion, geoVersion, online])

  // the pictures of maps, whole: only when it is others than before, however much else changes
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sheets = useMemo(() => library().live.filter((m) => m.props.sheet && m.ready).map((m) => `${m.id} ${m.preview}`).join(), [mediaVersion])
  useEffect(() => {
    if (!online) return
    const t = setTimeout(() => void keepSheets(), 3000)
    return () => clearTimeout(t)
  }, [sheets, online])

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
