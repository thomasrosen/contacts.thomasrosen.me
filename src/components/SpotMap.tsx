import type { GeoJSONSource } from 'maplibre-gl'
import { useEffect, useRef } from 'react'
import { onGeoChanged } from '@/model/geoCache'
import type { GeoKind, LngLat } from '@/model/geoData'
import { fromWorld } from '@/model/sheetFit'
import { PIN } from '@/model/mark'
import type { Laid } from '@/model/sheetLaid'
import { followTiles, maplibregl } from './mapEngine'
import { followDark, mapStyle, placeData } from './mapStyle'
import { markElement } from './markDraw'
import { showSheets } from './sheetTiles'

const ZOOM: Record<GeoKind, number> = { house: 16.5, street: 15.5, area: 13, city: 11, region: 7, country: 4 }

/** The pin of a place: its mark on a white disc with a point at the spot. */
export function placePin(mark: string) {
  const el = document.createElement('div')
  el.className = 'place-pin'
  el.appendChild(markElement(mark || PIN))
  return el
}

/**
 * The map of one place. Still, a tap on it is the parent's; while `moving`, the map can be panned
 * and zoomed, and the pin is dragged or set with a tap.
 */
export default function SpotMap({ center, kind, focus, mark, moving, onMove, sheet, pin: pinned = true }: { center: LngLat; kind: GeoKind; focus?: string; mark: string; moving: boolean; onMove: (at: LngLat) => void; /** a picture of a map that lies there */ sheet?: Laid; pin?: boolean }) {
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
    const offDark = followDark(map, () => ({ focus }))
    const offTiles = followTiles(map)
    const ro = new ResizeObserver(() => map.resize())
    ro.observe(ref.current!)
    return () => {
      off()
      offDark()
      offTiles()
      ro.disconnect()
      map.remove()
      mapRef.current = null
      pin.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, kind])

  const sheetRef = useRef(sheet)
  useEffect(() => {
    sheetRef.current = sheet
  })
  // moved from elsewhere (typed coordinates, somebody else): follow
  const [lng, lat] = center
  useEffect(() => {
    const map = mapRef.current
    if (!map || moving) return
    if (!sheetRef.current) return void map.jumpTo({ center: [lng, lat], zoom: ZOOM[kind] })
    const [w, n, e, s] = sheetRef.current.fit.box, all = new maplibregl.LngLatBounds(fromWorld([w, s]), fromWorld([e, n]))
    // where it was taken may be far away from what it shows
    const wide = [all.getEast() - all.getWest(), all.getNorth() - all.getSouth()], [cx, cy] = all.getCenter().toArray()
    if (pinned && Math.abs(lng - cx) < wide[0] * 2 && Math.abs(lat - cy) < wide[1] * 2) all.extend([lng, lat])
    map.fitBounds(all, { padding: 20, duration: 0 })
  }, [lng, lat, moving, kind, focus, sheet?.key, pinned])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const lay = () => showSheets(map, sheetRef.current ? [sheetRef.current] : [])
    if (map.isStyleLoaded()) lay()
    else map.once('style.load', lay)
    return () => void map.off('style.load', lay)
  }, [sheet?.key, focus, kind])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !pinned) return
    const m = new maplibregl.Marker({ element: placePin(mark), anchor: 'bottom', offset: [0, -8], draggable: moving }).setLngLat([lng, lat]).addTo(map)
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
  }, [mark, moving, lng, lat, focus, kind, pinned])

  // the sheet on the phone is not to be pulled along while the map is
  return (
    <div className="absolute inset-0" data-base-ui-swipe-ignore={moving ? '' : undefined}>
      <div ref={ref} className="h-full w-full" />
    </div>
  )
}
