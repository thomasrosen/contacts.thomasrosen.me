import type * as Y from 'yjs'
import { endOf, eventsAbove, splitWhen, type EventInfo } from './events'
import { focusBox, type GeoTarget, type LngLat } from './geoData'
import { placeOf, placeSpot } from './geoPeople'
import { sortTime, takenAt, type Media } from './media'
import { propsOf } from './ops'
import { parseDateParts } from './period'
import { parseGeo, whereIs } from './places'
import type { YProp } from './schema'

/*
 * When and where an event is, wide enough to say what belongs to it.
 *
 * Nobody draws an area: it follows from how exact the address of the event is. Only a country
 * („Taiwan“) means all of it, a town the town and what is around it, a house some kilometres
 * around it. `radius` on that address (kilometres) says it otherwise.
 */

const HOUR = 3600_000

export type Box = [west: number, south: number, east: number, north: number]
export type Area = { center: LngLat; box: Box; /** a circle around the centre; else the box counts */ km?: number }

/** Kilometres around a house or a street, and beyond the edge of anything bigger. */
const AROUND_SPOT = 5, AROUND_TOWN = 10, AROUND_LAND = 25
export const RADII = [1, 5, 10, 25, 50, 100, 250]

const KM = 111.32
export function kmBetween([x, y]: LngLat, [a, b]: LngLat) {
  const dx = (x - a) * Math.cos(((y + b) / 2) * (Math.PI / 180))
  return Math.hypot(dx, y - b) * KM
}
const widen = ([w, s, e, n]: Box, km: number): Box => {
  const dy = km / KM, dx = dy / Math.max(0.1, Math.cos((((s + n) / 2) * Math.PI) / 180))
  return [w - dx, s - dy, e + dx, n + dy]
}
const around = (center: LngLat, km: number): Area => ({ center, km, box: widen([...center, ...center], km) })

/** The address of an event, else that of the one it is a part of. */
export const eventAddress = (doc: Y.Doc, e: EventInfo): YProp | undefined => [e, ...eventsAbove(doc, e)].map((x) => propsOf(x.t, 'adr')[0]?.[1]).find(Boolean)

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

export const inArea = (a: Area, at: LngLat) => (a.km ? kmBetween(a.center, at) <= a.km : at[0] >= a.box[0] && at[0] <= a.box[2] && at[1] >= a.box[1] && at[1] <= a.box[3])

/**
 * The time it covers, with what is around it: an evening from an hour before to well into the night,
 * days until the early morning after the last one. null while not even the month is known.
 */
export function eventTime(e: EventInfo): { from: number; to: number; /** the day it begins is known */ exact: boolean } | null {
  const read = (s: string) => {
    const { date, time } = splitWhen(s), { y, m, d } = parseDateParts(date)
    return y && m ? { y, m: m - 1, d, h: d ? time?.h : undefined, min: time?.min ?? 0 } : null
  }
  const s = read(e.start), n = read(endOf(e)) ?? s
  if (!s || !n) return null
  const timed = s.h !== undefined
  const from = new Date(s.y, s.m, s.d ?? 1, s.h ?? 0, s.min).getTime() - (timed ? HOUR : 0)
  const to = !n.d
    ? new Date(n.y, n.m + 1, 1).getTime()
    : n.h !== undefined
      ? new Date(n.y, n.m, n.d, n.h, n.min).getTime() + (n === s ? 12 : 2) * HOUR
      : new Date(n.y, n.m, n.d + 1).getTime() + 5 * HOUR
  return { from, to, exact: !!s.d }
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
