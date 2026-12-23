import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl'
import type { Point } from 'geojson'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { Download, Loader2, LocateFixed, Minus, Plus, Users, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp, type Selection } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { filteredIds } from '@/model/filter'
import { onGeoChanged, useGeoVersion } from '@/model/geoCache'
import { onGeoProgress, type GeoProgress } from '@/model/geoFetch'
import { stopPlaceQueue, usePlaceQueue } from '@/model/placeQueue'
import { peoplePlaces, placeOf, placeSpot, type MapPlace } from '@/model/geoPeople'
import { categoriesOf, createPlace, orgEmoji, placeInfo, placesAt, placeTitle, whereIs } from '@/model/places'
import { currentPhoto, displayName, getThing, initials, kindOf, propsOf } from '@/model/ops'
import { cachedPhotoSrc, photoSrc } from '@/model/photos'
import { targetOf, type LngLat } from '@/model/geoData'
import { LoadAllDialog } from './GeoDialogs'
import { onMapCamera, onPlacing, takeMapCamera } from './mapCamera'
import { useUi } from '@/state/ui'
import { controlColumn, floatPill, MainViewNav, toolbarRight } from './MainViewSwitch'
import { cn } from '@/lib/utils'
import { PersonContextMenu, pointOf } from './PersonActions'
import { MapLayersMenu } from './MapLayersMenu'
import { globeLight } from './globeLight'
import { myLocation, type LocationState } from './myLocation'
import { COLORS, followDark, mapStyle, placeData } from './mapStyle'
import { placesLayer, type PlaceSpotFeature } from './placesLayer'

maplibregl.setWorkerUrl(workerUrl)


// ---------------------------------------------------------------- people markers (HTML, Apple style)

