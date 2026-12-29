import type * as Y from 'yjs'
import type { EventInfo } from './events'
import { around, AROUND_SPOT, eventAddress, eventTime, inArea, widen, type Area } from './eventTime'
import { focusBox, type GeoTarget } from './geoData'
import { placeOf, placeSpot } from './geoPeople'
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

/** Where it takes place. `target`: an address the map does not know yet, or only roughly. */
export function eventArea(doc: Y.Doc, e: EventInfo): { area?: Area; target?: GeoTarget } {
  const prop = eventAddress(doc, e)
  if (!prop) return {}
  const { parts, geo, place } = whereIs(doc, prop), own = Number(prop.get('radius')) || 0
  if (geo) return { area: around(geo, own || AROUND_SPOT) }
  const at = placeOf(parts)
  const target = !at || at.rough ? (placeSpot(place ?? { parts }).target ?? undefined) : undefined
  if (!at) return { target }
  const { entry } = at
  if (own || entry.kind === 'house' || entry.kind === 'street') return { area: around(entry.center, own || AROUND_SPOT), target }
  return { area: { center: entry.center, box: widen(focusBox(entry), entry.kind === 'country' || entry.kind === 'region' ? AROUND_LAND : AROUND_TOWN) }, target }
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
