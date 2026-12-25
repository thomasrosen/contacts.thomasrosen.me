import type { ExpressionSpecification, GeoJSONSource, Map as MLMap } from 'maplibre-gl'
import type { Point } from 'geojson'
import Supercluster from 'supercluster'
import type * as Y from 'yjs'
import { isDark, onDarkChange } from '@/hooks/useDark'
import type { LngLat } from '@/model/geoData'
import type { MapPlace } from '@/model/geoPeople'
import { isVideo, turnOf, type Media } from '@/model/media'
import { cachedMediaSrc, mediaSrc } from '@/model/mediaStore'
import { currentPhoto, displayName, getThing, initials, kindOf, linksOf } from '@/model/ops'
import { cachedPhotoSrc, photoSrc } from '@/model/photos'
import { areaAround, areaId, type Area } from '@/model/area'
import { orgEmoji } from '@/model/places'
import type { Laid } from '@/model/sheetLaid'
import { viewsTotal } from '@/model/usage'
import { maplibregl } from './mapEngine'
import { foldEl, foldSnap } from './foldedMap'
import { COLORS, DARK_COLORS, FONT } from './mapStyle'
import { showPhoto } from './photo/open'

/*
 * Everything that stands on the big map: people at their addresses, organisations by their icon,
 * places, photos. What would overlap becomes one small group in a row, whatever it is: the three
 * with the most connections and views, and the number of all. A click on a group goes as close as
 * it takes to part it; when all of it is close together already, it is listed instead (AreaPage).
 *
 * Alone, each looks like itself:
 * - people: their faces (HTML), with the name below when zoomed in
 * - organisations and places: icons drawn by the map itself, there can be hundreds in view
 * - photos: little prints as on Thomas's own map (thomasrosen.me/map), each a bit turned and of a
 *   slightly different size; under the mouse one straightens and grows. Only photos together lie
 *   on a stack, the newest on top.
 * - pictures of maps: folded paper maps (foldedMap.ts)
 */

/** Organisations at one spot, or a place nobody has an address at (`place`). */
export type Spot = { key: string; at: LngLat; ids: string[]; place?: string; /** the icons of the first ones, side by side */ emojis: string[]; name: string; selected: boolean; past: boolean; /** only roughly there */ rough: boolean }
export type MapItem = { k: 'people'; at: LngLat; p: MapPlace } | { k: 'spot'; at: LngLat; s: Spot } | { k: 'photo'; at: LngLat; m: Media } | { k: 'sheet'; at: LngLat; l: Laid }

const RADIUS = 66
/** Beyond this they are not parted any more: about 10 m. */
const LAST_ZOOM = 18
/** A group in a circle this small (metres) is listed: going closer would only show the same street. */
const CLOSE = 100
const LAYER = 'place-spots'
/** The lowest layer of all this: pictures of maps lie below it. */
export const ICONS = LAYER

// ---------------------------------------------------------------- how each looks

function avatar(doc: Y.Doc, id: string, size: number) {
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

/** One thing on the map: a person, an organisation, a place or a photo. */
type One = { id: string; k: 'thing' | 'place' | 'photo'; m?: Media; l?: Laid; name: string }

function onesOf(doc: Y.Doc, items: MapItem[]): One[] {
  const out = new Map<string, One>()
  const thing = (id: string) => out.has(id) || out.set(id, { id, k: 'thing', name: displayName(getThing(doc, id)) })
  for (const it of items)
    if (it.k === 'photo') out.set(it.m.id, { id: it.m.id, k: 'photo', m: it.m, name: it.m.props.title || (isVideo(it.m) ? 'Video' : 'Foto') })
    else if (it.k === 'sheet') out.set(it.l.m.id, { id: it.l.m.id, k: 'photo', m: it.l.m, l: it.l, name: it.l.m.props.title || 'Karte' })
    else if (it.k === 'people') it.p.ids.forEach(thing)
    else if (it.s.ids.length) it.s.ids.forEach(thing)
    else if (it.s.place) out.set(it.s.place, { id: it.s.place, k: 'place', name: it.s.name })
  return [...out.values()]
}

function face(doc: Y.Doc, x: One, size: number) {
  if (x.k === 'thing') return avatar(doc, x.id, size)
  if (x.l) return foldSnap(x.l, size)
  if (x.k === 'photo') return snap(x.m!, size)
  const el = document.createElement('span')
  el.className = 'map-avatar'
  el.style.cssText = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.5)}px;border-radius:50%;background:#fff`
  el.textContent = '📍'
  return el
}

