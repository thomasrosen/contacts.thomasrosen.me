import { ChevronDown, Download, Globe2, Loader2, MapPinOff, RefreshCw } from 'lucide-react'
import type { Map as MLMap } from 'maplibre-gl'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import type { AddressParts, AdrFacet } from '@/model/address'
import { geoEntry, useGeoVersion } from '@/model/geoCache'
import { spotCenter, targetOf, type GeoTarget } from '@/model/geoData'
import { isLoadingPlace, loadPlaces, onGeoProgress } from '@/model/geoFetch'
import { estimate, fmtKB } from './GeoDialogs'

const PlaceMap = lazy(() => import('./PlaceMap'))

export function useLoading(key: string | undefined) {
  const [loading, setLoading] = useState(() => !!key && isLoadingPlace(key))
  useEffect(() => onGeoProgress(() => setLoading(!!key && isLoadingPlace(key))), [key])
  return loading
}

/** "Nur dieser Ort" / "Mit Umgebung", with the expected size. */
export function LoadMenu({ target, label, variant }: { target: GeoTarget; label: string; variant: 'default' | 'secondary' }) {
  const online = navigator.onLine
  const only = estimate([target], false), around = estimate([target], true)
  const withAround = target.kind !== 'country' && target.kind !== 'region'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button size="sm" variant={variant} disabled={!online} className="shadow-sm" />}>
        {label === 'Neu laden' ? <RefreshCw /> : <Download />} {online ? label : 'Offline'}
        <ChevronDown className="size-3.5 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem className="py-2" onClick={() => void loadPlaces([target], { around: false, force: true })}>
          <span className="flex-1">
            Nur dieser Ort
            <span className="block text-xs text-muted-foreground">etwa {fmtKB(only.bytes)}</span>
          </span>
        </DropdownMenuItem>
        {withAround && (
          <DropdownMenuItem className="py-2" onClick={() => void loadPlaces([target], { around: true, force: true })}>
            <span className="flex-1">
              Mit Umgebung
              <span className="block text-xs text-muted-foreground">
                {spotCenter(target) ? 'Straßen und Häuser ringsum' : target.kind === 'house' ? 'Häuser daneben, Straße' : target.kind === 'street' ? 'Nachbarstraßen, Parks' : 'Flüsse, Parks, große Straßen'} · etwa {fmtKB(around.bytes)}
              </span>
            </span>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The picture of a place (with its surroundings) above the list of who is there, and how to load it. */
export function PlacePanel({ facet, parts }: { facet: AdrFacet; parts: AddressParts }) {
  const { openMap } = useApp()
  const mapRef = useRef<MLMap | null>(null)
  useGeoVersion()
  const target = targetOf(facet, parts)
  const loading = useLoading(target?.key)
  // the big map is a separate chunk: fetch it now, so a tap on the small map opens it at once
  useEffect(() => void import('./WorldMap'), [])
  if (!target) return null
  const entry = geoEntry(target.key)
  const shown = entry && !entry.missing

  return (
    <div className="mx-3 mb-4">
      <div className="relative h-44 overflow-hidden rounded-xl bg-[#f3f1ec] dark:bg-[#2b2c30] shadow-xs ring-1 ring-black/5 dark:ring-white/10">
        {shown ? (
          <button
            className="absolute inset-0 cursor-pointer"
            title="Auf der Karte zeigen"
            onClick={() => {
              // the big map turns to right where this one looks
              const m = mapRef.current
              const c = m?.getCenter()
              openMap({ center: c ? [c.lng, c.lat] : entry.center, zoom: m?.getZoom() ?? 15 })
            }}
          >
            <Suspense fallback={null}>
              <PlaceMap key={`${target.key}|${entry.at}`} placeKey={target.key} onMap={(m) => (mapRef.current = m)} />
            </Suspense>
          </button>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1 px-6 text-center text-sm text-muted-foreground">
            {entry?.missing ? <MapPinOff className="size-6" /> : <Globe2 className="size-6" />}
            {entry?.missing ? 'OpenStreetMap kennt diesen Ort nicht.' : 'Noch keine Karte für diesen Ort.'}
          </div>
        )}
        {loading && (
          <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-background/85 py-1.5 text-xs backdrop-blur">
            <Loader2 className="size-3.5 animate-spin" /> Wird geladen …
          </span>
        )}
        {!loading && (
          <div className="absolute top-2 right-2">
            {shown ? <LoadMenu target={target} label="Neu laden" variant="secondary" /> : <LoadMenu target={target} label="Karte laden" variant="default" />}
          </div>
        )}
      </div>
    </div>
  )
}
