import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useRef } from 'react'
import { geoEntry, onGeoChanged } from '@/model/geoCache'
import { focusBox } from '@/model/geoData'
import { followDark, mapStyle, placeData } from './mapStyle'

maplibregl.setWorkerUrl(workerUrl)

/** Zoom for a place without an extent (a house known only as a point). */
const POINT_ZOOM: Record<string, number> = { house: 17.5, street: 16, area: 13, city: 11, region: 7, country: 4 }

/**
 * A small still picture of one place with what is around it (all from this device): the
 * building, street or outline is highlighted, a pin marks the spot.
 */
export default function PlaceMap({ placeKey, onMap }: { placeKey: string; onMap?: (map: maplibregl.Map | null) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const e = geoEntry(placeKey)
    if (!e || !ref.current) return
    const map = new maplibregl.Map({
      container: ref.current,
      // flat: a globe this small would leave most of the picture empty
      style: mapStyle({ globe: false, focus: placeKey }),
      renderWorldCopies: false,
      center: e.center,
      zoom: POINT_ZOOM[e.kind] ?? 12,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
    })
    const fit = () => {
      const cur = geoEntry(placeKey)
      if (!cur) return
      const [w, s, east, n] = focusBox(cur)
      const tiny = Math.abs(east - w) < 0.0006 && Math.abs(n - s) < 0.0006
      if (tiny) map.jumpTo({ center: cur.center, zoom: POINT_ZOOM[cur.kind] ?? 12 })
      else map.fitBounds([w, s, east, n], { padding: 24, maxZoom: cur.kind === 'house' ? 18 : 17, duration: 0 })
    }
    fit()
    onMap?.(map)
    new maplibregl.Marker({ color: '#ff3b30', scale: 0.8 }).setLngLat(e.center).addTo(map)
    const off = onGeoChanged(() => {
      if (!map.isStyleLoaded()) return
      const { shapes, labels } = placeData()
      ;(map.getSource('places') as GeoJSONSource | undefined)?.setData(shapes)
      ;(map.getSource('labels') as GeoJSONSource | undefined)?.setData(labels)
      fit()
    })
    const offDark = followDark(map, { focus: placeKey })
    const ro = new ResizeObserver(() => map.resize())
    ro.observe(ref.current)
    return () => {
      off()
      offDark()
      ro.disconnect()
      onMap?.(null)
      map.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey])
  return (
    <div className="absolute inset-0">
      <div ref={ref} className="h-full w-full" />
    </div>
  )
}