/** A photo in a row: a tiny print in its own shape and a bit turned, so nobody takes it for an organisation. It covers as much as the others. */
function snap(m: Media, size: number) {
  const el = document.createElement('img')
  const shape = Math.sqrt(Math.min(1.8, Math.max(0.56, (m.w || 4) / (m.h || 3))))
  el.className = 'map-snap'
  el.alt = ''
  el.draggable = false
  el.dataset.media = m.id
  el.style.cssText = `width:${Math.round(size * shape)}px;height:${Math.round(size / shape)}px;--turn:${pick([-10, -6, 6, 10], m.id, 3)}deg`
  const known = cachedMediaSrc(m, 400)
  if (known) el.src = known
  else void mediaSrc(m, 400).then((src) => src && (el.src = src))
  return el
}

/** A row: up to three, the number of all, a name below. */
function rowEl(doc: Y.Doc, shown: One[], count: number, label: string, selected: boolean) {
  const el = document.createElement('button')
  el.className = 'map-pin' + (selected ? ' is-selected' : '')
  const faces = document.createElement('span')
  faces.className = 'map-faces'
  const grow = document.createElement('span')
  grow.className = 'map-grow'
  shown.forEach((x, i) => {
    const a = face(doc, x, count === 1 ? 38 : 32)
    a.style.zIndex = String(10 - i)
    if (!x.l) a.style.boxShadow = '0 0 0 2.5px #fff, 0 2px 6px rgba(0,0,0,.35)'
    faces.appendChild(a)
  })
  grow.appendChild(faces)
  if (count > 1) grow.appendChild(countEl(count))
  el.appendChild(grow)
  if (label) {
    const l = document.createElement('span')
    l.className = 'map-label'
    l.textContent = label
    el.appendChild(l)
  }
  return el
}

function countEl(n: number) {
  const el = document.createElement('span')
  el.className = 'map-count'
  el.textContent = n.toLocaleString('de')
  return el
}

// ---- prints

const SIDE = 64
const LONGEST = 112

/** Always the same choice for the same photo. */
function pick<T>(options: T[], id: string, salt: number): T {
  let n = salt
  for (let i = 0; i < id.length; i++) n = (n * 31 + id.charCodeAt(i)) >>> 0
  return options[(Math.imul(n, 2654435761) >>> 0) % options.length]
}

/** Photos that show their long side differ little in size: the short side is always the same. */
function sizeOf(m: Media) {
  const w = m.w || 4, h = m.h || 3
  return h > w ? { w: SIDE, h: Math.min(LONGEST, Math.round((SIDE * h) / w)) } : { w: Math.min(LONGEST, Math.round((SIDE * w) / h)), h: SIDE }
}

function print(m: Media, below: boolean) {
  const img = document.createElement('img')
  const { w, h } = sizeOf(m)
  img.className = 'map-print'
  img.alt = ''
  img.draggable = false
  if (!below) img.dataset.media = m.id
  img.style.cssText = `width:${w}px;height:${h}px;--turn:${pick([-12, -6, -3], m.id, 7)}deg;--size:${pick([0.9, 1], m.id, 11)}`
  const known = cachedMediaSrc(m, 400)
  if (known) img.src = known
  else void mediaSrc(m, 400).then((src) => src && (img.src = src))
  return img
}

/** One photo, or a stack of them (newest first). */
function printsEl(list: Media[], count: number, onClick: (img: HTMLElement) => void) {
  const top = list[0]
  const el = document.createElement('div')
  el.className = 'map-photo'
  el.dataset.mediaRoot = ''
  const lift = document.createElement('button')
  lift.className = 'map-photo-lift'
  lift.title = count > 1 ? `${count.toLocaleString('de')} Fotos` : top.props.title || 'Foto öffnen'
  lift.style.setProperty('--turn', `${pick([-12, -6, -3, 3, 6, 12], top.id, 3)}deg`)
  lift.style.setProperty('--size', String(pick([0.9, 1, 1.1], top.id, 5)))
  // two more look out from under the newest
  list.slice(1, 3).forEach((m, i) => {
    const under = print(m, true)
    under.classList.add('is-under')
    under.style.setProperty('--fan', `${i ? 10 : -9}deg`)
    lift.appendChild(under)
  })
  const img = print(top, false)
  lift.appendChild(img)
  if (count > 1) lift.appendChild(countEl(count))
  lift.addEventListener('click', (e) => {
    e.stopPropagation()
    onClick(img)
  })
  el.appendChild(lift)
  return el
}

