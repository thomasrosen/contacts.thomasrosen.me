import { tr } from '@/i18n'
import { Globe, Loader, MapPinOff, RefreshCw } from '@/components/icons'
import type { Map as MLMap } from 'maplibre-gl'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import type { AddressParts, AdrFacet } from '@/model/address'
import { geoEntry, shownEntry, useGeoVersion } from '@/model/geoCache'
import { targetOf, type GeoTarget } from '@/model/geoData'
import { isLoadingPlace, loadPlaceNow, loadPlaces, onGeoProgress } from '@/model/geoFetch'

const PlaceMap = lazy(() => import('./PlaceMap'))

export function useLoading(key: string | undefined) {
  const [loading, setLoading] = useState(() => !!key && isLoadingPlace(key))
  useEffect(() => onGeoProgress(() => setLoading(!!key && isLoadingPlace(key))), [key])
  return loading
}

/** Looks a place up again that OpenStreetMap did not know. */
export function SearchAgain({ target }: { target: GeoTarget }) {
  return (
    <Button size="sm" variant="secondary" disabled={!navigator.onLine} onClick={() => void loadPlaces([target], { force: true })}>
      <RefreshCw /> {tr('placePanel.search-again')}
    </Button>
  )
}

/** The picture of a place above the list of who is there; it is looked up the first time somebody opens it. */
export function PlacePanel({ facet, parts, mark, onOpen }: { facet: AdrFacet; parts: AddressParts; mark?: string; /** instead of the big map at this place */ onOpen?: () => void }) {
  const { openMap } = useApp()
  const mapRef = useRef<MLMap | null>(null)
  useGeoVersion()
  const target = targetOf(facet, parts)
  const loading = useLoading(target?.key)
  // the big map is a separate chunk: fetch it now, so a tap on the small map opens it at once
  useEffect(() => void import('./WorldMap'), [])
  const key = target?.key
  useEffect(() => {
    if (target && !geoEntry(target.key) && navigator.onLine) loadPlaceNow(target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  if (!target) return null
  const entry = shownEntry(target.key)
  const shown = entry && !entry.missing

  return (
    <div className="mx-3 mb-4">
      <div className="relative h-44 overflow-hidden rounded-xl bg-[#f3f1ec] dark:bg-[#2b2c30] shadow-xs ring-1 ring-black/5 dark:ring-white/10">
        {shown ? (
          <button
            className="absolute inset-0 cursor-pointer"
            title={tr('common.show-on-map')}
            onClick={() => {
              if (onOpen) return onOpen()
              // the big map turns to right where this one looks
              const m = mapRef.current
              const c = m?.getCenter()
              openMap({ center: c ? [c.lng, c.lat] : entry.center, zoom: m?.getZoom() ?? 15 })
            }}
          >
            <Suspense fallback={null}>
              <PlaceMap key={`${target.key}|${entry.at}`} placeKey={target.key} mark={mark} onMap={(m) => (mapRef.current = m)} />
            </Suspense>
          </button>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1 px-6 text-center text-sm text-muted-foreground">
            {entry?.missing ? <MapPinOff className="size-6" /> : <Globe className="size-6" />}
            {entry?.missing ? tr('placePanel.osm-unknown') : tr('placePanel.no-map')}
            {entry?.missing && !loading && <SearchAgain target={target} />}
          </div>
        )}
        {loading && (
          <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-background/85 py-1.5 text-xs backdrop-blur">
            <Loader className="size-3.5 animate-spin" /> {tr('common.loading')}
          </span>
        )}
      </div>
    </div>
  )
}
