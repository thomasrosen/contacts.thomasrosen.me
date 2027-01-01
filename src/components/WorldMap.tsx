import { areasAsked } from '@/model/filter'
import { AddItems } from '@/components/AddItems'
import { GlassButton, GlassGroup } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl'
import { Download, Images, List, Loader, LocateFixed, North, Users, X, ZoomIn, ZoomOut } from '@/components/icons'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { MenuGroup, MenuItem } from '@/components/ui/menu'
import { useApp, type Selection } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { desktop } from '@/model/desktop'
import { areaAround, areaId, parseArea } from '@/model/area'
import { eventSpots, placesAsked } from '@/model/eventSpots'
import { lifeSpots, mapPeople, mapSheets, mapSpots, showFor } from '@/model/onMap'
import { isPdf } from '@/model/media'
import { useManyPhotos } from '@/model/mediaMany'
import { useMediaVersion } from '@/model/mediaStore'
import { straight } from '@/model/sheetDraw'
import { fromWorld } from '@/model/sheetFit'
import { sheetsAt, type Laid } from '@/model/sheetLaid'
import { onGeoChanged, useGeoVersion } from '@/model/geoCache'
import { onGeoProgress, type GeoProgress } from '@/model/geoFetch'
import { stopPlaceQueue, usePlaceQueue } from '@/model/placeQueue'
import { placeOf, placeSpot, type MapPlace } from '@/model/geoPeople'
import { createPlace, placeInfo, placesAt, placeTitle, whereIs, type PlaceInfo } from '@/model/places'
import { dotsOf, facesAt, isBare, type Taken } from '@/model/mapDots'
import { displayName, getThing, kindOf, propsOf } from '@/model/ops'
import { KIND } from '@/model/schema'
import { PIN } from '@/model/mark'
import { signOf } from '@/model/sign'
import { targetOf, type LngLat } from '@/model/geoData'
import { useAreaPhotos } from './AreaPage'
import { LoadAllDialog } from './GeoDialogs'
import { onMapCamera, onMapFit, onPlacing, takeMapCamera } from './mapCamera'
import { openLife, selectionKey, SHEET_HALF, useUi, type SheetLies } from '@/state/ui'
import { addressTarget, lifeTarget } from './lifeTarget'
import { Controls, floatPill, toolbarRight } from './MainViewSwitch'
import { paneRoom } from '@/lib/paneRoom'
import { cn } from '@/lib/utils'
import { Choosing } from './Choosing'
import { PersonContextMenu, pointOf } from './PersonActions'
import { followTiles, maplibregl } from './mapEngine'
import { MapFilter, MapOptions } from './MapOptions'
import { globeLight } from './globeLight'
import { myLocation, type LocationState } from './myLocation'
import { COLORS, followDark, mapStyle, placeData, setLook } from './mapStyle'
import { unfold, wellSeen } from './mapSheets'
import { mapCircle } from './mapCircle'
import { goesOn, mapGestures } from './mapGestures'
import { NEEDLE_HEIGHT } from './signDraw'
import { mapThings, picksOfItem, picksOfSpot, type MapItem, type Spot } from './mapThings'
import { standIns } from './lift'
import { heldBy, useAllPicks } from './picks'
import { showPhoto } from './photo/open'
import { SheetActions, SheetPopup } from './SheetPopup'
import { showSheets } from './sheetTiles'

/** What stands on the map as an element of its own. */
const PINS = '.map-pin, .map-needle, .map-photo, .map-sheet'
/** The page of the place where an organisation has its address. */
function spotPlace(doc: ReturnType<typeof useApp>['doc'], org: string, key: string): Selection | undefined {
  const [lng, lat] = key.split(',').map(Number)
  const near = ([x, y]: LngLat) => Math.abs(x - lng) < 2e-5 && Math.abs(y - lat) < 2e-5
  for (const [, prop] of propsOf(getThing(doc, org), 'adr')) {
    const { parts, place, geo, own } = whereIs(doc, prop), at = geo && !own ? null : placeOf(parts)
    if (geo ? near(geo) : at && near(at.entry.center)) return place && !own ? { kind: 'place', id: place.id } : at ? { kind: 'adr', facet: at.target.facet, parts: at.target.parts } : undefined
  }
}

/** Phone: how much of the map the sheet covers, in px. A whole one is on its way down. */
const sheetHeight = () => (useUi.getState().sheetSnap === 'half' ? innerHeight * SHEET_HALF : parseFloat(document.documentElement.style.getPropertyValue('--sheet-peek')) || 68)

/** Unfolded maps lie under the ways, houses and names (a satellite picture lies over the ways). */
const underLayer = (satellite: boolean) => (satellite ? 'region-border' : 'tunnel')

// ---------------------------------------------------------------- component

