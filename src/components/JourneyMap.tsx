import { tr } from '@/i18n'
import type { Feature } from 'geojson'
import type { GeoJSONSource } from 'maplibre-gl'
import { useEffect, useRef, useState } from 'react'
import { useApp } from '@/context'
import { useDark } from '@/hooks/useDark'
import { onGeoChanged } from '@/model/geoCache'
import { closest } from '@/model/eventArea'
import type { LngLat } from '@/model/geoData'
import { WAY_COLORS, type Item, type Journey, type Leg } from '@/model/journey'
import type { Shown } from '@/model/mediaMany'
import { EVENT_MARK } from '@/model/mark'
import type { Laid } from '@/model/sheetLaid'
import { followTiles, maplibregl } from './mapEngine'
import { mapThings, type MapItem } from './mapThings'
import { followDark, mapStyle, placeData } from './mapStyle'
import { showSheets } from './sheetTiles'
import { needleEl } from './signDraw'

const WAY = 'way'

const way = (legs: Leg[], by: string[], day: string | null): Feature[] =>
  legs.map((l) => ({
    type: 'Feature',
    properties: { color: WAY_COLORS[Math.max(0, by.indexOf(l.by)) % WAY_COLORS.length], on: !day || l.chapter === day },
    geometry: { type: 'LineString', coordinates: [l.from, l.to] },
  }))

/**
 * The map of an event: the way that was taken with all that has a spot, on `day` only what belongs
 * to it, over the pictures of maps that are about it. The place itself looks as on its own page (SpotMap.tsx). It looks at what is shown, so it follows while one reads on.
 */
