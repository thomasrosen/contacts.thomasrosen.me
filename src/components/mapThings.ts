import { tr } from '@/i18n'
import type { ExpressionSpecification, GeoJSONSource, Map as MLMap } from 'maplibre-gl'
import type { FeatureCollection, Point } from 'geojson'
import Supercluster from 'supercluster'
import type * as Y from 'yjs'
import { isDark, onDarkChange } from '@/hooks/useDark'
import type { LngLat } from '@/model/geoData'
import type { MapPlace } from '@/model/geoPeople'
import { isVideo, turnOf } from '@/model/media'
import type { Shown } from '@/model/mediaMany'
import { mediaOf } from '@/model/mediaStore'
import { cachedMediaSrc, mediaSrc } from '@/model/mediaPictures'
import { currentPhoto, displayName, getThing, initials, kindOf, linksOf } from '@/model/ops'
import { cachedPhotoSrc, photoSrc } from '@/model/photos'
import { areaAround, areaId, type Area } from '@/model/area'
import { allPicked, filePick, setOf } from '@/model/picks'
import { shadesOf, signOf, type Sign } from '@/model/sign'
import type { Laid } from '@/model/sheetLaid'
import { readMark } from '@/model/mark'
import { viewsTotal } from '@/model/usage'
import { goesOn } from './mapGestures'
import { maplibregl } from './mapEngine'
import { foldEl, foldSnap } from './foldedMap'
import { COLORS, DARK_COLORS, FONT_BOLD } from './mapStyle'
import { showPhoto } from './photo/open'
import { holdPicks } from './picks'
import { personMenuBusy } from './PersonActions'
import { lyingUnder } from './lying'
import { countEl, pick, printsEl } from './prints'
import { canvasOf, drawSign, NEEDLE, NEEDLE_HEIGHT, needleEl, pictureKey, pictureOf, signFace } from './signDraw'

/*
 * Everything that stands on the big map: people at their addresses, organisations and places by
 * their sign (model/sign.ts), photos. What would overlap becomes one small group in a row, whatever
 * it is: the three with the most connections and views, and the number of all. Signs are small, so
 * they are only grouped with each other when they overlap. A click on a group goes as close
 * as it takes to part it; when all of it is close together already, it is listed instead (AreaPage).
 *
 * Alone, each looks like itself:
 * - people: their faces (HTML), with the name below when zoomed in
 * - organisations and places: small signs drawn by the map itself, there can be hundreds in view, with
 *   the name to the right of them where nothing is in its way. The one that is open is a needle
 *   (HTML), whatever is around it
 * - other addresses (model/mapDots.ts): dots half as large as a sign, without a name. Those that
 *   overlap are one dot, a bit larger; under a sign, a face or a photo there is none to be seen
 * - photos: little prints as on Thomas's own map (thomasrosen.me/map), each a bit turned and of a
 *   slightly different size; under the mouse one straightens and grows. Only photos together lie
 *   on a stack, the newest on top.
 * - pictures of maps: folded paper maps (foldedMap.ts)
 */

/** Organisations at one spot, or a place nobody has an address at (`place`). */
export type Spot = { key: string; at: LngLat; ids: string[]; place?: string; /** organisations at a street or town, not at a house */ town?: MapPlace; /** of the first ones, side by side */ signs: Sign[]; name: string; selected: boolean; past: boolean; /** only roughly there */ rough: boolean; /** only a small dot, until it is open */ dot?: boolean; /** of a dot: where all are that it stands for */ around?: LngLat[]; /** marked, whatever is chosen */ ringed?: boolean }
export type MapItem = { k: 'people'; at: LngLat; p: MapPlace } | { k: 'spot'; at: LngLat; s: Spot } | { k: 'photo'; at: LngLat; m: Shown } | { k: 'sheet'; at: LngLat; l: Laid }

/** What is chosen with it: who is there; the place itself only where nobody is. */
export const picksOfItem = (x: MapItem) => (x.k === 'photo' ? [filePick(x.m.id)] : x.k === 'sheet' ? [filePick(x.l.m.id)] : x.k === 'people' ? x.p.ids : picksOfSpot(x.s))
export const picksOfSpot = (s: Spot) => (s.ids.length ? s.ids : s.place ? [s.place] : [])