// ---- icons drawn by the map

const SIZE = 30

/** One or more emojis on a white (dark mode: grey) disc, as a picture for the map. */
function disc(emojis: string[], dark: boolean, rough: boolean) {
  const ratio = 3, r = SIZE / 2, pad = 4, full = SIZE + 2 * pad, step = SIZE * 0.72
  const width = full + step * (emojis.length - 1)
  const c = document.createElement('canvas')
  c.width = width * ratio
  c.height = full * ratio
  const x = c.getContext('2d')!
  x.scale(ratio, ratio)
  if (!rough) {
    x.shadowColor = 'rgba(0,0,0,.35)'
    x.shadowBlur = 3 * ratio
    x.shadowOffsetY = ratio
  }
  x.fillStyle = rough ? (dark ? 'rgba(72,72,74,.6)' : 'rgba(255,255,255,.6)') : dark ? '#48484a' : '#fff'
  x.beginPath()
  x.roundRect(pad, pad, width - 2 * pad, SIZE, r)
  x.fill()
  x.shadowColor = 'transparent'
  if (rough) {
    // a dashed edge: somewhere around here
    x.strokeStyle = dark ? '#aeaeb2' : '#8e8e93'
    x.lineWidth = 1.5
    x.setLineDash([3.5, 3])
    x.stroke()
    x.setLineDash([])
    x.globalAlpha = 0.75
  }
  x.font = `${SIZE * 0.56}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`
  x.textAlign = 'center'
  x.textBaseline = 'alphabetic'
  // by its real size: emojis sit differently in every font
  emojis.forEach((emoji, i) => {
    const m = x.measureText(emoji)
    x.fillText(emoji, full / 2 + step * i, full / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2)
  })
  return { canvas: c, ratio }
}

/** Where the name of `n` icons may go: below, or to the side (in em). */
const names = (n: number): ExpressionSpecification => {
  const x = 1.6 + 0.9 * (n - 1)
  return ['literal', ['top', [0, 1.5], 'left', [x, 0], 'right', [-x, 0]]]
}

/** How large the icons are: zoom, alone, chosen. */
const SCALES = [[4, 0.75, 1], [13, 0.85, 1.3], [16, 1, 1.4]]
const LAST_SCALE = SCALES.length - 1
function scaleAt(zoom: number, selected: boolean) {
  const i = selected ? 2 : 1, next = SCALES.findIndex(([z]) => z > zoom)
  if (next < 1) return SCALES[next < 0 ? LAST_SCALE : 0][i]
  const a = SCALES[next - 1], b = SCALES[next]
  return a[i] + ((b[i] - a[i]) * (zoom - a[0])) / (b[0] - a[0])
}
const PAST = 0.55