export default function JourneyMap({ journey, mark = '', day, sheets, onEvent, onPhotos }: { journey: Journey; /** what the place is shown with (model/mark.ts) */ mark?: string; day: string | null; sheets: Laid[]; onEvent: (key: string) => void; onPhotos: (list: Shown[], el: HTMLElement) => void }) {
  const { doc } = useApp(), dark = useDark(), { focus } = journey
  const ref = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const things = useRef<ReturnType<typeof mapThings> | null>(null)
  const [ready, setReady] = useState(false)
  const on = useRef({ onEvent, onPhotos })
  useEffect(() => {
    on.current = { onEvent, onPhotos }
  })
  const data = useRef<Feature[]>([])
  const view = useRef<{ box: maplibregl.LngLatBoundsLike; maxZoom: number } | null>(null)

  useEffect(() => {
    const map = new maplibregl.Map({
      container: ref.current!,
      style: mapStyle({ globe: false, focus }),
      renderWorldCopies: false,
      center: journey.area?.center ?? [10, 51],
      zoom: 5,
      maxZoom: 18.5,
      attributionControl: false,
      fadeDuration: 0,
      dragRotate: false,
      pitchWithRotate: false,
    })
    map.touchZoomRotate.disableRotation()
    mapRef.current = map
    if (import.meta.env.DEV) (window as unknown as { __journey: maplibregl.Map }).__journey = map
    map.once('style.load', () => {
      map.addSource(WAY, { type: 'geojson', data: { type: 'FeatureCollection', features: data.current } })
      const layout = { 'line-cap': 'round', 'line-join': 'round' } as const
      map.addLayer({ id: `${WAY}-case`, type: 'line', source: WAY, layout, filter: ['get', 'on'], paint: { 'line-color': '#fff', 'line-width': 6, 'line-opacity': 0.8 } })
      map.addLayer({ id: WAY, type: 'line', source: WAY, layout, paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': ['case', ['get', 'on'], 1, 0.3] } })
      things.current = mapThings(map, doc, {
        open: (it) => it.k === 'spot' && on.current.onEvent(it.s.key),
        list: (items) => {
          const first = items.find((x) => x.k === 'spot')
          const photos = items.flatMap((x) => (x.k === 'photo' ? [x.m] : []))
          if (first?.k === 'spot') on.current.onEvent(first.s.key)
          else if (photos.length) on.current.onPhotos(photos, ref.current!)
        },
        marked: () => ({ key: null, ids: [] }),
        photos: (list, el) => on.current.onPhotos(list, el),
      })
      setReady(true)
    })
    const off = onGeoChanged(() => {
      if (!map.isStyleLoaded()) return
      const { shapes, labels } = placeData()
      ;(map.getSource('places') as GeoJSONSource | undefined)?.setData(shapes)
      ;(map.getSource('labels') as GeoJSONSource | undefined)?.setData(labels)
    })
    const offDark = followDark(map, () => ({ focus }))
    const offTiles = followTiles(map)
    const ro = new ResizeObserver(() => {
      map.resize()
      if (view.current) map.fitBounds(view.current.box, { padding: 48, maxZoom: view.current.maxZoom, duration: 0 })
    })
    ro.observe(ref.current!)
    return () => {
      things.current?.stop()
      things.current = null
      off()
      offDark()
      offTiles()
      ro.disconnect()
      map.remove()
      mapRef.current = null
      view.current = null
      setReady(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, focus])

  useEffect(() => {
    if (mapRef.current && ready) showSheets(mapRef.current, sheets, { before: `${WAY}-case` })
  }, [sheets, ready])

  // one place, not a whole area: it has a needle
  const home = !day && journey.area?.km ? journey.area.center : undefined, [lng, lat] = home ?? []
  useEffect(() => {
    if (!mapRef.current || !ready || lng === undefined || lat === undefined) return
    const pin = new maplibregl.Marker({ element: needleEl({ org: false, mark }, dark), anchor: 'center', subpixelPositioning: true }).setLngLat([lng, lat]).addTo(mapRef.current)
    // photos taken right there lie on it
    pin.getElement().style.zIndex = '0'
    return () => void pin.remove()
  }, [lng, lat, mark, dark, ready])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    // a map that lies there is no photo next to it
    const lie = new Set(sheets.map((l) => l.m.id))
    const items = journey.chapters.flatMap((c) => (!day || c.date === day ? c.items : [])).filter((x) => !(x.k === 'photo' && lie.has(x.m.id)))
    data.current = way(journey.legs, journey.by, day)
    ;(map.getSource(WAY) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: data.current })
    things.current?.set(items.flatMap(mapItem))
    const seen = items.flatMap((x) => (x.spot ? [{ at: x.spot, zoom: x.zoom ?? closest('house') }] : []))
    // a day without a spot leaves the map where it is
    if (!seen.length && day) return
    const first = !view.current
    // the place itself, as exactly as it is known; of a whole area only what happened in it, if anything did
    const own = !day && journey.sight && (journey.area?.km || !seen.length) ? journey.sight : undefined
    const spots = [...seen.map((x) => x.at), ...(own ? [[own.box[0], own.box[1]] as LngLat, [own.box[2], own.box[3]] as LngLat] : [])]
    const box = spots.length ? boxOf(spots) : ([5.9, 47.3, 15, 55] as const)
    const maxZoom = Math.max(own?.zoom ?? 0, ...seen.map((x) => x.zoom)) || closest('house')
    view.current = { box: [...box], maxZoom }
    map.fitBounds([...box], { padding: 48, maxZoom, duration: first ? 0 : 900 })
  }, [journey, day, ready, sheets])

  return (
    <div className="absolute inset-0" data-base-ui-swipe-ignore="">
      <div ref={ref} className="h-full w-full" />
      <span className="pointer-events-none absolute bottom-1 left-2 rounded-full bg-background/60 px-1.5 text-3xs text-foreground/70">{tr('journeyMap.osm')}</span>
    </div>
  )
}

function boxOf(spots: LngLat[]) {
  const x = spots.map((p) => p[0]), y = spots.map((p) => p[1])
  return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)] as const
}

function mapItem(x: Item): MapItem[] {
  if (!x.spot) return []
  if (x.k === 'photo') return [{ k: 'photo', at: x.spot, m: x.m }]
  return [x.k === 'event' ? pin(x.key, x.spot, EVENT_MARK, x.e.title) : pin(x.key, x.spot, '', x.name)]
}
const pin = (key: string, at: LngLat, mark: string, name: string): MapItem => ({ k: 'spot', at, s: { key, at, ids: [], place: key, signs: [{ org: false, mark }], name, selected: false, past: false, rough: false } })