/**
 * The people and organisations on a globe (MapLibre), with the places and photos that have
 * a spot. The map itself comes from the tiles (tiles.ts) and works offline as far as they are here. Each is shown at every address they have, at
 * the most exact place known (house, street, area, town or country). What overlaps is grouped
 * (mapThings.ts); clicking a group zooms in or lists it, clicking a place opens who is there.
 *
 * While somebody's CV or a list of their places is open (LifePage), only that stands on it.
 */
export default function WorldMap() {
  const { doc, user, filter, select, selection, history, compact, picked, setPicked, togglePick } = useApp()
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

  const shown = useUi((x) => x.mapShow), mapShow = useMemo(() => showFor(filter, shown), [filter, shown])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const everybody = useMemo(() => mapPeople(doc, filter, mapShow), [doc, version, geoVersion, filter, mapShow])
  // somebody's CV or places are open: nothing else is on the map
  const life = openLife(history), lifeId = life?.id, lifeOf = life?.of ?? ''
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lived = useMemo(() => (lifeId ? lifeSpots(doc, lifeId, lifeOf) : null), [doc, version, geoVersion, lifeId, lifeOf])
  // only where one event took place was asked for (showPlaces)
  const eventId = lifeId ? undefined : placesAsked(filter)
  const { places, spots: orgSpots } = everybody, unplaced = lived ? lived.unplaced : everybody.unplaced
  const mediaVersion = useMediaVersion()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const event = useMemo(() => (eventId ? eventSpots(doc, eventId) : null), [doc, version, geoVersion, mediaVersion, eventId])
  // where all of them were taken; only those that are drawn get their entry
  const { list: photos } = useManyPhotos(doc, mapShow.photos && !lifeId ? filter : null, false, version, true)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sheets = useMemo(() => (lifeId ? [] : mapSheets(doc, filter, mapShow)), [doc, version, mediaVersion, filter, mapShow, lifeId])
  const openSheets = useUi((x) => x.openSheets)
  // folded they are icons like all the others
  const [folded, unfolded] = useMemo(() => [sheets.filter(({ l }) => !openSheets[l.m.id]), sheets.flatMap(({ l }) => (openSheets[l.m.id] ? [l] : []))], [sheets, openSheets])
  const unfoldedRef = useRef(unfolded)
  unfoldedRef.current = unfolded
  /** the one that was tapped, and where */
  const [asked, setAsked] = useState<{ l: Laid; at: LngLat; el?: HTMLElement } | null>(null)
  const askedRef = useRef(asked)
  askedRef.current = asked
  /** on their way to their place: not to be seen there yet */
  const [coming, setComing] = useState<string[]>([])

  // people where they live and work now; else the signs of the organisations there; all other addresses are dots
  const { persons, towns, rest } = useMemo(() => {
    const persons: MapPlace[] = [], towns: MapPlace[] = [], rest: MapPlace[] = []
    for (const p of places) {
      const faces = facesAt(doc, p), orgs = p.ids.filter((id) => kindOf(getThing(doc, id)) === KIND.org)
      if (faces.length) persons.push({ ...p, ids: faces })
      else if (orgs.length) towns.push({ ...p, ids: orgs })
      else rest.push(p)
    }
    return { persons, towns, rest }
  }, [doc, places])
  // organisations by their sign, those at the same spot together; and the place that is open, when nobody is there
  const openPlace = selection.kind === 'place' ? selection.id : selection.kind === 'adr' && selection.facet === 'streetAddress' ? (placesAt(doc, selection.parts)[0]?.id ?? '') : ''
  const openThings = selection.kind === 'things' ? selection.ids.join(',') : ''
  const openSet = openPlace && placeInfo(doc, openPlace)
  const selectedKey = openSet && openSet.geo ? `place:${openSet.id}` : openSet ? (targetOf('streetAddress', openSet.parts)?.key ?? null) : selection.kind === 'adr' ? (targetOf(selection.facet, selection.parts)?.key ?? null) : null
  const spots = useMemo(() => {
    // the same spot: about 2 m; where people are already: about 20 m
    const cell = ([x, y]: LngLat, digits: number) => `${x.toFixed(digits)},${y.toFixed(digits)}`
    const people = new Set(persons.map((p) => cell(p.at, 4)))
    const groups = new Map<string, typeof orgSpots>()
    for (const o of orgSpots) groups.set(cell(o.at, 5), [...(groups.get(cell(o.at, 5)) ?? []), o])
    const open = openPlace ? placeInfo(doc, openPlace) : undefined, openAt = open && placeSpot(open)
    const at = openAt?.kind === 'house' ? openAt.center : undefined
    const chosen = openThings.split(',')
    const nameOf = (names: string[]) => (names.length > 2 ? `${names[0]} +${names.length - 1}` : names.join(', '))
    const spots = [...groups].map(([key, list]): Spot => {
      const sorted = [...list].sort((a, b) => Number(a.past) - Number(b.past)), now = sorted.filter((o) => !o.past)
      const shown = [...new Map((now.length ? now : sorted).map((o) => [o.id, o])).values()]
      return {
        key,
        at: list[0].at,
        ids: [...new Set(list.map((o) => o.id))],
        signs: shown.slice(0, 3).map((o) => signOf(doc, o.id)),
        name: nameOf(shown.map((o) => o.name)),
        selected: list.some((o) => chosen.includes(o.id)) || (!!at && cell(at, 5) === key),
        past: !now.length,
        rough: list.every((o) => o.rough),
      }
    })
    // only known by their street or town
    for (const p of towns) spots.push({ key: p.key, at: p.at, ids: p.ids, town: p, signs: p.ids.slice(0, 3).map((id) => signOf(doc, id)), name: nameOf(p.ids.map((id) => displayName(getThing(doc, id)))), selected: p.key === selectedKey || p.ids.some((id) => chosen.includes(id)), past: false, rough: false })
    if (open && at && !event?.spots.some((s) => cell(s.at, 5) === cell(at, 5)) && !groups.has(cell(at, 5)) && !people.has(cell(at, 4))) spots.push({ key: `place:${open.id}`, at, ids: [], place: open.id, signs: [signOf(doc, open.id, open.t)], name: placeTitle(open), selected: true, past: false, rough: !!open.rough })
    // places stand for themselves, those that are only an address as a dot
    const bare: { p: PlaceInfo; at: LngLat }[] = []
    for (const { p, at, title } of mapSpots(doc, filter, mapShow)) {
      if (p.id === openPlace || groups.has(cell(at, 5)) || people.has(cell(at, 4))) continue
      if (isBare(doc, p)) {
        bare.push({ p, at })
        continue
      }
      spots.push({ key: `place:${p.id}`, at, ids: [], place: p.id, signs: [signOf(doc, p.id, p.t)], name: title, selected: false, past: false, rough: !!p.rough })
    }
    const taken = [...spots.map((s): Taken => ({ key: s.key, at: s.at, orgs: s.ids, keys: (groups.get(s.key) ?? []).map((o) => o.key) })), ...persons.map((p): Taken => ({ key: p.key, at: p.at, orgs: [], keys: [] }))]
    const { dots, hidden } = dotsOf(doc, rest, bare, taken)
    // the address that is open is the one of a sign
    const stands = selectedKey ? hidden.get(selectedKey) : undefined
    return [
      ...spots.map((s) => (s.key === stands ? { ...s, selected: true } : s)),
      ...dots.map(({ key, at, mark, name, ids, p, place }): Spot => ({ key, at, ids, place, town: p, dot: true, signs: [{ org: false, mark }], name, selected: key === selectedKey, ringed: ids.some((id) => chosen.includes(id)), past: false, rough: false })),
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, version, geoVersion, openPlace, openThings, persons, towns, rest, orgSpots, selectedKey, filter, mapShow, event])
  const openKey = selectionKey(selection)
  const livedItems = useMemo(() => {
    const seen = new Set<string>()
    return (lived?.spots ?? []).flatMap(({ e, at, place, mark, name, rough }): MapItem[] => {
      // several roles in one organisation are one sign
      const twice = `${e.org}|${at}`
      if (e.org && seen.has(twice)) return []
      seen.add(twice)
      const ids = e.org ? [e.org] : []
      const to = lifeTarget(doc, e, lifeId!)
      return [{ k: 'spot', at, s: { key: e.id, at, ids, place, signs: [e.org ? signOf(doc, e.org) : { org: false, mark: mark === PIN ? '' : mark }], name, selected: !!to && selectionKey(to) === openKey, past: false, rough } }]
    })
  }, [doc, lived, lifeId, openKey])
  const eventItems = useMemo(
    () =>
      (event?.spots ?? []).map(({ key, at, mark, name, rough, e, prop, of }): MapItem => {
        const to: Selection | null = e ? { kind: 'event', id: e.id } : addressTarget(doc, prop, of)
        return { k: 'spot', at, s: { key, at, ids: [], place: e?.id ?? (to?.kind === 'place' ? to.id : undefined), signs: [{ org: false, mark }], name, selected: !!to && selectionKey(to) === openKey, past: false, rough } }
      }),
    [doc, event, openKey],
  )
  // one organisation opens itself, several the place they share
  const open = (it: Exclude<MapItem, { k: 'photo' | 'sheet' }>) => {
    if (lived) {
      const s = lived.spots.find(({ e }) => e.id === (it.k === 'people' ? it.p.key : it.s.key)), to = s && lifeTarget(doc, s.e, lifeId!)
      return to ? select(to) : undefined
    }
    const here = it.k === 'spot' && event?.spots.find((s) => s.key === it.s.key)
    if (here) return select(here.e ? { kind: 'event', id: here.e.id } : (addressTarget(doc, here.prop, here.of) ?? { kind: 'event', id: eventId! }))
    if (it.k === 'people') return it.p.place ? select({ kind: 'place', id: it.p.place }) : it.p.target && select({ kind: 'adr', facet: it.p.target.facet, parts: it.p.target.parts })
    const { place, ids, key } = it.s
    if (place) return select({ kind: 'place', id: place })
    if (ids.length === 1 && !it.s.dot) return select({ kind: 'things', ids })
    if (it.s.town) return it.s.town.place ? select({ kind: 'place', id: it.s.town.place }) : it.s.town.target && select({ kind: 'adr', facet: it.s.town.target.facet, parts: it.s.town.target.parts })
    const adr = spotPlace(doc, ids[0], key)
    if (adr) select(adr)
  }
  /** everything in a circle; of a CV only its own */
  const listArea = (area: string) => select(life ? { kind: 'life', id: life.id, of: life.of, area } : { kind: 'area', id: area })
  const listRef = useRef(listArea)
  listRef.current = listArea
  const openRef = useRef(open)
  openRef.current = open
  const thingsRef = useRef<ReturnType<typeof mapThings> | null>(null)
  // everything there is on it, near and far
  const all = useRef<MapItem[]>([])
  useAllPicks(containerRef, () => all.current.flatMap(picksOfItem))
  const circleRef = useRef<ReturnType<typeof mapCircle> | null>(null)
  const satellite = mapShow.satellite
  const satelliteRef = useRef(satellite)
  satelliteRef.current = satellite
  const [tilted, setTilted] = useState(false)
  /** north is not at the top */
  const [turned, setTurned] = useState(false)
  const northRef = useRef<HTMLSpanElement>(null)
  // adding one: the next tap on the map says where
  const [placing, setPlacing] = useState(false)
  const search = usePlaceQueue(), areaPhotos = useAreaPhotos()
  useEffect(() => onPlacing(() => setPlacing(true)), [])
  const placingRef = useRef(false)
  placingRef.current = placing
  const selectRef = useRef(select)
  selectRef.current = select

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
    const { right } = paneRoom(map.getContainer())
    const bottom = compactRef.current && editingRef.current ? sheetHeight() : 0
    map.stop()
    map.flyTo({ center: cam.center, zoom: cam.zoom, bearing: 0, offset: [-right / 2, -bottom / 2], duration: 1400, essential: true })
  }

  // ---------------------------------------------------------------- the map
  useEffect(() => {
    // where it was left (also after a reload)
    const cam = useUi.getState().mapCamera
    const map = new maplibregl.Map({
      container: containerRef.current!,
      style: mapStyle({ globe: true, solid: true, satellite: satelliteRef.current }),
      center: cam?.center ?? [10, 40],
      zoom: cam?.zoom ?? 1.6,
      bearing: cam?.bearing ?? 0,
      pitch: cam?.pitch ?? 0,
      maxPitch: 70,
      attributionControl: false,
      renderWorldCopies: false,
      maxZoom: 18.5,
      minZoom: 0.6,
      fadeDuration: 150,
    })
    // Ctrl or Alt (below) and a drag: to the side turns it, everywhere the same way, up tilts it
    map.dragRotate.disable()
    map.dragRotate.enable({ around: 'center', movement: 'linear' })
    // Shift and a drag choose here (below)
    map.boxZoom.disable()
    mapRef.current = map
    // nothing of what was drawn is kept: for a still picture of it (Panes.tsx) it is drawn once more
    map.getCanvas().addEventListener('beforecopy', () => map.loaded() && map.redraw())
    const save = (e: object) => {
      if (goesOn(e)) return
      const c = map.getCenter()
      useUi.getState().set({ mapCamera: { center: [c.lng, c.lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() } })
    }

    // not 'load': that waits for every tile, and offline or on a slow line nobody would be on the map
    map.once('style.load', () => {
      thingsRef.current = mapThings(map, doc, {
        open: (it) => !placingRef.current && (setAsked(null), openRef.current(it)),
        list: (_, area) => !placingRef.current && listRef.current(areaId(area)),
        marked: () => selRef.current,
        sheet: (l, el) => !placingRef.current && setAsked((a) => (a?.el === el ? null : { l, at: fromWorld(straight(l.fit).middle), el })),
      })
      circleRef.current = mapCircle(map)
      setReady(true)
    })
    map.on('click', (e) => {
      if (!placingRef.current) {
        const { x, y } = e.point, on = (e.originalEvent.target as Element).classList.contains('maplibregl-canvas') && !thingsRef.current?.iconAt(x, y)
        const at: LngLat = [e.lngLat.lng, e.lngLat.lat], [l] = on && !askedRef.current ? sheetsAt(unfoldedRef.current, at) : []
        setAsked(l ? { l, at } : null)
        return
      }
      setPlacing(false)
      selectRef.current({ kind: 'place', id: createPlace(doc, user, { geo: [e.lngLat.lng, e.lngLat.lat] }) })
    })
    map.on('moveend', save)
    const onPitch = () => setTilted(map.getPitch() > 20)
    onPitch()
    map.on('pitchend', onPitch)
    const onTurn = () => {
      setTurned(Math.abs(map.getBearing()) > 0.5)
      if (northRef.current) northRef.current.style.rotate = `${-map.getBearing()}deg`
    }
    onTurn()
    map.on('rotate', onTurn)
    const offGestures = mapGestures(map, containerRef.current!, desktop)

    const ro = new ResizeObserver(() => map.resize())
    ro.observe(containerRef.current!)
    // dev only: lets screenshots/tests reach the map
    if (import.meta.env.DEV) (window as unknown as { __map: MLMap }).__map = map
    const offDark = followDark(map, () => ({ solid: true, satellite: satelliteRef.current }))
    const offTiles = followTiles(map)
    const offLight = globeLight(map)
    locRef.current = myLocation(map, setLocState)
    return () => {
      locRef.current?.stop()
      locRef.current = null
      thingsRef.current?.stop()
      thingsRef.current = null
      circleRef.current?.stop()
      circleRef.current = null
      offGestures()
      offDark()
      offTiles()
      offLight()
      ro.disconnect()
      map.remove()
      mapRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // desktop: the map reaches under a card at its left; its middle (and the globe) is in the free part. One that comes at its right moves nothing
  const cards = useUi((u) => [u.side, u.mini, u.mainView, !!u.page, u.history.length > 0].join())
  useLayoutEffect(() => {
    const map = mapRef.current
    if (!map) return
    const { left } = paneRoom(map.getContainer())
    if (map.getPadding().left !== left) map.jumpTo({ padding: { left, top: 0, right: 0, bottom: 0 } })
  }, [cards, compact])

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

  // who and what stands on it
  const covers = useMemo(() => unfolded.filter((l) => openSheets[l.m.id] === 'over' && !coming.includes(l.m.id)), [unfolded, openSheets, coming])
  useEffect(() => {
    if (!ready) return
    const items = lived ? livedItems : [
      ...persons.map((p): MapItem => ({ k: 'people', at: p.at, p })),
      ...spots.map((s): MapItem => ({ k: 'spot', at: s.at, s })),
      ...eventItems,
      ...photos.map((m): MapItem => ({ k: 'photo', at: m.spot!, m })),
      ...folded.map(({ l, at }): MapItem => ({ k: 'sheet', at, l })),
    ]
    // a map over everything covers it
    all.current = covers.length ? items.filter(({ at }) => !sheetsAt(covers, at).length) : items
    thingsRef.current?.set(all.current)
  }, [persons, spots, photos, folded, covers, lived, livedItems, eventItems, ready])
  useEffect(() => {
    if (!ready || !mapRef.current) return
    showSheets(mapRef.current, unfolded, ({ m }) => ({ before: openSheets[m.id] === 'under' ? underLayer(satellite) : undefined, opacity: coming.includes(m.id) ? 0 : 1 }))
  }, [unfolded, openSheets, coming, satellite, ready])

  const lay = (id: string, lies: SheetLies | null) => {
    const { [id]: _, ...rest } = useUi.getState().openSheets
    useUi.getState().set({ openSheets: lies ? { ...rest, [id]: lies } : rest })
  }
  /** Unfolds one, changes how it lies, or folds it up again. */
  const turnSheet = async (l: Laid, lies: SheetLies | null, from?: HTMLElement) => {
    const map = mapRef.current, { id } = l.m, was = openSheets[id]
    setAsked(null)
    if (!map || (was && lies)) return lay(id, lies)
    const { done } = await unfold(map, l, !!lies, from)
    if (!lies) {
      lay(id, null)
      return done()
    }
    setComing((all) => [...all, id])
    lay(id, lies)
    if (!wellSeen(map, l, room())) {
      const [w, n, e, s] = l.fit.box
      map.fitBounds([fromWorld([w, s]), fromWorld([e, n])], { padding: room(), duration: 900, maxZoom: 17 })
    }
    await done(() => setComing((all) => all.filter((x) => x !== id)))
  }
  // a CV, a list of places or those of an event were opened: all of it is to be seen, once it is known where that is
  const fitted = useRef('')
  const only = lived?.spots ?? event?.seen, onlyKey = lifeId ? `${lifeId}|${lifeOf}` : (eventId ?? '')
  const fitOnly = () => {
    const map = mapRef.current, spots = only
    if (!map || !spots?.length) return
    const b = new maplibregl.LngLatBounds(spots[0].at, spots[0].at)
    for (const { at } of spots) b.extend(at)
    // the whole signs between the buttons, and above the search
    const free = room(), rem = free.left
    map.fitBounds(b, { padding: compact ? { ...free, top: 9 * rem, bottom: free.bottom + (selection.kind === 'none' ? 0 : 5 * rem), left: 2 * rem, right: 5 * rem } : { top: 7 * rem, bottom: free.bottom + 2 * rem, left: 5 * rem, right: paneRoom(map.getContainer()).right + 7 * rem }, maxZoom: Math.min(event ? 16 : 12, ...spots.map((s) => s.zoom)), duration: 1200, essential: true })
  }
  const fitRef = useRef(fitOnly)
  fitRef.current = fitOnly
  useEffect(() => {
    if (!onlyKey) fitted.current = ''
    if (!ready || !onlyKey || fitted.current === onlyKey || !only?.length) return
    fitted.current = onlyKey
    fitRef.current()
  }, [ready, onlyKey, only])
  useEffect(() => onMapFit(() => fitRef.current()), [])
  /** What is not covered by lists, panels and buttons. */
  const room = () => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16, panel = selection.kind !== 'none'
    return { top: 5 * rem, bottom: compact && panel ? sheetHeight() + 2 * rem : 5.5 * rem, left: rem, right: compact ? rem : Math.max(5 * rem, paneRoom(mapRef.current?.getContainer()).right + rem) }
  }
  // the circle that is open, else the one of the filter
  const circle = selection.kind === 'area' ? selection.id : lifeId ? undefined : filter.tokens.find((t) => t.k === 'area')?.id
  useEffect(() => {
    if (ready) circleRef.current?.set(circle ? parseArea(circle) : null, room())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circle, ready])
  const marked = `${selectedKey}|${markedIds.join()}`
  // also when the entry of a photo came
  useEffect(() => thingsRef.current?.refresh(), [marked, mediaVersion])

  useEffect(() => {
    if (ready && mapRef.current) setLook(mapRef.current, { solid: true, satellite })
  }, [satellite, ready])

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

  // what was opened stands where the panel or the sheet is now: the map moves just so far that its needle is seen
  const sheetSnap = useUi((x) => x.sheetSnap)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready || selection.kind === 'none' || (compact && sheetSnap !== 'half')) return
    const { clientWidth: w, clientHeight: h } = map.getContainer(), free = room()
    const [left, right] = [free.left + (map.getPadding().left ?? 0) + 34, w - free.right - (compact ? 4 * free.left : 0) - 34], [top, bottom] = [free.top + NEEDLE_HEIGHT, h - free.bottom - 24]
    const open = all.current.flatMap((x) => {
      if (!(x.k === 'spot' ? x.s.selected : x.k === 'people' && x.p.key === selectedKey)) return []
      const { x: px, y: py } = map.project(x.at)
      return px >= 0 && px <= w && py >= 0 && py <= h ? [{ at: x.at, px, py, to: [Math.min(right, Math.max(left, px)), Math.min(bottom, Math.max(top, py))] }] : []
    })
    const far = ({ px, py, to }: (typeof open)[number]) => Math.hypot(to[0] - px, to[1] - py)
    const nearest = open.sort((a, b) => far(a) - far(b))[0]
    if (!nearest || far(nearest) < 1 || map.isMoving()) return
    const middle = map.project(map.getCenter())
    map.easeTo({ center: nearest.at, offset: [nearest.to[0] - middle.x, nearest.to[1] - middle.y], duration: 450, essential: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marked, sheetSnap, compact, ready])

  // a small place map was tapped: look where it looked
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    applyCamera(map)
    return onMapCamera(() => applyCamera(map))
  }, [ready])

  const zoomBy = (d: number) => mapRef.current?.easeTo({ zoom: (mapRef.current?.getZoom() ?? 2) + d, duration: 250 })
  const tilt = () => {
    const map = mapRef.current
    if (map) map.easeTo(tilted ? { pitch: 0, bearing: 0, duration: 700 } : { pitch: 60, zoom: Math.max(map.getZoom(), 15.5), duration: 1000 })
  }
  const showAll = () => {
    if (only?.length) return fitOnly()
    const map = mapRef.current
    const all = [...persons.map((p) => p.at), ...spots.map((s) => s.at), ...photos.map((m) => m.spot!), ...sheets.map((p) => p.at)]
    if (!map || !all.length) return map?.easeTo({ zoom: 1.6, bearing: 0 })
    const b = new maplibregl.LngLatBounds(all[0], all[0])
    for (const at of all) b.extend(at)
    map.fitBounds(b, { padding: 80, maxZoom: 12, duration: 1000 })
  }

  /** Right click or long press: the people of a pin, and for a stack the way to everything in it. */
  /**
   * Shift and a drag draw a rectangle, and everybody and everything in it is chosen. A drag alone moves the map, as on every map.
   */
  const markRef = useRef<HTMLDivElement>(null)
  const onMouseDownCapture = (down: React.MouseEvent) => {
    const map = mapRef.current, box = containerRef.current?.getBoundingClientRect()
    if (down.altKey && !down.shiftKey && down.button === 0 && (down.target as Element).closest('.maplibregl-canvas-container')) {
      // Alt and a drag turn and tilt it: what MapLibre does with Ctrl
      down.stopPropagation()
      down.preventDefault()
      const { clientX, clientY, buttons } = down
      down.target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX, clientY, buttons, ctrlKey: true }))
      return
    }
    if (!down.shiftKey || down.button !== 0 || placing || !map || !box || !(down.target as Element).closest('.maplibregl-canvas-container')) return
    // the map does not get it
    down.stopPropagation()
    down.preventDefault()
    const sx = down.clientX, sy = down.clientY, had = down.metaKey || down.ctrlKey ? picked : []
    let moved = false
    const move = (e: MouseEvent) => {
      if (!moved && Math.hypot(e.clientX - sx, e.clientY - sy) < 5) return
      moved = true
      const l = Math.min(sx, e.clientX), t = Math.min(sy, e.clientY), r = Math.max(sx, e.clientX), b = Math.max(sy, e.clientY)
      Object.assign(markRef.current!.style, { display: 'block', left: `${l - box.left}px`, top: `${t - box.top}px`, width: `${r - l}px`, height: `${b - t}px` })
      const inside = (thingsRef.current?.iconsIn([l - box.left, t - box.top], [r - box.left, b - box.top]) ?? []).flatMap(picksOfSpot)
      for (const pin of containerRef.current!.querySelectorAll<HTMLElement>(PINS)) {
        const q = pin.getBoundingClientRect(), cx = q.left + q.width / 2, cy = q.top + q.height / 2
        if (cx >= l && cx <= r && cy >= t && cy <= b) inside.push(...heldBy(pin))
      }
      setPicked([...new Set([...had, ...inside])])
    }
    const up = () => {
      removeEventListener('mousemove', move)
      removeEventListener('mouseup', up)
      markRef.current!.style.display = 'none'
      if (!moved) return
      // the click that ends it is not one on the map
      const swallow = (c: MouseEvent) => (c.stopPropagation(), c.preventDefault())
      addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => removeEventListener('click', swallow, { capture: true }))
    }
    addEventListener('mousemove', move)
    addEventListener('mouseup', up)
  }
  /** ⌘ or Ctrl with a click chooses what is there, or no longer. */
  const onClickCapture = (e: React.MouseEvent) => {
    const el = e.target as Element, box = containerRef.current?.getBoundingClientRect()
    if (!(e.metaKey || e.ctrlKey) || placing || !box || !el.closest('.maplibregl-canvas-container')) return
    const pin = el.closest<HTMLElement>(PINS), spot = pin ? undefined : thingsRef.current?.iconAt(e.clientX - box.left, e.clientY - box.top), picks = pin ? heldBy(pin) : spot ? picksOfSpot(spot) : []
    if (!picks.length) return
    e.stopPropagation()
    e.preventDefault()
    togglePick(picks)
  }
  // a sign the map draws itself is held as a picture of it (lift.ts)
  useEffect(() => {
    const el = containerRef.current!, box = () => el.getBoundingClientRect()
    standIns(el.parentElement!, (x, y) => (placingRef.current ? undefined : thingsRef.current?.hold(x - box().left, y - box().top)))
  }, [])
  const menuAt = (e: Event | undefined) => {
    const point = pointOf(e), el = point?.target
    if (!point || !el || placing) return null
    const fold = el.closest<HTMLElement>('.map-sheet'), own = fold && sheets.find(({ l }) => l.m.id === fold.dataset.sheet)
    if (own) return { ids: heldBy(fold), top: sheetMenu(own.l, fold.querySelector<HTMLElement>('.map-fold') ?? undefined) }
    const pin = el.closest<HTMLElement>(PINS)
    if (pin) return { ids: heldBy(pin), top: pin.dataset.area && stackMenu(pin.dataset.area, Number(pin.dataset.photos)) }
    if (!el.classList.contains('maplibregl-canvas')) return null
    // organisations and places are drawn by the map
    const box = el.getBoundingClientRect(), spot = thingsRef.current?.iconAt(point.x - box.left, point.y - box.top)
    if (spot) return { ids: picksOfSpot(spot), top: (spot.ids.length > 1 || spot.around) && stackMenu(areaId(areaAround(spot.around ?? [spot.at])), 0) }
    const at = mapRef.current?.unproject([point.x - box.left, point.y - box.top]), [l] = at ? sheetsAt(unfolded, [at.lng, at.lat]) : []
    // the bare map: something new, in the areas that are asked for
    return { ids: [], top: l ? sheetMenu(l) : <AddItems into={areasAsked(doc, filter)} /> }
  }
  const sheetActions = (l: Laid, el?: HTMLElement) => ({ pdf: isPdf(l.m), lies: openSheets[l.m.id] ?? null, onPhoto: () => (setAsked(null), showPhoto(l.m.id, { from: el, list: [l.m.id] })), onLay: (lies: SheetLies | null) => void turnSheet(l, lies, el) })
  const sheetMenu = (l: Laid, el?: HTMLElement) => (
    <MenuGroup>
      <SheetActions {...sheetActions(l, el)} item={(icon, label, onClick) => (
        <MenuItem key={label} onClick={onClick}>
          {icon} {label}
        </MenuItem>
      )} />
    </MenuGroup>
  )
  const stackMenu = (area: string, count: number) => (
    <MenuGroup>
      <MenuItem onClick={() => listArea(area)}>
        <List /> {tr('worldMap.show-all')}
      </MenuItem>
      {count > 0 && (
        <MenuItem onClick={() => areaPhotos(area)}>
          <Images /> {tr('worldMap.show-in-photos')}
        </MenuItem>
      )}
    </MenuGroup>
  )

  return (
    <PersonContextMenu resolve={menuAt}>
    <div className="world-map relative h-full w-full overflow-hidden" style={{ background: `radial-gradient(ellipse at 50% 40%, #0a1024 0%, ${COLORS.space} 70%)` }}>
      <div className="map-stars pointer-events-none absolute inset-0" />
      {/* MapLibre makes its container position: relative, so it gets a wrapper */}
      <div data-picks-own data-alt-drag className="absolute inset-0" onMouseDownCapture={onMouseDownCapture} onClickCapture={onClickCapture}>
        <div ref={containerRef} className="h-full w-full" />
        <Choosing ref={markRef} />
      </div>
      <div className={cn('pointer-events-none absolute top-3 left-[calc(var(--pane-l,0px)+var(--row-l,var(--edge-l)))] z-10 flex flex-wrap gap-2 [&>*]:pointer-events-auto', toolbarRight)} style={{ top: 'var(--toolbar-top)' }}>
        {placing ? (
          <GlassButton className={floatPill} onClick={() => setPlacing(false)} title={tr('common.cancel')}>
            {tr('worldMap.tap-spot')} <X />
          </GlassButton>
        ) : progress.total > 0 ? (
          <GlassGroup className={floatPill}>
            <Loader className="size-4 animate-spin" /> {tr('worldMap.addresses-searching', { done: progress.done, total: progress.total })}
          </GlassGroup>
        ) : search.total > 0 ? (
          <GlassGroup className={cn('tabular-nums', floatPill)} title={tr('worldMap.places-searching-about')}>
            <Loader className="size-4 animate-spin" /> {tr('worldMap.places-searching', { done: search.done, total: search.total })}
            <button title={tr('worldMap.stop-search')} aria-label={tr('worldMap.stop-search')} onClick={stopPlaceQueue}>
              <X className="size-4" />
            </button>
          </GlassGroup>
        ) : (
          unplaced > 0 && (
            <GlassButton className={floatPill} onClick={() => setLoadAll(true)} title={tr('common.addresses-on-map')}>
              <Download /> {tr('worldMap.n-addresses-missing', { n: unplaced })}
            </GlassButton>
          )
        )}
      </div>
      <Controls options={<><MapFilter /><MapOptions /></>}>
        <Button variant="ghost" size="icon" className="rounded-none" title={tr('common.zoom-in')} onClick={() => zoomBy(1)}>
          <ZoomIn />
        </Button>
        <Button variant="ghost" size="icon" className="rounded-none" title={tr('common.zoom-out')} onClick={() => zoomBy(-1)}>
          <ZoomOut />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className={cn('rounded-none', locState === 'on' && 'text-[#0a84ff]!', locState === 'denied' && 'opacity-50')}
          title={locState === 'denied' ? tr('worldMap.location-denied-hint') : tr('common.my-location')}
          onClick={() => locRef.current?.locate()}
        >
          {locState === 'asking' ? <Loader className="animate-spin" /> : <LocateFixed />}
        </Button>
        <Button variant="ghost" size="icon" className="rounded-none text-base font-semibold" title={tilted ? tr('worldMap.from-above') : tr('worldMap.tilted')} aria-pressed={tilted} onClick={tilt}>
          {tilted ? '2D' : '3D'}
        </Button>
        <Button variant="ghost" size="icon" className="rounded-none" title={tr('worldMap.show-all')} onClick={showAll}>
          <Users />
        </Button>
        {turned && (
          <Button variant="ghost" size="icon" className="rounded-none" title={tr('worldMap.north-up')} onClick={() => mapRef.current?.resetNorth({ duration: 400 })}>
            <span ref={(el) => {
              northRef.current = el
              if (el) el.style.rotate = `${-(mapRef.current?.getBearing() ?? 0)}deg`
            }}>
              <North />
            </span>
          </Button>
        )}
      </Controls>
      <span className="pointer-events-none absolute bottom-1 left-[calc(var(--pane-l,0px)+var(--edge-l))] rounded-full bg-background/60 px-1.5 text-3xs text-foreground/70" style={{ bottom: 'max(0.25rem, var(--safe-b))' }}>
        {tr('worldMap.attribution', { x: satellite ? 'MapTiler' : 'Mapterhorn' })}
      </span>
      {asked && mapRef.current && sheets.some(({ l }) => l.key === asked.l.key) && <SheetPopup key={`${asked.l.key}${asked.at}`} map={mapRef.current} at={asked.at} icon={asked.el} title={asked.l.m.props.title} {...sheetActions(asked.l, asked.el)} onClose={() => setAsked(null)} />}
      <LoadAllDialog open={loadAll} onOpenChange={setLoadAll} />
    </div>
    </PersonContextMenu>
  )
}