function avatar(doc: ReturnType<typeof useApp>['doc'], id: string, size: number) {
  const t = getThing(doc, id)
  const el = document.createElement('span')
  const org = kindOf(t) === 'org'
  const emoji = org ? orgEmoji(t) : ''
  el.className = 'map-avatar'
  el.style.cssText = `width:${size}px;height:${size}px;font-size:${Math.round(size * (emoji ? 0.55 : 0.38))}px;border-radius:${org ? '24%' : '50%'}`
  // the same slate as in the list (ThingAvatar)
  if (org) el.style.background = emoji ? '#fff' : 'linear-gradient(#94a3b8, #475569)'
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
  el.textContent = emoji || initials(t)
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

/** The page of the place where an organisation has its address. */
function spotPlace(doc: ReturnType<typeof useApp>['doc'], org: string, key: string): Selection | undefined {
  const [lng, lat] = key.split(',').map(Number)
  const near = ([x, y]: LngLat) => Math.abs(x - lng) < 2e-5 && Math.abs(y - lat) < 2e-5
  for (const [, prop] of propsOf(getThing(doc, org), 'adr')) {
    const { parts, place, geo } = whereIs(doc, prop), at = geo ? null : placeOf(parts)
    if (geo ? near(geo) : at && near(at.entry.center)) return place ? { kind: 'place', id: place.id } : { kind: 'adr', facet: at!.target.facet, parts: at!.target.parts }
  }
}

const unique = (s: string) => [...new Set(String(s ?? '').split(',').filter(Boolean))]

// ---------------------------------------------------------------- component

/**
 * The people and organisations on a globe (MapLibre). Only data on this device is drawn: the continents and the
 * places that were loaded (see geoData.ts). Each is shown at every address they have, at
 * the most exact place known (house, street, area, town or country). Nearby places are grouped;
 * clicking a group zooms in, clicking a place opens who is there.
 */
export default function WorldMap() {
  const { doc, user, filter, select, selection, compact, picked, listOpen } = useApp()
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

  const mapShow = useUi((x) => x.mapShow)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ids = useMemo(() => [...filteredIds(doc, filter, { map: true })].filter((id) => {
    const t = getThing(doc, id)
    if (kindOf(t) !== 'org') return mapShow.people
    return mapShow.orgs && (!mapShow.categories.length || categoriesOf(doc, t).some((c) => mapShow.categories.includes(c.id)))
  }), [doc, version, filter, mapShow])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { places, spots: orgSpots, unplaced } = useMemo(() => peoplePlaces(doc, ids), [doc, ids, version, geoVersion])
  const placesRef = useRef<MapPlace[]>(places)
  placesRef.current = places

  // organisations by their icon, those at the same spot together; and the place that is open, when nobody is there
  const openPlace = selection.kind === 'place' ? selection.id : selection.kind === 'adr' && selection.facet === 'streetAddress' ? (placesAt(doc, selection.parts)[0]?.id ?? '') : ''
  const openThings = selection.kind === 'things' ? selection.ids.join(',') : ''
  const { spots, idsAt } = useMemo(() => {
    // the same spot: about 2 m; near enough to people to cover them: about 20 m
    const cell = ([x, y]: LngLat, digits: number) => `${x.toFixed(digits)},${y.toFixed(digits)}`
    const people = new Set(places.map((p) => cell(p.at, 4)))
    const groups = new Map<string, typeof orgSpots>()
    for (const o of orgSpots) groups.set(cell(o.at, 5), [...(groups.get(cell(o.at, 5)) ?? []), o])
    const open = openPlace ? placeInfo(doc, openPlace) : undefined, openAt = open && placeSpot(open)
    const at = openAt?.kind === 'house' ? openAt.center : undefined
    const chosen = openThings.split(',')
    const spots = [...groups].map(([key, list]): PlaceSpotFeature => {
      const sorted = [...list].sort((a, b) => Number(a.past) - Number(b.past)), now = sorted.filter((o) => !o.past)
      const shown = [...new Map((now.length ? now : sorted).map((o) => [o.id, o])).values()]
      return {
        key,
        at: list[0].at,
        emojis: shown.slice(0, 3).map((o) => o.emoji),
        name: shown.length > 2 ? `${shown[0].name} +${shown.length - 1}` : shown.map((o) => o.name).join(', '),
        selected: list.some((o) => chosen.includes(o.id)) || (!!at && cell(at, 5) === key),
        past: !now.length,
        rough: list.every((o) => o.rough),
        beside: people.has(cell(list[0].at, 4)),
      }
    })
    if (open && at && !groups.has(cell(at, 5)) && !people.has(cell(at, 4))) spots.push({ key: '', at, emojis: [], name: placeTitle(open), selected: true, past: false, rough: !!open.rough, beside: false })
    return { spots, idsAt: new Map([...groups].map(([key, list]) => [key, [...new Set(list.map((o) => o.id))]])) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, version, geoVersion, openPlace, openThings, places, orgSpots])
  // one organisation opens itself, several the place they share
  const openSpot = (key: string) => {
    const ids = idsAt.get(key) ?? []
    if (ids.length === 1) return select({ kind: 'things', ids })
    const adr = ids.length ? spotPlace(doc, ids[0], key) : undefined
    if (adr) select(adr)
  }
  const openSpotRef = useRef(openSpot)
  openSpotRef.current = openSpot
  const layerRef = useRef<ReturnType<typeof placesLayer> | null>(null)
  // adding one: the next tap on the map says where
  const [placing, setPlacing] = useState(false)
  const search = usePlaceQueue()
  useEffect(() => onPlacing(() => setPlacing(true)), [])
  const placingRef = useRef(false)
  placingRef.current = placing
  const selectRef = useRef(select)
  selectRef.current = select

  const openSet = openPlace && placeInfo(doc, openPlace)
  const selectedKey = openSet && openSet.geo ? `place:${openSet.id}` : openSet ? (targetOf('streetAddress', openSet.parts)?.key ?? null) : selection.kind === 'adr' ? (targetOf(selection.facet, selection.parts)?.key ?? null) : null
  const selectedIds = selection.kind === 'things' ? selection.ids : []
  // pins of the open and of the chosen people are marked
  const markedIds = [...selectedIds, ...picked]
  const selRef = useRef({ key: selectedKey, ids: markedIds })
  selRef.current = { key: selectedKey, ids: markedIds }

  // a small place map was tapped: turn to exactly where it looked, in the part of the map that
  // is not covered (desktop: between list and editor card; phone: above the pulled-down sheet)
  const editingRef = useRef(selection.kind !== 'none')
  editingRef.current = selection.kind !== 'none'
  const compactRef = useRef(compact)
  compactRef.current = compact
  const applyCamera = (map: MLMap) => {
    const cam = takeMapCamera()
    if (!cam) return
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    const right = !compactRef.current && editingRef.current ? 26 * rem + 12 : 0
    const bottom = compactRef.current && editingRef.current ? 7 * rem : 0
    map.stop()
    map.flyTo({ center: cam.center, zoom: cam.zoom, bearing: 0, offset: [-right / 2, -bottom / 2], duration: 1400, essential: true })
  }

  // ---------------------------------------------------------------- the map
  useEffect(() => {
    // where it was left (also after a reload)
    const cam = useUi.getState().mapCamera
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
      useUi.getState().set({ mapCamera: { center: [c.lng, c.lat], zoom: map.getZoom(), bearing: map.getBearing() } })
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
        const label = zoom >= 9 ? (people.length === 1 ? displayName(getThing(doc, people[0])) : (place?.name ?? '')) : ''
        const sig = `${people.join(',')}|${label}|${selected}`
        const known = markers.get(id)
        if (known?.sig === sig) continue
        known?.m.remove()
        const title = people.map((x) => displayName(getThing(doc, x))).join(', ') + (place ? ` – ${place.name}` : '')
        const el = markerEl(doc, people, title, label, selected)
        // for the context menu (right click / long press): who is on this pin
        el.dataset.people = people.join(',')
        el.addEventListener('click', (e) => {
          e.stopPropagation()
          if (cluster) {
            const src = map.getSource('people') as GeoJSONSource
            void src.getClusterExpansionZoom(p.cluster_id as number).then((z) => map.easeTo({ center: (f.geometry as Point).coordinates as [number, number], zoom: Math.min(z + 0.5, 18) }))
          } else if (place?.place) selectRef.current({ kind: 'place', id: place.place })
          else if (place?.target) selectRef.current({ kind: 'adr', facet: place.target.facet, parts: place.target.parts })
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
      layerRef.current = placesLayer(map, (key) => !placingRef.current && openSpotRef.current(key))
      setReady(true)
    })
    map.on('click', (e) => {
      if (!placingRef.current) return
      setPlacing(false)
      selectRef.current({ kind: 'place', id: createPlace(doc, user, { geo: [e.lngLat.lng, e.lngLat.lat] }) })
    })
    map.on('moveend', () => {
      save()
      scheduleSync()
    })
    map.on('zoomend', scheduleSync)
    map.on('sourcedata', (e: maplibregl.MapSourceDataEvent) => e.sourceId === 'people' && e.isSourceLoaded && scheduleSync())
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
      layerRef.current?.stop()
      layerRef.current = null
      offDark()
      offLight()
      ro.disconnect()
      cancelAnimationFrame(raf)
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
    const features = places.map((p) => ({ type: 'Feature' as const, properties: { key: p.key, ids: p.ids.join(',') }, geometry: { type: 'Point' as const, coordinates: p.at } }))
    ;(map.getSource('people') as GeoJSONSource).setData({ type: 'FeatureCollection', features })
    ;(map as unknown as { __sync: () => void }).__sync()
  }, [places, ready, selectedKey, markedIds.join(',')])

  useEffect(() => {
    if (ready) layerRef.current?.set(spots)
  }, [spots, ready])

  useEffect(() => {
    if (!placing) return
    const el = mapRef.current?.getCanvasContainer()
    el?.classList.add('is-placing')
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPlacing(false)
    window.addEventListener('keydown', onKey)
    return () => {
      el?.classList.remove('is-placing')
      window.removeEventListener('keydown', onKey)
    }
  }, [placing])

  // a small place map was tapped: look where it looked
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    applyCamera(map)
    return onMapCamera(() => applyCamera(map))
  }, [ready])

  const zoomBy = (d: number) => mapRef.current?.easeTo({ zoom: (mapRef.current?.getZoom() ?? 2) + d, duration: 250 })
  const showAll = () => {
    const map = mapRef.current
    const all = [...places.map((p) => p.at), ...spots.map((s) => s.at)]
    if (!map || !all.length) return map?.easeTo({ zoom: 1.6, bearing: 0 })
    const b = new maplibregl.LngLatBounds(all[0], all[0])
    for (const at of all) b.extend(at)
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
      <div className={cn('pointer-events-none absolute top-3 left-[calc(var(--pane-l,0px)+var(--edge-l))] flex flex-wrap gap-2 [&>*]:pointer-events-auto', toolbarRight)} style={{ top: 'var(--toolbar-top)' }}>
        <MainViewNav />
        {placing ? (
          <button className={cn('flex items-center gap-2', floatPill)} onClick={() => setPlacing(false)} title="Abbrechen">
            Auf die Stelle tippen <X />
          </button>
        ) : progress.total > 0 ? (
          <span className={cn('flex items-center gap-2', floatPill)}>
            <Loader2 className="size-4 animate-spin" /> Karte wird geladen … {progress.done}/{progress.total}
          </span>
        ) : search.total > 0 ? (
          <span className={cn('flex items-center gap-2 tabular-nums', floatPill)} title="Sucht die genauen Standorte der importierten Orte, solange die App offen ist">
            <Loader2 className="size-4 animate-spin" /> Orte werden gesucht … {search.done}/{search.total}
            <button title="Suche beenden" aria-label="Suche beenden" onClick={stopPlaceQueue}>
              <X className="size-4" />
            </button>
          </span>
        ) : (
          unplaced > 0 && (
            <Button variant="secondary" className={floatPill} onClick={() => setLoadAll(true)} title="Kartendaten für alle Adressen laden">
              <Download /> {unplaced} {unplaced === 1 ? 'Adresse' : 'Adressen'} noch ohne Karte
            </Button>
          )
        )}
      </div>
      <div className={controlColumn}>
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
        <MapLayersMenu className="size-(--ctl) rounded-full hover:bg-sidebar-accent" />
        <Button variant="ghost" size="icon" className="rounded-none" title="Alle zeigen" onClick={showAll}>
          <Users />
        </Button>
      </div>
      <span className="pointer-events-none absolute bottom-1 left-[calc(var(--pane-l,0px)+var(--edge-l))] text-[10px] text-white/50 [text-shadow:0_1px_1px_rgba(0,0,0,.4)]" style={{ bottom: 'max(0.25rem, var(--safe-b))' }}>
        © OpenStreetMap · Natural Earth · NASA
      </span>
      <LoadAllDialog open={loadAll} onOpenChange={setLoadAll} />
    </div>
    </PersonContextMenu>
  )
}