/** Organisations and places that stand alone. */
function iconLayer(map: MLMap, onOpen: (key: string) => void, namesFrom: number) {
  map.addSource(LAYER, { type: 'geojson', promoteId: 'key', data: { type: 'FeatureCollection', features: [] } })
  const colors = () => (isDark() ? DARK_COLORS : COLORS)
  map.addLayer({
    id: LAYER,
    type: 'symbol',
    source: LAYER,
    layout: {
      'icon-image': ['get', 'icon'],
      'icon-size': ['interpolate', ['linear'], ['zoom'], ...SCALES.flatMap(([zoom, plain, chosen]) => [zoom, ['case', ['get', 'selected'], chosen, plain]])] as unknown as ExpressionSpecification,
      'icon-padding': 1,
      // what would overlap is in a group already
      'icon-overlap': 'always',
      'symbol-sort-key': ['case', ['get', 'selected'], 0, ['get', 'past'], 2, 1],
      'text-field': ['step', ['zoom'], '', namesFrom, ['get', 'name']],
      'text-font': FONT,
      'text-size': 12,
      'text-max-width': 9,
      'text-optional': true,
      // to the side when there is no room below
      'text-variable-anchor-offset': ['match', ['get', 'n'], 1, names(1), 2, names(2), names(3)],
      'text-justify': 'auto',
    },
    paint: { 'text-color': colors().text, 'text-halo-color': colors().halo, 'text-halo-width': 1.5, 'icon-opacity': ['case', ['boolean', ['feature-state', 'lifted'], false], 0, ['all', ['get', 'past'], ['!', ['get', 'selected']]], PAST, 1] },
  })
  const icon = (emojis: string[], dark: boolean, rough: boolean) => {
    const name = `place:${dark ? 'd' : 'l'}${rough ? '~' : ''}:${emojis.join('|')}`
    if (!map.hasImage(name)) {
      const { canvas: c, ratio } = disc(emojis, dark, rough)
      map.addImage(name, c.getContext('2d')!.getImageData(0, 0, c.width, c.height), { pixelRatio: ratio })
    }
    return name
  }
  map.on('click', LAYER, (e) => {
    const key = e.features?.[0]?.properties.key as string | undefined
    if (key && !e.defaultPrevented) onOpen(key)
  })

  let shown: Spot[] = []
  /**
   * The one under the mouse grows a little, like the people: the map can't move single icons
   * smoothly, so a picture of it stands in its place meanwhile.
   */
  let lifted: { key: string; look: string; marker: maplibregl.Marker; grow: HTMLElement } | null = null
  const look = (s: Spot) => JSON.stringify([s.at, s.emojis, s.selected, s.past, s.rough])
  const drop = () => {
    if (!lifted) return
    map.setFeatureState({ source: LAYER, id: lifted.key }, { lifted: false })
    lifted.marker.remove()
    lifted = null
  }
  const lift = (key: string) => {
    if (lifted?.key === key) return void lifted.grow.classList.add('is-on')
    drop()
    const s = shown.find((x) => x.key === key)
    if (!s) return
    const { canvas: c, ratio } = disc(s.emojis.length ? s.emojis : ['📍'], isDark(), s.rough)
    const size = scaleAt(map.getZoom(), s.selected) / ratio
    c.style.cssText = `display:block;width:${c.width * size}px;height:${c.height * size}px;opacity:${s.past && !s.selected ? PAST : 1}`
    const el = document.createElement('div'), grow = document.createElement('span')
    el.className = 'map-lifted'
    grow.className = 'map-grow'
    grow.appendChild(c)
    el.appendChild(grow)
    lifted = { key, look: look(s), grow, marker: new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(s.at).addTo(map) }
    map.setFeatureState({ source: LAYER, id: key }, { lifted: true })
    void grow.offsetWidth // it starts small
    grow.classList.add('is-on')
    grow.addEventListener('transitionend', () => lifted?.grow === grow && !grow.classList.contains('is-on') && drop())
  }
  map.on('mousemove', LAYER, (e) => {
    map.getCanvas().style.cursor = 'pointer'
    const key = e.features?.[0]?.properties.key as string | undefined
    if (key && !map.isZooming()) lift(key)
  })
  map.on('mouseleave', LAYER, () => {
    map.getCanvas().style.cursor = ''
    if (!lifted) return
    // without the movement nothing would say that it ended
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) drop()
    else lifted.grow.classList.remove('is-on')
  })
  // its size would be another one
  map.on('zoomstart', drop)

  const draw = () => {
    const dark = isDark()
    ;(map.getSource(LAYER) as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: shown.map(({ key, at, emojis, name, selected, past, rough }) => ({
        type: 'Feature',
        properties: { key, name, selected, past, n: Math.max(1, emojis.length), icon: icon(emojis.length ? emojis : ['📍'], dark, rough) },
        geometry: { type: 'Point', coordinates: at },
      })),
    })
  }
  const offDark = onDarkChange(() => {
    drop()
    map.setPaintProperty(LAYER, 'text-color', colors().text)
    map.setPaintProperty(LAYER, 'text-halo-color', colors().halo)
    draw()
  })
  return {
    set(spots: Spot[]) {
      if (spots.length === shown.length && spots.every((s, i) => s === shown[i])) return
      // it stays while only others changed
      if (lifted && !spots.some((s) => s.key === lifted!.key && look(s) === lifted!.look)) drop()
      shown = spots
      draw()
    },
    /** The icon at a point of the map (in px). */
    at: (x: number, y: number) => {
      const key = map.queryRenderedFeatures([x, y], { layers: [LAYER] })[0]?.properties.key as string | undefined
      return shown.find((s) => s.key === key)
    },
    stop() {
      drop()
      offDark()
    },
  }
}

// ---------------------------------------------------------------- all of it

