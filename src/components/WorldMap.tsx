import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl'
import type { Point } from 'geojson'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { Download, Loader2, LocateFixed, Minus, Plus, Users } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { filteredIds } from '@/model/filter'
import { geoEntry, onGeoChanged, useGeoVersion } from '@/model/geoCache'
import { onGeoProgress, type GeoProgress } from '@/model/geoFetch'
import { peoplePlaces, placeOf, type MapPlace } from '@/model/geoPeople'
import { currentPhoto, displayName, getThing, initials, kindOf, propsOf } from '@/model/ops'
import { cachedPhotoSrc, photoSrc } from '@/model/photos'
import { hasParts, partsOf } from '@/model/address'
import { focusBox, targetOf } from '@/model/geoData'
import { LoadAllDialog } from './GeoDialogs'
import { onMapCamera, peekMapCamera, setMapShown, takeMapCamera } from './mapCamera'
import { floatPill, floatSurface, MainViewNav } from './MainViewSwitch'
import { cn } from '@/lib/utils'
import { PersonContextMenu, pointOf } from './PersonActions'
import { globeLight } from './globeLight'
import { myLocation, type LocationState } from './myLocation'
import { COLORS, followDark, mapStyle, placeData } from './mapStyle'

maplibregl.setWorkerUrl(workerUrl)

type Camera = { center: [number, number]; zoom: number; bearing: number }
const loadCamera = (): Camera | null => {
  try {
    return JSON.parse(localStorage.getItem('mapCamera') ?? 'null')
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- people markers (HTML, Apple style)

function avatar(doc: ReturnType<typeof useApp>['doc'], id: string, size: number) {
  const t = getThing(doc, id)
  const el = document.createElement('span')
  const org = kindOf(t) === 'org'
  el.className = 'map-avatar'
  el.style.cssText = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px;border-radius:${org ? '24%' : '50%'}`
  const photo = currentPhoto(t)
  const show = (src: string) => {
    el.textContent = ''
    const img = document.createElement('img')
    img.src = src
    img.alt = ''
    img.draggable = false
    img.style.objectFit = org ? 'contain' : 'cover'
    el.style.background = org ? '#fff' : ''
    el.appendChild(img)
  }
  el.textContent = initials(t)
  const cached = photo && cachedPhotoSrc(photo)
  if (cached) show(cached)
  else if (photo) void photoSrc(photo).then((s) => s && show(s))
  return el
}

/** One marker: up to three faces, the number of people, a name below when zoomed in. */
function markerEl(doc: ReturnType<typeof useApp>['doc'], ids: string[], title: string, label: string, selected: boolean) {
  const el = document.createElement('button')
  el.className = 'map-pin' + (selected ? ' is-selected' : '')
  el.title = title
  const faces = document.createElement('span')
  faces.className = 'map-faces'
  const shown = ids.slice(0, 3)
  shown.forEach((id, i) => {
    const a = avatar(doc, id, ids.length === 1 ? 38 : 32)
    a.style.zIndex = String(10 - i)
    a.style.boxShadow = `0 0 0 2.5px #fff, 0 2px 6px rgba(0,0,0,.35)`
    faces.appendChild(a)
  })
  el.appendChild(faces)
  if (ids.length > 1) {
    const n = document.createElement('span')
    n.className = 'map-count'
    n.textContent = String(ids.length)
    el.appendChild(n)
  }
  if (label) {
    const l = document.createElement('span')
    l.className = 'map-label'
    l.textContent = label
    el.appendChild(l)
  }
  return el
}

const unique = (s: string) => [...new Set(String(s ?? '').split(',').filter(Boolean))]

// ---------------------------------------------------------------- component

/**
 * The people on a globe (MapLibre). Only data on this device is drawn: the continents and the
 * places that were loaded (see geoData.ts). Each person is shown at every address they have, at
 * the most exact place known (house, street, area, town or country). Nearby places are grouped;
 * clicking a group zooms in, clicking a place opens who is there.
 */
