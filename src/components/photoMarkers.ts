import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl'
import type { Point } from 'geojson'
import type { LngLat } from '@/model/geoData'
import type { Media } from '@/model/media'
import { cachedMediaSrc, mediaSrc } from '@/model/mediaStore'
import { maplibregl } from './mapEngine'
import { showPhoto } from './photo/open'

/*
 * Photos on the big map, as on Thomas's own map (thomasrosen.me/map): little prints with a frame,
 * each a bit turned and of a slightly different size; under the mouse one straightens and grows.
 * Close ones lie on a stack, the newest on top, with their number. A click opens the photo big,
 * out of the print; of a stack all can be paged through.
 */

const SOURCE = 'photos'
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
  const known = cachedMediaSrc(m.id, 400)
  if (known) img.src = known
  else void mediaSrc(m, 400).then((src) => src && (img.src = src))
  return img
}

function markerEl(list: Media[]) {
  const top = list[0]
  const el = document.createElement('div')
  el.className = 'map-photo'
  el.dataset.mediaRoot = ''
  const lift = document.createElement('button')
  lift.className = 'map-photo-lift'
  lift.title = list.length > 1 ? `${list.length} Fotos` : top.props.title || 'Foto öffnen'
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
  if (list.length > 1) {
    const n = document.createElement('span')
    n.className = 'map-count'
    n.textContent = list.length.toLocaleString('de')
    lift.appendChild(n)
  }
  lift.addEventListener('click', (e) => {
    e.stopPropagation()
    showPhoto(top.id, { from: img, list: list.map((m) => m.id) })
  })
  el.appendChild(lift)
  return el
}

export function photoMarkers(map: MLMap) {
  /** newest first; the features only carry the position in this list */
  let shown: Media[] = []
  const markers = new Map<string, { m: maplibregl.Marker; sig: string }>()
  map.addSource(SOURCE, {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
    cluster: true,
    clusterRadius: 52,
    clusterMaxZoom: 17,
    clusterProperties: { at: [['concat', ['accumulated'], ',', ['get', 'at']], ['to-string', ['get', 'at']]] },
  })
  // invisible: only there so the grouped points can be read for the markers
  map.addLayer({ id: SOURCE, type: 'circle', source: SOURCE, paint: { 'circle-radius': 1, 'circle-opacity': 0 } })

  const sync = () => {
    if (!map.getSource(SOURCE)) return
    const seen = new Set<string>()
    for (const f of map.querySourceFeatures(SOURCE)) {
      const numbers = [...new Set(String(f.properties.at).split(',').map(Number))].sort((a, b) => a - b)
      const list = numbers.map((n) => shown[n]).filter(Boolean)
      if (!list.length) continue
      const key = list[0].id
      if (seen.has(key)) continue
      seen.add(key)
      const at = (f.geometry as Point).coordinates as LngLat
      const sig = `${list.length}|${list.slice(0, 3).map((m) => `${m.id}${m.preview}`).join()}`
      const known = markers.get(key)
      if (known?.sig === sig) {
        known.m.setLngLat(at)
        continue
      }
      known?.m.remove()
      markers.set(key, { m: new maplibregl.Marker({ element: markerEl(list), anchor: 'center' }).setLngLat(at).addTo(map), sig })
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
  map.on('moveend', later)
  map.on('zoomend', later)
  map.on('sourcedata', (e) => e.sourceId === SOURCE && e.isSourceLoaded && later())
  return {
    set(photos: { m: Media; at: LngLat }[]) {
      shown = photos.map((p) => p.m)
      ;(map.getSource(SOURCE) as GeoJSONSource).setData({
        type: 'FeatureCollection',
        features: photos.map(({ at }, i) => ({ type: 'Feature', properties: { at: i }, geometry: { type: 'Point', coordinates: at } })),
      })
      later()
    },
    stop() {
      cancelAnimationFrame(raf)
      for (const { m } of markers.values()) m.remove()
      markers.clear()
    },
  }
}