type Handlers = {
  /** alone and clicked */
  open: (item: Exclude<MapItem, { k: 'photo' | 'sheet' }>) => void
  /** a folded map was clicked */
  sheet?: (l: Laid, el: HTMLElement) => void
  /** a group that is close together was clicked */
  list: (items: MapItem[], area: Area) => void
  /** the open and the chosen ones are marked */
  marked: () => { key: string | null; ids: string[] }
  /** photos that are close together (default: `list`) */
  photos?: (list: Media[], el: HTMLElement) => void
  /** the zoom from which icons have their name next to them */
  namesFrom?: number
}
type Leaf = { i: number }
/** By what it is, not by its place in the list: else every new photo would build all markers anew. */
const keyOf = (x: MapItem) => `${x.k}:${x.k === 'photo' ? x.m.id : x.k === 'sheet' ? x.l.m.id : x.k === 'people' ? x.p.key : x.s.key}`

/** Marks a stack for the context menu: the circle it is in, and how much is there. */
function stack(el: HTMLElement, items: MapItem[]) {
  el.dataset.area = areaId(areaAround(items.map((x) => x.at)))
  el.dataset.photos = String(items.filter((x) => x.k === 'photo' || x.k === 'sheet').length)
}

export function mapThings(map: MLMap, doc: Y.Doc, on: Handlers) {
  let items: MapItem[] = []
  let weights: number[] = []
  /** of one thing: its connections and how often anybody opened it */
  let weight = new Map<string, number>()
  let index: Supercluster<Leaf> | null = null
  /** the photos as they were given: newest first */
  let order = new Map<string, number>()
  const icons = iconLayer(map, (key) => {
    const it = items.find((x) => x.k === 'spot' && x.s.key === key)
    if (it?.k === 'spot') on.open(it)
  }, on.namesFrom ?? 14)
  const markers = new Map<string, { m: maplibregl.Marker; sig: string }>()

  const weigh = (x: One) => {
    let n = weight.get(x.id)
    if (n === undefined) weight.set(x.id, (n = (x.m ? x.m.links.length : linksOf(doc, x.id).length) + viewsTotal(doc, x.id)))
    return n
  }

  /** Groups at a zoom, all over the world; asked for again with every move. */
  let cached: { zoom: number; groups: { at: LngLat; cluster?: number; items: MapItem[]; key: string }[] } | null = null
  const groupsAt = (zoom: number) => {
    if (cached?.zoom === zoom) return cached.groups
    const groups = (index?.getClusters([-180, -90, 180, 90], zoom) ?? []).map((f) => {
      const p = f.properties as { cluster?: boolean; cluster_id?: number } & Leaf
      const at = (f.geometry as Point).coordinates as LngLat
      if (!p.cluster) return { at, items: [items[p.i]], key: keyOf(items[p.i]) }
      const inside = index!.getLeaves(p.cluster_id!, Infinity).map((l) => (l.properties as Leaf).i)
      // the same marker stays while the one that matters most is in it
      const lead = inside.reduce((a, b) => (weights[b] > weights[a] ? b : a))
      return { at, cluster: p.cluster_id!, items: inside.map((i) => items[i]), key: keyOf(items[lead]) }
    })
    cached = { zoom, groups }
    return groups
  }

  const sync = () => {
    const zoom = Math.min(LAST_ZOOM, Math.floor(map.getZoom()))
    const groups = groupsAt(zoom)
    // a click may come after the next ones were set and before they are drawn: groups are known only to their own index
    const from = index
    icons.set(groups.flatMap((g) => (g.items.length === 1 && g.items[0].k === 'spot' ? [g.items[0].s] : [])))

    // some air around, so little is missing while the map moves
    const b = map.getBounds(), dx = (b.getEast() - b.getWest()) * 0.3, dy = (b.getNorth() - b.getSouth()) * 0.3
    const near = ([x, y]: LngLat) => zoom < 4 || (x > b.getWest() - dx && x < b.getEast() + dx && y > b.getSouth() - dy && y < b.getNorth() + dy)
    const { key: openKey, ids: chosen } = on.marked()
    const seen = new Set<string>()
    for (const g of groups) {
      const [first] = g.items, alone = g.items.length === 1
      if ((alone && first.k === 'spot') || !near(g.at)) continue
      seen.add(g.key)
      const photos = g.items.every((x) => x.k === 'photo') ? g.items.map((x) => (x as { m: Media }).m) : null
      const go = (el: HTMLElement) => {
        if (photos?.length === 1) return showPhoto(photos[0].id, { from: el, list: [photos[0].id] })
        const z = g.cluster === undefined ? Infinity : from!.getClusterExpansionZoom(g.cluster)
        const area = areaAround(g.items.map((x) => x.at))
        if (z <= LAST_ZOOM && area.m > CLOSE) return map.easeTo({ center: g.at, zoom: Math.min(z + 0.3, map.getMaxZoom()), duration: 700 })
        if (photos && on.photos) return on.photos(photos, el)
        on.list(g.items, area)
      }
      let sig: string, make: () => HTMLElement
      if (alone && first.k === 'sheet') {
        const { l } = first
        sig = l.key
        make = () => foldEl(l, (el) => on.sheet?.(l, el))
      } else if (photos) {
        photos.sort((a, b) => order.get(a.id)! - order.get(b.id)!)
        sig = `${g.cluster ?? ''}|${photos.length}|${photos.slice(0, 3).map((m) => `${m.id}${m.preview}${turnOf(m)}`).join()}`
        make = () => {
          const el = printsEl(photos, photos.length, go)
          if (!alone) stack(el, g.items)
          return el
        }
      } else {
        const ones = onesOf(doc, g.items)
        const shown = ones.map((x) => ({ x, n: weigh(x) })).sort((a, b) => b.n - a.n).slice(0, 3).map(({ x }) => x)
        const places = g.items.flatMap((x) => (x.k === 'people' ? [x.p] : []))
        const selected = places.some((p) => p.key === openKey) || g.items.some((x) => x.k === 'spot' && x.s.selected) || ones.some((x) => x.k === 'thing' && chosen.includes(x.id))
        const label = zoom < 9 ? '' : ones.length === 1 ? ones[0].name : places.length === 1 && (alone || zoom === LAST_ZOOM) ? places[0].name : ''
        sig = `${g.cluster ?? ''}|${ones.length}|${shown.map((x) => `${x.id}${x.name}${x.l ? x.l.key : x.k === 'photo' ? turnOf(x.m!) : ''}`).join()}|${label}|${selected}`
        make = () => {
          const el = rowEl(doc, shown, ones.length, label, selected)
          el.title = ones.slice(0, 12).map((x) => x.name).join(', ') + (ones.length > 12 ? ' …' : '') + (alone && places[0] ? ` – ${places[0].name}` : '')
          // for the context menu (right click / long press): who is on this pin
          if (ones.length > 1) stack(el, g.items)
          el.dataset.people = ones.filter((x) => x.k === 'thing').map((x) => x.id).join(',')
          el.addEventListener('click', (e) => {
            e.stopPropagation()
            if (alone) on.open(first as Exclude<MapItem, { k: 'photo' | 'sheet' }>)
            else go(el)
          })
          return el
        }
      }
      const known = markers.get(g.key)
      if (known?.sig === sig) {
        known.m.setLngLat(g.at)
        continue
      }
      known?.m.remove()
      markers.set(g.key, { m: new maplibregl.Marker({ element: make(), anchor: 'center' }).setLngLat(g.at).addTo(map), sig })
    }
    for (const [key, { m }] of markers)
      if (!seen.has(key)) {
        m.remove()
        markers.delete(key)
      }
  }

  let raf = 0
  const later = () => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(sync)
  }
  // while zooming: as soon as they would be grouped differently
  const onZoom = () => cached && Math.min(LAST_ZOOM, Math.floor(map.getZoom())) !== cached.zoom && later()
  map.on('moveend', later)
  map.on('zoom', onZoom)
  return {
    set(next: MapItem[]) {
      items = next
      weight = new Map()
      weights = items.map((it) => Math.max(0, ...onesOf(doc, [it]).map(weigh)))
      order = new Map(items.flatMap((it, i) => (it.k === 'photo' ? [[it.m.id, i] as const] : [])))
      index = new Supercluster<Leaf>({ radius: RADIUS, extent: 512, maxZoom: LAST_ZOOM })
      index.load(items.map(({ at }, i) => ({ type: 'Feature', properties: { i }, geometry: { type: 'Point', coordinates: at } })))
      cached = null
      later()
    },
    iconAt: icons.at,
    /** something else is open or chosen */
    refresh: later,
    stop() {
      cancelAnimationFrame(raf)
      icons.stop()
      for (const { m } of markers.values()) m.remove()
      markers.clear()
    },
  }
}