export default function WorldMap() {
  const { doc, filter, select, selection, compact, picked, listOpen } = useApp()
  const version = useDocVersion(doc, { debounceMs: 800 })
  const geoVersion = useGeoVersion()
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MLMap | null>(null)
  const locRef = useRef<ReturnType<typeof myLocation> | null>(null)
  const [locState, setLocState] = useState<LocationState>('off')
  const [ready, setReady] = useState(false)
  const [loadAll, setLoadAll] = useState(false)
  const [progress, setProgress] = useState<GeoProgress>({ done: 0, total: 0, failed: 0 })
  useEffect(() => onGeoProgress(setProgress), [])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ids = useMemo(() => filteredIds(doc, filter, { graph: true }), [doc, version, filter])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { places, unplaced } = useMemo(() => peoplePlaces(doc, ids), [doc, ids, version, geoVersion])
  const placesRef = useRef<MapPlace[]>(places)
  placesRef.current = places
  const selectedKey = selection.kind === 'adr' ? targetOf(selection.facet, selection.parts)?.key ?? null : null
  const selectedIds = selection.kind === 'things' ? selection.ids : []
  // pins of the open and of the chosen people are marked
  const markedIds = [...selectedIds, ...picked]
  const selRef = useRef({ key: selectedKey, ids: markedIds })
  selRef.current = { key: selectedKey, ids: markedIds }

  // a small place map was tapped: look exactly where it looked (desktop: in the free middle,
  // between the list and the editor card)
  const editing = selection.kind !== 'none'
  const editingRef = useRef(editing)
  editingRef.current = editing
  const jumpedRef = useRef(false)
  const compactRef = useRef(compact)
  compactRef.current = compact
  const applyCamera = (map: MLMap, animate: boolean) => {
    const cam = takeMapCamera()
    if (!cam) return
    jumpedRef.current = true
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    // phone: no flight, the map grows out of the small one instead (App.openMap)
    const right = !compactRef.current && editingRef.current ? 26 * rem + 12 : 0
    map.stop()
    map.easeTo({ center: cam.center, zoom: cam.zoom, bearing: 0, offset: [-right / 2, 0], duration: animate && !compactRef.current ? 900 : 0 })
  }

  // ---------------------------------------------------------------- the map
  useEffect(() => {
    // opened from a small place map: start right there, not at the last camera (fine-tuned once ready)
    const intro = peekMapCamera()
    const cam: Camera | null = intro ? { ...intro, bearing: 0 } : loadCamera()
    const map = new maplibregl.Map({
      container: containerRef.current!,
      style: mapStyle({ globe: true }),
      center: cam?.center ?? [10, 40],
      zoom: cam?.zoom ?? 1.6,
      bearing: cam?.bearing ?? 0,
      attributionControl: false,
      renderWorldCopies: false,
      maxZoom: 18.5,
      minZoom: 0.6,
      pitchWithRotate: false,
      fadeDuration: 150,
    })
    map.touchZoomRotate.disableRotation()
    mapRef.current = map
    const markers = new Map<string, { m: maplibregl.Marker; sig: string }>()

    const save = () => {
      const c = map.getCenter()
      localStorage.setItem('mapCamera', JSON.stringify({ center: [c.lng, c.lat], zoom: map.getZoom(), bearing: map.getBearing() }))
    }

    const syncMarkers = () => {
      if (!map.getSource('people')) return
      const seen = new Set<string>()
      const zoom = map.getZoom()
      for (const f of map.querySourceFeatures('people')) {
        const p = f.properties as Record<string, unknown>
        const cluster = !!p.cluster
        const id = cluster ? `c${p.cluster_id}` : `p${p.key}`
        if (seen.has(id)) continue
        seen.add(id)
        const people = unique(p.ids as string)
        const place = cluster ? undefined : placesRef.current.find((x) => x.key === p.key)
        const sel = selRef.current
        const selected = (!!place && place.key === sel.key) || people.some((x) => sel.ids.includes(x))
        const label = zoom >= 9 ? (people.length === 1 ? displayName(getThing(doc, people[0])) : (place?.entry.name ?? '')) : ''
        const sig = `${people.join(',')}|${label}|${selected}`
        const known = markers.get(id)
        if (known?.sig === sig) continue
        known?.m.remove()
        const title = people.map((x) => displayName(getThing(doc, x))).join(', ') + (place ? ` – ${place.entry.name}` : '')
        const el = markerEl(doc, people, title, label, selected)
        // for the context menu (right click / long press): who is on this pin
        el.dataset.people = people.join(',')
        el.addEventListener('click', (e) => {
          e.stopPropagation()
          if (cluster) {
            const src = map.getSource('people') as GeoJSONSource
            void src.getClusterExpansionZoom(p.cluster_id as number).then((z) => map.easeTo({ center: (f.geometry as Point).coordinates as [number, number], zoom: Math.min(z + 0.5, 18) }))
          } else if (place) select({ kind: 'adr', facet: place.target.facet, parts: place.target.parts })
        })
        const coords = (f.geometry as Point).coordinates as [number, number]
        const m = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(coords).addTo(map)
        markers.set(id, { m, sig })
      }
      for (const [id, { m }] of markers)
        if (!seen.has(id)) {
          m.remove()
          markers.delete(id)
        }
    }
    let raf = 0
    const scheduleSync = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(syncMarkers)
    }

    map.on('load', () => {
      map.addSource('people', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
        cluster: true,
        clusterRadius: 44,
        clusterMaxZoom: 17,
        clusterProperties: { ids: [['concat', ['accumulated'], ',', ['get', 'ids']], ['get', 'ids']] },
      })
      // invisible: only there so the grouped points can be read for the HTML markers
      map.addLayer({ id: 'people', type: 'circle', source: 'people', paint: { 'circle-radius': 1, 'circle-opacity': 0 } })
      setReady(true)
      map.once('idle', () => setMapShown(true))
    })
    map.on('moveend', () => {
      save()
      scheduleSync()
    })
    map.on('zoomend', scheduleSync)
    map.on('sourcedata', (e: maplibregl.MapSourceDataEvent) => e.sourceId === 'people' && e.isSourceLoaded && scheduleSync())
    map.on('click', () => select({ kind: 'none' }))
    ;(map as unknown as { __sync: () => void }).__sync = scheduleSync

    const ro = new ResizeObserver(() => map.resize())
    ro.observe(containerRef.current!)
    // dev only: lets screenshots/tests reach the map
    if (import.meta.env.DEV) (window as unknown as { __map: MLMap }).__map = map
    const offDark = followDark(map, {})
    const offLight = globeLight(map)
    locRef.current = myLocation(map, setLocState)
    return () => {
      locRef.current?.stop()
      locRef.current = null
      offDark()
      offLight()
      ro.disconnect()
      cancelAnimationFrame(raf)
      setMapShown(false)
      map.remove()
      mapRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // desktop: the map reaches under the list; its middle (and the globe) is in the free part
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    const left = !compact && listOpen ? 24.5 * rem : 0
    if (map.getPadding().left !== left) map.easeTo({ padding: { left, top: 0, right: 0, bottom: 0 }, duration: map.loaded() ? 250 : 0 })
  }, [compact, listOpen])

  // map data that arrived (from others or just loaded)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const update = () => {
      const { shapes, labels } = placeData()
      ;(map.getSource('places') as GeoJSONSource | undefined)?.setData(shapes)
      ;(map.getSource('labels') as GeoJSONSource | undefined)?.setData(labels)
    }
    update()
    return onGeoChanged(update)
  }, [ready])

  // the people
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const features = places.map((p) => ({ type: 'Feature' as const, properties: { key: p.key, ids: p.ids.join(',') }, geometry: { type: 'Point' as const, coordinates: p.entry.center } }))
    ;(map.getSource('people') as GeoJSONSource).setData({ type: 'FeatureCollection', features })
    ;(map as unknown as { __sync: () => void }).__sync()
  }, [places, ready, selectedKey, markedIds.join(',')])

  // a small place map was tapped: look where it looked
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    applyCamera(map, false)
    return onMapCamera(() => applyCamera(map, true))
  }, [ready])

  // follow the selection: a place, or the places of one person
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    // just opened at a small map's spot: stay there
    if (jumpedRef.current) {
      jumpedRef.current = false
      return
    }
    const pad = compact ? 40 : { top: 80, bottom: 80, left: 60, right: 460 }
    let bounds: maplibregl.LngLatBounds | null = null
    const extend = (b: [number, number, number, number], c: [number, number]) => {
      const box = b[0] === b[2] ? [c[0] - 0.002, c[1] - 0.0015, c[0] + 0.002, c[1] + 0.0015] : b
      bounds = (bounds ?? new maplibregl.LngLatBounds([box[0], box[1]], [box[2], box[3]])).extend([box[0], box[1], box[2], box[3]])
    }
    if (selectedKey) {
      const e = geoEntry(selectedKey)
      if (e && !e.missing) extend(focusBox(e), e.center)
    } else if (selectedIds.length === 1) {
      for (const [, prop] of propsOf(getThing(doc, selectedIds[0]), 'adr')) {
        const parts = partsOf(prop)
        const at = hasParts(parts) ? placeOf(parts) : null
        if (at && (at.entry.kind === 'house' || at.entry.kind === 'street')) extend(at.entry.bbox, at.entry.center)
        else if (at) extend([at.entry.center[0], at.entry.center[1], at.entry.center[0], at.entry.center[1]], at.entry.center)
      }
    }
    if (bounds) map.fitBounds(bounds, { padding: pad, maxZoom: 17, duration: 1200 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, selectedKey, selectedIds.join(',')])

  const zoomBy = (d: number) => mapRef.current?.easeTo({ zoom: (mapRef.current?.getZoom() ?? 2) + d, duration: 250 })
  const showAll = () => {
    const map = mapRef.current
    if (!map || !places.length) return map?.easeTo({ zoom: 1.6, bearing: 0 })
    const b = new maplibregl.LngLatBounds(places[0].entry.center, places[0].entry.center)
    for (const p of places) b.extend(p.entry.center)
    map.fitBounds(b, { padding: 80, maxZoom: 12, duration: 1000 })
  }

  return (
    // right click or long press on a pin: the context menu for its people
    <PersonContextMenu resolve={(e) => (pointOf(e)?.target?.closest<HTMLElement>('.map-pin')?.dataset.people?.split(',').filter(Boolean) ?? null)}>
    <div className="world-map relative h-full w-full overflow-hidden" style={{ background: `radial-gradient(ellipse at 50% 40%, #0a1024 0%, ${COLORS.space} 70%)` }}>
      <div className="map-stars pointer-events-none absolute inset-0" />
      {/* MapLibre makes its container position: relative, so it gets a wrapper */}
      <div className="absolute inset-0">
        <div ref={containerRef} className="h-full w-full" />
      </div>
      <div className="pointer-events-none absolute top-3 right-(--edge-r) left-[calc(var(--pane-l,0px)+var(--edge-l))] flex flex-wrap gap-2 [&>*]:pointer-events-auto" style={{ top: 'var(--toolbar-top)' }}>
        <MainViewNav />
        {progress.total > 0 ? (
          <span className={cn('flex items-center gap-2', floatPill)}>
            <Loader2 className="size-4 animate-spin" /> Karte wird geladen … {progress.done}/{progress.total}
          </span>
        ) : (
          unplaced > 0 && (
            <Button variant="secondary" className={floatPill} onClick={() => setLoadAll(true)} title="Kartendaten für alle Adressen laden">
              <Download /> {unplaced} {unplaced === 1 ? 'Adresse' : 'Adressen'} noch ohne Karte
            </Button>
          )
        )}
      </div>
      <div className={cn('absolute bottom-(--edge-b) left-[calc(var(--pane-l,0px)+var(--edge-l))] flex w-12 flex-col overflow-hidden rounded-full py-1 [&>button]:size-12 [&>button]:rounded-full [&>button]:hover:bg-sidebar-accent [&_svg]:size-5!', floatSurface)}>
        <Button variant="ghost" size="icon" className="rounded-none" title="Vergrößern" onClick={() => zoomBy(1)}>
          <Plus />
        </Button>
        <Button variant="ghost" size="icon" className="rounded-none" title="Verkleinern" onClick={() => zoomBy(-1)}>
          <Minus />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className={cn('rounded-none', locState === 'on' && 'text-[#0a84ff]!', locState === 'denied' && 'opacity-50')}
          title={locState === 'denied' ? 'Standort nicht erlaubt (in den Browser-Einstellungen freigeben)' : 'Mein Standort'}
          onClick={() => locRef.current?.locate()}
        >
          {locState === 'asking' ? <Loader2 className="animate-spin" /> : <LocateFixed />}
        </Button>
        <Button variant="ghost" size="icon" className="rounded-none" title="Alle Personen zeigen" onClick={showAll}>
          <Users />
        </Button>
      </div>
      <span className="pointer-events-none absolute bottom-1 left-[calc(var(--pane-l,0px)+var(--edge-l)+3.75rem)] text-[10px] text-white/50 [text-shadow:0_1px_1px_rgba(0,0,0,.4)]" style={{ bottom: 'max(0.25rem, var(--safe-b))' }}>
        © OpenStreetMap · Natural Earth · NASA
      </span>
      <LoadAllDialog open={loadAll} onOpenChange={setLoadAll} />
    </div>
    </PersonContextMenu>
  )
}
