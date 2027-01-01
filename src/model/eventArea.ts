import type * as Y from 'yjs'
import type { EventInfo } from './events'
import { around, AROUND_SPOT, eventAddress, eventTime, inArea, widen, type Area, type Box } from './eventTime'
import { focusBox, isPoint, POINT_ZOOM, type GeoEntry, type GeoKind, type GeoTarget, type LngLat } from './geoData'
import { nextTarget, placeOf } from './geoPeople'
import { sortTime, takenAt, type Media } from './media'
import { parseGeo, whereIs } from './places'

/*
 * When and where an event is, wide enough to say what belongs to it.
 *
 * Nobody draws an area: it follows from how exact the address of the event is. Only a country
 * („Taiwan“) means all of it, a town the town and what is around it, a house some kilometres
 * around it. `radius` on that address (kilometres) says it otherwise.
 */

/** Kilometres beyond the edge of anything bigger than a street. */
const AROUND_TOWN = 10, AROUND_LAND = 25
export { eventAddress, eventTime, inArea, kmBetween, type Area, type Box } from './eventTime'

export const RADII = [1, 5, 10, 25, 50, 100, 250]

/** What a map shows of a place: all of it, but never closer than `zoom`. */
export type Sight = { box: Box; zoom: number }
/** As close as the map of an event goes: the streets around it are still to be seen. */
const CLOSEST = 16
/** How close one may look at a spot of this kind: the middle of a town is no house. */
export const closest = (kind: GeoKind) => Math.min(CLOSEST, POINT_ZOOM[kind])
const pointSight = (at: LngLat, kind: GeoKind): Sight => ({ box: [...at, ...at], zoom: closest(kind) })
const sightOf = (entry: GeoEntry): Sight => {
  const box = focusBox(entry)
  return isPoint(box) ? pointSight(entry.center, entry.kind) : { box, zoom: CLOSEST }
}

/**
 * Where it takes place. `sight`: the place itself, without what is around it. `target`: what to look up
 * to know it more exactly. `focus`: what the map draws in colour, its house, street or outline.
 */
export function eventArea(doc: Y.Doc, e: EventInfo): { area?: Area; sight?: Sight; target?: GeoTarget; focus?: string } {
  const prop = eventAddress(doc, e)
  if (!prop) return {}
  const { parts, geo, place, own: here } = whereIs(doc, prop), rough = !here && place?.rough, own = Number(prop.get('radius')) || 0
  if (geo) return { area: around(geo, own || AROUND_SPOT), sight: pointSight(geo, rough ? 'area' : 'house') }
  const at = placeOf(parts), target = nextTarget(parts)
  if (!at) return { target }
  const { entry } = at, sight = sightOf(entry), focus = entry.key
  if (own || entry.kind === 'house' || entry.kind === 'street') return { area: around(entry.center, own || AROUND_SPOT), sight, target, focus }
  return { area: { center: entry.center, box: widen(focusBox(entry), entry.kind === 'country' || entry.kind === 'region' ? AROUND_LAND : AROUND_TOWN) }, sight, target, focus }
}

/**
 * Whether a photo belongs to an event: put there by somebody, or taken in its time and area. One
 * without a spot only needs the time, one elsewhere at that time is somebody else's.
 */
export function photoTest(doc: Y.Doc, e: EventInfo): (m: Media) => boolean {
  const time = eventTime(e), { area } = eventArea(doc, e)
  return (m) => {
    if (m.links.some((l) => l.thing === e.id)) return true
    // a year or a month alone doesn't say when
    if (!time || takenAt(m).length < 10) return false
    const at = sortTime(m)
    if (at < time.from || at > time.to) return false
    const spot = m.props.geo ? parseGeo(m.props.geo) : undefined
    return spot && area ? inArea(area, spot) : time.exact
  }
}
