import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useRef } from 'react'
import { onGeoChanged } from '@/model/geoCache'
import type { GeoKind, LngLat } from '@/model/geoData'
import { followDark, mapStyle, placeData } from './mapStyle'

maplibregl.setWorkerUrl(workerUrl)

const ZOOM: Record<GeoKind, number> = { house: 16.5, street: 15.5, area: 13, city: 11, region: 7, country: 4 }

/** The pin of a place: its emoji on a white disc with a point at the spot. */
export function placePin(emoji: string) {
  const el = document.createElement('div')
  el.className = 'place-pin'
  const face = document.createElement('span')
  face.textContent = emoji || '📍'
  el.appendChild(face)
  return el
}

/**
 * The map of one place. Still, a tap on it is the parent's; while `moving`, the map can be panned
 * and zoomed, and the pin is dragged or set with a tap.
 */
export default function SpotMap({ center, kind, focus, emoji, moving, onMove }: { center: LngLat; kind: GeoKind; focus?: string; emoji: string; moving: boolean; onMove: (at: LngLat) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const pin = useRef<maplibregl.Marker | null>(null)
  const move = useRef(onMove)
  useEffect(() => {
    move.current = onMove
  })

  useEffect(() => {
    const map = new maplibregl.Map({
      container: ref.current!,
      style: mapStyle({ globe: false, focus }),
      renderWorldCopies: false,
      center,
      zoom: ZOOM[kind],
      maxZoom: 19,
      attributionControl: false,
      fadeDuration: 0,
      pitchWithRotate: false,
      dragRotate: false,
    })
    map.touchZoomRotate.disableRotation()
    mapRef.current = map
    if (import.meta.env.DEV) (window as unknown as { __spot: maplibregl.Map }).__spot = map
    const off = onGeoChanged(() => {
      if (!map.isStyleLoaded()) return
      const { shapes, labels } = placeData()
      ;(map.getSource('places') as GeoJSONSource | undefined)?.setData(shapes)
      ;(map.getSource('labels') as GeoJSONSource | undefined)?.setData(labels)
    })
    const offDark = followDark(map, { focus })
    const ro = new ResizeObserver(() => map.resize())
    ro.observe(ref.current!)
    return () => {
      off()
      offDark()
      ro.disconnect()
      map.remove()
      mapRef.current = null
      pin.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, kind])

  // moved from elsewhere (typed coordinates, somebody else): follow
  const [lng, lat] = center
  useEffect(() => {
    const map = mapRef.current
    if (!map || moving) return
    map.jumpTo({ center: [lng, lat], zoom: ZOOM[kind] })
  }, [lng, lat, moving, kind, focus])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const m = new maplibregl.Marker({ element: placePin(emoji), anchor: 'bottom', offset: [0, -8], draggable: moving }).setLngLat([lng, lat]).addTo(map)
    m.getElement().classList.toggle('is-moving', moving)
    pin.current = m
    const set = (at: maplibregl.LngLat) => {
      m.setLngLat(at)
      move.current([at.lng, at.lat])
    }
    const onClick = (e: maplibregl.MapMouseEvent) => set(e.lngLat)
    m.on('dragend', () => set(m.getLngLat()))
    if (moving) map.on('click', onClick)
    for (const h of [map.dragPan, map.scrollZoom, map.touchZoomRotate, map.doubleClickZoom, map.keyboard]) h[moving ? 'enable' : 'disable']()
    map.touchZoomRotate.disableRotation()
    return () => {
      map.off('click', onClick)
      m.remove()
    }
  }, [emoji, moving, lng, lat, focus, kind])

  // the sheet on the phone is not to be pulled along while the map is
  return (
    <div className="absolute inset-0" data-base-ui-swipe-ignore={moving ? '' : undefined}>
      <div ref={ref} className="h-full w-full" />
    </div>
  )
}