/** So close to each other (in px) people and photos are grouped, signs with signs, and signs with people and photos. */
const RADIUS = 66, SIGNS_RADIUS = 24, DOTS_RADIUS = 11, JOIN = 38
/** So close to the middle of a sign, or of anything larger, a dot is not seen. */
const UNDER_SIGN = 13, UNDER = 24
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
  el.className = 'map-avatar'
  el.style.cssText = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px;border-radius:50%`
  const photo = currentPhoto(t)
  const show = (src: string) => {
    el.textContent = ''
    const img = document.createElement('img')
    img.src = src
    img.alt = ''
    img.draggable = false
    img.style.objectFit = 'cover'
    el.appendChild(img)
  }
  el.textContent = initials(t)
  const cached = photo && cachedPhotoSrc(photo)
  if (cached) show(cached)
  else if (photo) void photoSrc(photo).then((s) => s && show(s))
  return el
}

/** One thing on the map: a person, an organisation or a place (`sign`) or a photo. There can be very many photos: their entry is only asked for (`mediaOf`) when they are drawn. */
type One = { id: string; k: 'thing' | 'photo'; sign?: Sign; m?: Shown; l?: Laid; name: () => string }

/** What a photo looks like now: another one is drawn anew. */
const lookOf = ({ id }: Shown) => {
  const m = mediaOf(id)
  return m ? `${id}${m.preview}${turnOf(m)}` : id
}
const nameOf = ({ id }: Shown) => {
  const m = mediaOf(id)
  return m?.props.title || (m && isVideo(m) ? tr('common.video') : tr('common.photo'))
}

function onesOf(doc: Y.Doc, items: MapItem[]): One[] {
  const out = new Map<string, One>()
  const thing = (id: string) => {
    if (out.has(id)) return
    const t = getThing(doc, id)
    out.set(id, { id, k: 'thing', sign: kindOf(t) === 'org' ? signOf(doc, id, t) : undefined, name: () => displayName(t) })
  }
  for (const it of items)
    if (it.k === 'photo') out.set(it.m.id, { id: it.m.id, k: 'photo', m: it.m, name: () => nameOf(it.m) })
    else if (it.k === 'sheet') out.set(it.l.m.id, { id: it.l.m.id, k: 'photo', m: it.l.m, l: it.l, name: () => it.l.m.props.title || tr('common.map') })
    else if (it.k === 'people') it.p.ids.forEach(thing)
    else if (it.s.ids.length) it.s.ids.forEach(thing)
    else out.set(it.s.place ?? it.s.key, { id: it.s.place ?? it.s.key, k: 'thing', sign: it.s.signs[0], name: () => it.s.name })
  return [...out.values()]
}

/** What it is chosen as: photos and maps are files (model/picks.ts). */
const pickOfOne = (x: One) => (x.k === 'photo' ? filePick(x.id) : x.id)
/** Those of them whose place is open: all at that address or spot. */
const openIn = (items: MapItem[], openKey: string | null) =>
  new Set(items.flatMap((x) => (x.k === 'people' && x.p.key === openKey ? x.p.ids : x.k === 'spot' && x.s.selected ? (x.s.ids.length ? x.s.ids : [x.s.place ?? x.s.key]) : [])))

function face(doc: Y.Doc, x: One, size: number) {
  if (x.sign) {
    const el = document.createElement('span')
    el.className = 'map-avatar'
    el.style.cssText = `width:${size}px;height:${size}px;border-radius:${x.sign.org ? '26%' : '50%'}`
    el.appendChild(signFace(x.sign, size, isDark()))
    return el
  }
  if (x.l) return foldSnap(x.l, size)
  if (x.k === 'photo') return snap(x.m!, size)
  return avatar(doc, x.id, size)
}

/** A photo in a row: a tiny print in its own shape and a bit turned, so nobody takes it for an organisation. It covers as much as the others. */
function snap(m: Shown, size: number) {
  const el = document.createElement('img')
  const shape = Math.sqrt(Math.min(1.8, Math.max(0.56, (m.w || 4) / (m.h || 3))))
  el.className = 'map-snap'
  el.alt = ''
  el.draggable = false
  el.dataset.media = m.id
  el.style.cssText = `width:${Math.round(size * shape)}px;height:${Math.round(size / shape)}px;--turn:${pick([-10, -6, 6, 10], m.id, 3)}deg`
  const entry = mediaOf(m.id), known = entry && cachedMediaSrc(entry, 400)
  if (known) el.src = known
  else if (entry) void mediaSrc(entry, 400).then((src) => src && (el.src = src))
  return el
}

/** How large the faces in a row are: alone, several, and where there are only signs. */
const FACE = 38, FACES = 32, SIGNS = 24
const onlySigns = (shown: One[]) => shown.every((x) => x.sign)

/** A row: up to three, the number of all, a name below. Only those in `marked` are, never the row as a whole: somebody who is not among the three is not seen here. */
function rowEl(doc: Y.Doc, shown: One[], count: number, label: string, marked: One[]) {
  const el = document.createElement('button'), small = onlySigns(shown)
  el.className = 'map-pin' + (small ? ' is-small' : '')
  const faces = document.createElement('span')
  faces.className = 'map-faces'
  const grow = document.createElement('span')
  grow.className = 'map-grow'
  shown.forEach((x, i) => {
    const a = face(doc, x, small ? SIGNS : count === 1 ? FACE : FACES)
    a.style.zIndex = String(10 - i)
    a.classList.toggle('is-selected', marked.includes(x))
    if (!x.l && !small) a.style.boxShadow = '0 0 0 2.5px #fff, 0 2px 6px rgba(0,0,0,.35)'
    if (i) {
      // like on a stack, but next to each other; photos are turned already
      const { y, turn, size, opacity } = lyingUnder(shown[0].id, i - 1)
      a.style.translate = `0 ${(y * 100).toFixed(1)}%`
      a.style.scale = size.toFixed(3)
      if (x.k !== 'photo') a.style.rotate = `${turn.toFixed(1)}deg`
      if (!marked.includes(x)) a.style.opacity = String(opacity)
    }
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

// ---- signs drawn by the map

/** The side of a sign with its edge, the room around it, and how far the next one at the same spot is. */
const SIZE = 22, EDGE = 1.6, PAD = 5, STEP = 14
/** So many px beside a sign still count as it: fingers are wider than a mouse. */
const NEAR = matchMedia('(pointer: coarse)').matches ? 14 : 5
/** So far a finger may slip and it is still a tap, in px. */
const SLIP = 10
const TEXT = 12

/** One or more signs side by side, the first on top, the others lying a bit askew behind it. `ring`: chosen. */
function signsCanvas(signs: Sign[], dark: boolean, rough: boolean, ring: boolean, then?: () => void) {
  const full = SIZE + 2 * PAD, width = full + STEP * (signs.length - 1), { el, c, ratio } = canvasOf(width, full)
  // nothing that is not in the name of the image (signLayer): signs that look the same share one
  const seed = signs.map((s) => s.mark || s.initials || '').join('|')
  for (let i = signs.length - 1; i >= 0; i--) {
    const s = signs[i], under = i ? lyingUnder(seed, i - 1) : undefined
    // drawn by itself first: what shines through is the whole sign, not each of its layers
    const own = canvasOf(full, full), o = own.c, mid = full / 2
    if (ring) {
      o.fillStyle = '#007aff'
      o.beginPath()
      if (s.org) o.roundRect(mid - SIZE / 2 - 2.5, mid - SIZE / 2 - 2.5, SIZE + 5, SIZE + 5, SIZE * 0.26 + 2.5)
      else o.arc(mid, mid, SIZE / 2 + 2.5, 0, Math.PI * 2)
      o.fill()
    }
    o.shadowColor = dark ? 'rgba(0,0,0,.5)' : 'rgba(0,0,0,.35)'
    o.shadowBlur = 2.5 * ratio
    o.shadowOffsetY = 0.7 * ratio
    drawSign(o, s, mid, mid, SIZE, { dark, rim: EDGE, tint: true, rough }, pictureOf(s, then))
    c.save()
    c.translate(mid + STEP * i, mid + (under ? under.y * SIZE : 0))
    if (under) {
      c.rotate((under.turn * Math.PI) / 180)
      c.scale(under.size, under.size)
      if (!ring) c.globalAlpha = under.opacity
    }
    c.drawImage(own.el, -mid, -mid, full, full)
    c.restore()
  }
  return { el, c, ratio }
}

/** The side of a dot with its edge: alone, and where it stands for several. */
const DOT = 10, DOTS = 13
const dotSize = (s: Spot) => (s.around ? DOTS : DOT)
/** Without a colour: a grey that stands out from houses and streets. */
const GREY = { light: '#4b5058', dark: '#d6d9df' }
function dotCanvas(s: Spot, dark: boolean, ring: boolean) {
  const size = dotSize(s), full = size + 2 * PAD, { el, c, ratio } = canvasOf(full, full), { mark } = s.signs[0], shades = shadesOf(mark, dark)
  const disc = (r: number, color: string) => {
    c.fillStyle = color
    c.beginPath()
    c.arc(full / 2, full / 2, r, 0, Math.PI * 2)
    c.fill()
  }
  if (ring) disc(size / 2 + 2.5, '#007aff')
  c.save()
  c.shadowColor = dark ? 'rgba(0,0,0,.5)' : 'rgba(0,0,0,.35)'
  c.shadowBlur = 2 * ratio
  disc(size / 2, shades.rim)
  c.restore()
  disc(size / 2 - 1.4, readMark(mark).color ? shades.bottom : dark ? GREY.dark : GREY.light)
  return { el, c, ratio }
}
const canvasFor = (s: Spot, dark: boolean, ring: boolean) => (s.dot ? dotCanvas(s, dark, ring) : signsCanvas(s.signs, dark, s.rough, ring))

/** How large the signs are at a zoom. */
const SCALES = [[4, 0.8], [11, 0.9], [15, 1]]
function scaleAt(zoom: number) {
  const next = SCALES.findIndex(([z]) => z > zoom)
  if (next < 1) return SCALES[next < 0 ? SCALES.length - 1 : 0][1]
  const a = SCALES[next - 1], b = SCALES[next]
  return a[1] + ((b[1] - a[1]) * (zoom - a[0])) / (b[0] - a[0])
}
const PAST = 0.55

/** Something names may not cover, around a spot or below it (`gap`: from how far). */
type Block = { at: LngLat; w: number; h: number; where?: 'above' | 'below' }
const BLOCKS = 'place-blocks'

/** Organisations and places that stand alone. */
function signLayer(map: MLMap, onOpen: (key: string) => void) {
  const nothing: FeatureCollection = { type: 'FeatureCollection', features: [] }
  map.addSource(LAYER, { type: 'geojson', promoteId: 'key', data: nothing })
  map.addSource(BLOCKS, { type: 'geojson', data: nothing })
  map.addLayer({
    id: LAYER,
    type: 'symbol',
    source: LAYER,
    layout: {
      'icon-image': ['get', 'icon'],
      'icon-size': ['interpolate', ['linear'], ['zoom'], ...SCALES.flat()] as unknown as ExpressionSpecification,
      'icon-padding': 0,
      // what would overlap is in a group already
      'icon-overlap': 'always',
      'symbol-sort-key': ['case', ['get', 'dot'], -1, ['get', 'past'], 1, 0],
      // always to the right, or not at all where something is in its way
      'text-field': ['get', 'name'],
      'text-font': FONT_BOLD,
      'text-size': TEXT,
      'text-line-height': 1.1,
      'text-max-width': 10,
      'text-anchor': 'left',
      'text-justify': 'left',
      'text-offset': ['match', ['get', 'n'], 1, ['literal', nameFrom(1)], 2, ['literal', nameFrom(2)], ['literal', nameFrom(3)]],
      'text-optional': true,
      'text-padding': 1,
    },
    paint: {
      'text-color': ['to-color', ['get', 'ink']],
      'text-halo-color': ['to-color', ['get', 'halo']],
      'text-halo-width': 1.4,
      'text-opacity': ['case', ['get', 'past'], PAST + 0.15, 1],
      'icon-opacity': ['case', ['boolean', ['feature-state', 'lifted'], false], 0, ['get', 'past'], PAST, 1],
    },
  })
  // where signs, people and photos are: invisible, but what lies above is placed first, so every name keeps clear of it
  map.addLayer({
    id: BLOCKS,
    type: 'symbol',
    source: BLOCKS,
    layout: { 'icon-image': ['get', 'icon'], 'icon-anchor': ['get', 'anchor'] as unknown as ExpressionSpecification, 'icon-overlap': 'always', 'icon-padding': 0 },
  })
  let shown: Spot[] = [], raf = 0
  const drawLater = () => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(draw)
  }
  const image = (spot: Spot, dark: boolean, ring: boolean) => {
    const { signs, rough, dot } = spot
    // one whose picture is still on its way is another one than with it
    const name = dot ? `dot:${dark ? 'd' : 'l'}${ring ? 'o' : ''}${dotSize(spot)}${readMark(signs[0].mark).color}` : `sign:${dark ? 'd' : 'l'}${rough ? '~' : ''}${ring ? 'o' : ''}:${signs.map((s) => `${s.org ? 'o' : 'p'}${s.mark}/${pictureOf(s, drawLater) ? pictureKey(s) : s.mark ? '' : (s.initials ?? '')}`).join('|')}`
    if (!map.hasImage(name)) {
      const { el, c, ratio } = canvasFor(spot, dark, ring)
      map.addImage(name, c.getImageData(0, 0, el.width, el.height), { pixelRatio: ratio })
    }
    return name
  }
  /** Where a sign is now (in px), also while the map has not drawn it yet; nothing behind the globe. */
  const seen = (s: Spot) => {
    const p = map.project(s.at)
    // one behind it would be found in front, at another spot
    return map.getZoom() < 6 && map.unproject(p).distanceTo(maplibregl.LngLat.convert(s.at)) > 300_000 ? undefined : p
  }
  /** The sign or name at a point of the map (in px), or the nearest one so close that it was meant. */
  const at = (x: number, y: number) => {
    const scale = scaleAt(map.getZoom())
    let near: Spot | undefined, best = Infinity
    for (const s of shown) {
      const p = seen(s)
      if (!p) continue
      const dx = Math.max(0, Math.abs(p.x - x) - (STEP * (s.signs.length - 1)) / 2), dy = Math.abs(p.y - y), far = Math.hypot(dx, dy)
      if (Math.max(dx, dy) <= ((s.dot ? dotSize(s) : SIZE) * scale) / 2 + NEAR && far < best) [near, best] = [s, far]
    }
    if (near) return near
    const key = map.queryRenderedFeatures([x, y], { layers: [LAYER] })[0]?.properties.key as string | undefined
    return shown.find((s) => s.key === key)
  }
  const onClick = (e: { point: { x: number; y: number }; defaultPrevented?: boolean; originalEvent: MouseEvent }) => {
    // not one on somebody or a photo, which lie above
    if (e.defaultPrevented || !(e.originalEvent.target as Element).classList.contains('maplibregl-canvas')) return
    const s = at(e.point.x, e.point.y)
    if (s) onOpen(s.key)
  }
  map.on('click', onClick)
  /**
   * A finger opens by itself, without waiting for the click: holding a sign puts a picture of it on the page (`hold`), and an
   * iPhone sends no click when a tap makes something new appear that could be clicked.
   */
  const canvas = map.getCanvas(), touches = new AbortController()
  let tap: { x: number; y: number } | undefined
  canvas.addEventListener('touchstart', (e) => {
    const t = e.touches[0]
    tap = e.touches.length === 1 && !canvas.closest('.is-placing') ? { x: t.clientX, y: t.clientY } : undefined
  }, { passive: true, signal: touches.signal })
  canvas.addEventListener('touchmove', (e) => {
    const t = e.touches[0]
    if (tap && Math.hypot(t.clientX - tap.x, t.clientY - tap.y) > SLIP) tap = undefined
  }, { passive: true, signal: touches.signal })
  canvas.addEventListener('touchcancel', () => (tap = undefined), { signal: touches.signal })
  canvas.addEventListener('touchend', (e) => {
    const from = tap, box = canvas.getBoundingClientRect()
    tap = undefined
    // a long press has opened the menu
    if (!from || e.defaultPrevented || personMenuBusy()) return
    const s = at(from.x - box.left, from.y - box.top)
    if (!s) return
    // no click as well: it would hit what has just opened
    e.preventDefault()
    onOpen(s.key)
  }, { passive: false, signal: touches.signal })

  /**
   * The one under the mouse grows a little, like the people: the map can't move single icons
   * smoothly, so a picture of it stands in its place meanwhile.
   */
  let lifted: { key: string; look: string; marker: maplibregl.Marker; grow: HTMLElement } | null = null
  let ringed = new Set<string>()
  const look = (s: Spot) => JSON.stringify([s.at, s.signs, s.past, s.rough, s.dot, !!s.around, ringed.has(s.key)])
  const drop = () => {
    if (!lifted) return
    map.setFeatureState({ source: LAYER, id: lifted.key }, { lifted: false })
    lifted.marker.remove()
    lifted = null
  }
  /** `grows`: as the mouse makes it; what is held only needs the picture. */
  const lift = (key: string, grows = true) => {
    if (lifted?.key === key) return void (grows && lifted.grow.classList.add('is-on'))
    drop()
    const s = shown.find((x) => x.key === key)
    if (!s) return
    const { el: c, ratio } = canvasFor(s, isDark(), ringed.has(key)), size = scaleAt(map.getZoom()) / ratio
    c.style.cssText = `display:block;width:${c.width * size}px;height:${c.height * size}px;opacity:${s.past ? PAST : 1}`
    const el = document.createElement('div'), grow = document.createElement('span')
    el.className = 'map-lifted'
    grow.className = 'map-grow'
    grow.appendChild(c)
    el.appendChild(grow)
    lifted = { key, look: look(s), grow, marker: new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(s.at).addTo(map) }
    map.setFeatureState({ source: LAYER, id: key }, { lifted: true })
    if (!grows) return
    void grow.offsetWidth // it starts small
    grow.classList.add('is-on')
    grow.addEventListener('transitionend', () => lifted?.grow === grow && !grow.classList.contains('is-on') && drop())
  }
  map.on('mousemove', LAYER, (e) => {
    map.getCanvas().style.cursor = 'pointer'
    const key = e.features?.[0]?.properties.key as string | undefined
    // a dot says nowhere else what it is
    map.getCanvas().title = shown.find((s) => s.key === key && s.dot)?.name ?? ''
    if (key && !map.isZooming()) lift(key)
  })
  map.on('mouseleave', LAYER, () => {
    map.getCanvas().style.cursor = ''
    map.getCanvas().title = ''
    if (!lifted) return
    // without the movement nothing would say that it ended
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) drop()
    else lifted.grow.classList.remove('is-on')
  })
  // its size would be another one
  map.on('zoomstart', drop)

  const draw = () => {
    const dark = isDark(), halo = (dark ? DARK_COLORS : COLORS).halo
    ;(map.getSource(LAYER) as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: shown.map((s) => ({
        type: 'Feature',
        properties: { key: s.key, name: s.dot ? '' : s.name, dot: !!s.dot, past: s.past, n: Math.max(1, s.signs.length), icon: image(s, dark, ringed.has(s.key)), ink: shadesOf(s.signs[0]?.mark ?? '', dark).text, halo },
        geometry: { type: 'Point', coordinates: s.at },
      })),
    })
  }
  const offDark = onDarkChange(() => {
    drop()
    draw()
  })
  let blocked = ''
  return {
    /** `rings`: the keys of the chosen ones. */
    set(spots: Spot[], rings: Set<string>) {
      if (spots.length === shown.length && spots.every((s, i) => s === shown[i]) && rings.size === ringed.size && [...rings].every((k) => ringed.has(k))) return
      ringed = rings
      // it stays while only others changed
      if (lifted && !spots.some((s) => s.key === lifted!.key && look(s) === lifted!.look)) drop()
      shown = spots
      draw()
    },
    /** What else names have to keep clear of. */
    keepClear(others: Block[]) {
      const all = [...shown.map((s): Block => (s.dot ? { at: s.at, w: dotSize(s), h: dotSize(s) } : { at: s.at, w: SIZE + STEP * (s.signs.length - 1), h: SIZE })), ...others]
      const now = JSON.stringify(all)
      if (now === blocked) return
      blocked = now
      const even = (n: number) => Math.max(4, Math.round(n / 4) * 4)
      ;(map.getSource(BLOCKS) as GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: all.map(({ at, w, h, where }) => {
          const [x, y] = [even(w), even(h)], icon = `block:${x}x${y}`
          if (!map.hasImage(icon)) map.addImage(icon, { width: x, height: y, data: new Uint8Array(x * y * 4) })
          return { type: 'Feature', properties: { icon, anchor: where === 'above' ? 'bottom' : where === 'below' ? 'top' : 'center' }, geometry: { type: 'Point', coordinates: at } }
        }),
      })
    },
    at,
    /** The picture of the one at a point, in its place, while it is held (lift.ts). */
    hold(x: number, y: number) {
      const s = at(x, y)
      if (!s) return
      lift(s.key, false)
      const el = lifted?.grow
      return el && { el, done: () => lifted?.grow === el && drop() }
    },
    /** The icons in a rectangle of the map (in px). */
    within: ([x0, y0]: [number, number], [x1, y1]: [number, number]) =>
      shown.filter((s) => {
        const p = seen(s)
        return p && p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1
      }),
    stop() {
      cancelAnimationFrame(raf)
      map.off('click', onClick)
      touches.abort()
      drop()
      offDark()
    },
  }
}
/** Where the name beside `n` signs begins, in em. */
const nameFrom = (n: number) => [(SIZE / 2 + (STEP * (n - 1)) / 2 + 3) / TEXT, 0]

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
  photos?: (list: Shown[], el: HTMLElement) => void
}
type Leaf = { i: number }
/** Things that are shown as one, by their place in the list. */
type Together = { at: LngLat; inside: number[] }
/** Asked for at every whole and half zoom: between two whole ones things come apart by as much as they overlap. */
type Index = { whole: Supercluster<Leaf>; half: Supercluster<Leaf> }
const STEPS = 0.5
/** More that are open at once are only ringed. */
const NEEDLES = 12
/** By what it is, not by its place in the list: else every new photo would build all markers anew. */
const keyOf = (x: MapItem) => `${x.k}:${x.k === 'photo' ? x.m.id : x.k === 'sheet' ? x.l.m.id : x.k === 'people' ? x.p.key : x.s.key}`

/** Marks a stack for the context menu: the circle it is in, and how much is there. */
function stack(el: HTMLElement, items: MapItem[]) {
  el.dataset.area = areaId(areaAround(items.map((x) => x.at)))
  el.dataset.photos = String(items.filter((x) => x.k === 'photo' || x.k === 'sheet').length)
}

/** The zoom things are grouped for. */
const stepOf = (zoom: number) => Math.min(LAST_ZOOM, Math.floor(zoom / STEPS) * STEPS)

export function mapThings(map: MLMap, doc: Y.Doc, on: Handlers) {
  let items: MapItem[] = []
  /** how often others were set */
  let made = 0
  let weights: number[] = []
  /** of one thing: its connections and how often anybody opened it */
  let weight = new Map<string, number>()
  let keys: string[] = []
  /** people, photos and maps; and the signs and dots, which are smaller */
  let index: { large: Index; signs: Index; dots: Index } | null = null
  /** the photos as they were given: newest first */
  let order = new Map<string, number>()
  /** the dots that stand for several, and what a click on one does */
  const manyDots = new Map<string, () => void>()
  const icons = signLayer(map, (key) => {
    const many = manyDots.get(key)
    if (many) return many()
    const it = items.find((x) => x.k === 'spot' && x.s.key === key)
    if (it?.k === 'spot') on.open(it)
  })
  const markers = new Map<string, { m: maplibregl.Marker; sig: string }>()
  /** the open ones */
  const needles = new Map<string, { m: maplibregl.Marker; sig: string }>()

  const weigh = (x: One) => {
    let n = weight.get(x.id)
    if (n === undefined) weight.set(x.id, (n = (x.l ? x.l.m.links.length : x.m ? (x.m.n ?? mediaOf(x.id)?.links.length ?? 0) : linksOf(doc, x.id).length) + viewsTotal(doc, x.id)))
    return n
  }

  const clustersAt = ({ whole, half }: Index, zoom: number) => {
    const of = Number.isInteger(zoom) ? whole : half
    return of.getClusters([-180, -90, 180, 90], zoom).map((f): Together => {
      const p = f.properties as { cluster?: boolean; cluster_id?: number } & Leaf, at = (f.geometry as Point).coordinates as LngLat
      return { at, inside: p.cluster ? of.getLeaves(p.cluster_id!, Infinity).map((l) => (l.properties as Leaf).i) : [p.i] }
    })
  }
  /** What is one at a zoom, all over the world: a sign that would lie under somebody or a photo belongs to them. */
  const togetherAt = (zoom: number) => {
    if (!index) return { groups: [], dots: [] }
    const large = clustersAt(index.large, zoom), out = [...large]
    const px = 512 * 2 ** zoom, on = ([lng, lat]: LngLat) => [((lng + 180) / 360) * px, (0.5 - Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360)) / (2 * Math.PI)) * px]
    const cells = new Map<string, { g: Together; x: number; y: number }[]>(), cell = (x: number, y: number) => `${Math.floor(x / JOIN)}|${Math.floor(y / JOIN)}`
    const put = (g: Together) => {
      const [x, y] = on(g.at), key = cell(x, y)
      cells.set(key, [...(cells.get(key) ?? []), { g, x, y }])
    }
    const nearest = (at: LngLat) => {
      const [x, y] = on(at)
      let near: Together | undefined, best = JOIN
      for (const dx of [-JOIN, 0, JOIN]) for (const dy of [-JOIN, 0, JOIN]) for (const c of cells.get(cell(x + dx, y + dy)) ?? []) {
        const far = Math.hypot(c.x - x, c.y - y)
        if (far < best) [near, best] = [c.g, far]
      }
      return { near, far: best }
    }
    large.forEach(put)
    const single: Together[] = []
    for (const s of clustersAt(index.signs, zoom)) {
      const { near } = nearest(s.at)
      if (near) near.inside.push(...s.inside)
      else single.push(s)
    }
    out.push(...single)
    single.forEach(put)
    // what lies over a dot stands for it, too: closer by it is there
    const dots = clustersAt(index.dots, zoom).filter(({ at }) => {
      const { near, far } = nearest(at)
      return !near || far > (near.inside.length === 1 && items[near.inside[0]].k === 'spot' ? UNDER_SIGN : UNDER)
    })
    return { groups: out, dots }
  }
  /** From which zoom on they are no longer all together; Infinity: never. */
  const partsAt = (inside: number[], from: number, dots = false) => {
    for (let zoom = from + STEPS; zoom <= LAST_ZOOM; zoom += STEPS) {
      const all = new Set(inside)
      if (!(dots && index ? clustersAt(index.dots, zoom) : togetherAt(zoom).groups).some((g) => g.inside.length >= all.size && g.inside.filter((i) => all.has(i)).length === all.size)) return zoom
    }
    return Infinity
  }

  /** Asked for again with every move. */
  let cached: { zoom: number; groups: Together[]; dots: Spot[] } | null = null
  const groupsAt = (zoom: number) => {
    if (cached?.zoom !== zoom) {
      const { groups, dots } = togetherAt(zoom)
      manyDots.clear()
      cached = { zoom, groups, dots: dots.map(({ at, inside }) => (inside.length === 1 ? spotAt(inside[0]) : dotOf(at, inside, zoom))) }
    }
    return cached
  }
  const spotAt = (i: number) => (items[i] as { s: Spot }).s
  /** One dot for several, in their colour if it is the same. */
  const dotOf = (at: LngLat, inside: number[], zoom: number): Spot => {
    const all = inside.map(spotAt), around = all.map((s) => s.at), colors = new Set(all.map((s) => readMark(s.signs[0].mark).color))
    const key = `dots:${all.map((s) => s.key).sort()[0]}`
    manyDots.set(key, () => closer(at, inside, around, zoom, true) || on.list(inside.map((i) => items[i]), areaAround(around)))
    return { ...all[0], key, at, around, place: undefined, town: undefined, ids: [...new Set(all.flatMap(picksOfSpot))], signs: colors.size === 1 ? all[0].signs : [{ org: false, mark: '' }], name: all.length > 3 ? `${all[0].name} +${all.length - 1}` : all.map((s) => s.name).join(', '), selected: false, ringed: all.some((s) => s.ringed) }
  }
  /** Goes as close as it takes to part them; false: they are close together already. */
  const closer = (at: LngLat, inside: number[], spots: LngLat[], zoom: number, dots = false) => {
    const z = areaAround(spots).m > CLOSE ? partsAt(inside, zoom, dots) : Infinity
    if (z > LAST_ZOOM) return false
    map.easeTo({ center: at, zoom: Math.min(z + 0.3, map.getMaxZoom()), duration: 700 })
    return true
  }

  const sync = () => {
    const zoom = stepOf(map.getZoom()), dark = isDark()
    const { key: openKey, ids } = on.marked(), chosen = setOf(ids)
    const isOpen = (x: MapItem) => x.k === 'spot' && x.s.selected
    // the open ones are needles, also where they would be in a group
    const pinned = items.filter(isOpen), pin = pinned.length <= NEEDLES
    const together = groupsAt(zoom)
    const groups = together.groups.flatMap(({ at, inside }) => {
      const left = pin && pinned.length ? inside.filter((i) => !isOpen(items[i])) : inside
      if (!left.length) return []
      // the same marker stays while the one that matters most is in it
      const lead = left.reduce((a, b) => (weights[b] > weights[a] ? b : a))
      return [{ at: left.length === 1 ? items[left[0]].at : at, inside: left, items: left.map((i) => items[i]), key: keys[lead] }]
    })
    const alone = groups.flatMap((g) => (g.items.length === 1 && g.items[0].k === 'spot' ? [g.items[0].s] : []))
    // a dot that is open is a needle, whatever others are there
    alone.push(...together.dots.filter((s) => !pin || !s.selected))
    icons.set(alone, new Set(alone.filter((s) => s.selected || s.ringed || allPicked(ids, picksOfSpot(s))).map((s) => s.key)))
    const blocks: Block[] = []

    // some air around, so little is missing while the map moves
    const b = map.getBounds(), dx = (b.getEast() - b.getWest()) * 0.3, dy = (b.getNorth() - b.getSouth()) * 0.3
    const near = ([x, y]: LngLat) => zoom < 4 || (x > b.getWest() - dx && x < b.getEast() + dx && y > b.getSouth() - dy && y < b.getNorth() + dy)
    const seen = new Set<string>()
    for (const g of groups) {
      const [first] = g.items, alone = g.items.length === 1
      if ((alone && first.k === 'spot') || !near(g.at)) continue
      seen.add(g.key)
      const photos = g.items.every((x) => x.k === 'photo') ? g.items.map((x) => (x as { m: Shown }).m) : null
      const go = (el: HTMLElement) => {
        if (photos?.length === 1) return showPhoto(photos[0].id, { from: el, list: [photos[0].id] })
        const spots = g.items.map((x) => x.at)
        if (closer(g.at, g.inside, spots, zoom)) return
        if (photos && on.photos) return on.photos(photos, el)
        on.list(g.items, areaAround(spots))
      }
      // a click may come after others were set and before they are drawn: what it means is known by the ones that are in it
      const set = g.items.length > 1 ? `${made}/${g.inside.reduce((n, i) => (n * 31 + i + 1) | 0, 7)}` : ''
      const picks = [...new Set(g.items.flatMap(picksOfItem))]
      let sig: string, make: () => HTMLElement
      if (alone && first.k === 'sheet') {
        const { l } = first, isChosen = allPicked(ids, picks)
        sig = `${l.key}|${isChosen}`
        make = () => {
          const el = foldEl(l, (el) => on.sheet?.(l, el))
          el.classList.toggle('is-selected', isChosen)
          return el
        }
        blocks.push({ at: g.at, w: 40, h: 40 })
      } else if (photos) {
        blocks.push({ at: g.at, w: 68, h: 64 })
        photos.sort((a, b) => order.get(a.id)! - order.get(b.id)!)
        // those below look out on all sides: marked, they would look like the whole stack, so they only are together with it
        const whole = allPicked(ids, picks), isChosen = (m: Shown) => whole || (m === photos[0] && chosen.has(filePick(m.id)))
        sig = `${set}|${photos.length}|${photos.slice(0, 3).map((m) => `${lookOf(m)}${isChosen(m)}`).join()}`
        make = () => {
          const el = printsEl(photos, photos.length, go, undefined, isChosen)
          if (!alone) stack(el, g.items)
          return el
        }
      } else {
        const ones = onesOf(doc, g.items)
        const shown = ones.map((x) => ({ x, n: weigh(x) })).sort((a, b) => b.n - a.n).slice(0, 3).map(({ x }) => x)
        const places = g.items.flatMap((x) => (x.k === 'people' ? [x.p] : []))
        const opened = openIn(g.items, openKey), marked = shown.filter((x) => chosen.has(pickOfOne(x)) || opened.has(x.id))
        const label = zoom < 9 ? '' : ones.length === 1 ? ones[0].name() : places.length === 1 && (alone || zoom === LAST_ZOOM) ? places[0].name : ''
        sig = `${set}|${ones.length}|${shown.map((x) => `${x.id}${x.name()}${x.l ? x.l.key : x.k === 'photo' ? lookOf(x.m!) : ''}`).join()}|${label}|${marked.map((x) => x.id).join()}|${shown.some((x) => x.sign) ? `${dark}${shown.map((x) => x.sign && `${x.sign.mark}${pictureKey(x.sign)}`).join()}` : ''}`
        const side = onlySigns(shown) ? SIGNS : ones.length === 1 ? FACE : FACES
        blocks.push({ at: g.at, w: side + (shown.length - 1) * (side - 14) + (ones.length > 1 ? 14 : 0), h: side + 4 })
        if (label) blocks.push({ at: g.at, w: Math.min(140, label.length * 6.5), h: side / 2 + 18, where: 'below' })
        make = () => {
          const el = rowEl(doc, shown, ones.length, label, marked)
          el.title = ones.slice(0, 12).map((x) => x.name()).join(', ') + (ones.length > 12 ? ' …' : '') + (alone && places[0] ? ` – ${places[0].name}` : '')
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
      const el = make()
      holdPicks(el, picks)
      markers.set(g.key, { m: new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(g.at).addTo(map), sig })
    }
    for (const [key, { m }] of markers)
      if (!seen.has(key)) {
        m.remove()
        markers.delete(key)
      }

    const open = new Set<string>()
    for (const x of pin ? pinned : []) {
      if (x.k !== 'spot') continue
      const { s } = x, sign = s.signs[0] ?? { org: false, mark: '' }, picks = picksOfSpot(s)
      const sig = JSON.stringify([sign, s.name, dark]), known = needles.get(s.key)
      open.add(s.key)
      blocks.push({ at: s.at, w: NEEDLE, h: NEEDLE_HEIGHT, where: 'above' }, { at: s.at, w: Math.min(180, s.name.length * 7.5), h: s.name.length > 24 ? 44 : 28, where: 'below' })
      if (known?.sig === sig) {
        known.m.setLngLat(s.at)
        continue
      }
      const el = needleEl(sign, dark, { name: s.name, tag: 'button' })
      // stuck in anew, not only drawn anew
      if (known) known.m.remove()
      else el.classList.add('is-new')
      el.title = s.name
      el.dataset.people = s.ids.join(',')
      el.addEventListener('click', (e) => {
        e.stopPropagation()
        on.open(x)
      })
      holdPicks(el, picks)
      needles.set(s.key, { m: new maplibregl.Marker({ element: el, anchor: 'center', subpixelPositioning: true }).setLngLat(s.at).addTo(map), sig })
    }
    for (const [key, { m }] of needles)
      if (!open.has(key)) {
        needles.delete(key)
        // it goes down into its spot, where the small sign is again
        m.getElement().classList.add('is-leaving')
        setTimeout(() => m.remove(), 170)
      }
    icons.keepClear(blocks)
  }

  let raf = 0
  const later = () => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(sync)
  }
  // while zooming: as soon as they would be grouped differently
  const onZoom = () => cached && stepOf(map.getZoom()) !== cached.zoom && later()
  const onEnd = (e: object) => goesOn(e) || later()
  map.on('moveend', onEnd)
  map.on('zoom', onZoom)
  const offDark = onDarkChange(later)
  return {
    set(next: MapItem[]) {
      items = next
      keys = items.map(keyOf)
      made++
      weight = new Map()
      weights = items.map((it) => (it.k === 'spot' && it.s.dot) ? 0 : Math.max(0, ...onesOf(doc, [it]).map(weigh)))
      order = new Map(items.flatMap((it, i) => (it.k === 'photo' ? [[it.m.id, i] as const] : [])))
      const sortOf = (x: MapItem) => (x.k !== 'spot' ? 'large' : x.s.dot ? 'dots' : 'signs')
      const load = (sort: 'large' | 'signs' | 'dots', radius: number) => {
        const points = items.flatMap((x, i) => (sortOf(x) === sort ? [{ type: 'Feature' as const, properties: { i }, geometry: { type: 'Point' as const, coordinates: x.at } }] : []))
        return new Supercluster<Leaf>({ radius, extent: 512, maxZoom: LAST_ZOOM }).load(points)
      }
      // half a zoom closer everything is √2 further apart
      const both = (sort: 'signs' | 'dots', radius: number): Index => ({ whole: load(sort, radius), half: load(sort, radius / Math.SQRT2) })
      const large = load('large', RADIUS)
      index = { large: { whole: large, half: large }, signs: both('signs', SIGNS_RADIUS), dots: both('dots', DOTS_RADIUS) }
      cached = null
      later()
    },
    iconAt: icons.at,
    hold: icons.hold,
    iconsIn: icons.within,
    /** something else is open or chosen */
    refresh: later,
    stop() {
      cancelAnimationFrame(raf)
      icons.stop()
      offDark()
      for (const { m } of [...markers.values(), ...needles.values()]) m.remove()
      markers.clear()
    },
  }
}
