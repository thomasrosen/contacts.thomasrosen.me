import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl'
import { animate } from 'motion'
import { areaLine, type Area } from '@/model/area'
import type { LngLat } from '@/model/places'

/*
 * The circle that is asked for (model/area.ts) as a dashed line on the big map. With another
 * radius it grows or shrinks to it, and the map moves only when it would not be to be seen.
 */
const ID = 'area-circle'
/** the pink of what is open, as in the family tree */
const PINK = '#ff2d55'
const SECONDS = 0.6
/** Wider than this it goes around too much of the globe to fit it in. */
const HUGE = 3_000_000
type Room = { top: number; bottom: number; left: number; right: number }

export function mapCircle(map: MLMap) {
  let now: Area | null = null, shown = 0
  let moving: ReturnType<typeof animate> | undefined
  const line = (at: LngLat, m: number) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: areaLine({ at, m }) } })
  map.addSource(ID, { type: 'geojson', data: line([0, 0], 0), tolerance: 0 })
  // over the houses, under the names
  map.addLayer({ id: ID, type: 'line', source: ID, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': PINK, 'line-width': 3, 'line-dasharray': [1.6, 2.4], 'line-opacity': 0, 'line-opacity-transition': { duration: 250 } } }, 'house-label')

  const draw = (at: LngLat, m: number) => {
    shown = m
    ;(map.getSource(ID) as GeoJSONSource | undefined)?.setData(line(at, m))
  }
  /** All of it in the free part of the map, and more than a dot. */
  const wellSeen = (area: Area, room: Room) => {
    const { clientWidth: w, clientHeight: h } = map.getContainer(), spots = areaLine(area, 24).map((p) => map.project(p)), xs = spots.map((p) => p.x), ys = spots.map((p) => p.y)
    const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys)
    return l >= room.left && r <= w - room.right && t >= room.top && b <= h - room.bottom && Math.max((r - l) / (w - room.left - room.right), (b - t) / (h - room.top - room.bottom)) > 0.2
  }
  const look = (area: Area, room: Room) => {
    if (area.m > HUGE) return map.easeTo({ center: area.at, zoom: 1.6, offset: [(room.left - room.right) / 2, (room.top - room.bottom) / 2], duration: SECONDS * 1500 })
    if (wellSeen(area, room)) return
    const spots = areaLine(area, 24), xs = spots.map((p) => p[0]), ys = spots.map((p) => p[1])
    map.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], { padding: room, bearing: map.getBearing(), maxZoom: 17, duration: SECONDS * 1500 })
  }
  return {
    set(area: Area | null, room: Room) {
      const before = now
      now = area
      map.setPaintProperty(ID, 'line-opacity', area ? 1 : 0)
      if (!area) return
      const same = before?.at.join() === area.at.join()
      if (same && before?.m === area.m) return
      moving?.stop()
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) draw(area.at, area.m)
      else moving = animate(same ? shown : 0, area.m, { duration: SECONDS, ease: [0.3, 0, 0.1, 1], onUpdate: (m) => draw(area.at, m) })
      // a new one stands where somebody just tapped; only another radius may need more room
      if (same) look(area, room)
    },
    stop: () => moving?.stop(),
  }
}
