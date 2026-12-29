import type * as Y from 'yjs'
import { endOf, eventPeople, eventsAbove, liveEvents, mainEventOf, splitWhen, type EventInfo } from './events'
import type { LngLat } from './geoData'
import type { PilesOf } from './mediaFar'
import { mergedIds, propsOf } from './ops'
import { parseDateParts } from './period'
import type { Span } from './piles'
import { guideLabels, livePlaces, orgCategories, whereIs, type LabelFor } from './places'
import type { YProp } from './schema'

/*
 * The time an event covers and what counts as near it: the part of eventArea.ts that also runs on the
 * server, which has no map.
 */

const HOUR = 3600_000

export type Box = [west: number, south: number, east: number, north: number]
export type Area = { center: LngLat; box: Box; /** a circle around the centre; else the box counts */ km?: number }

/** Kilometres around a house or a street. */
export const AROUND_SPOT = 5

const KM = 111.32
export function kmBetween([x, y]: LngLat, [a, b]: LngLat) {
  const dx = (x - a) * Math.cos(((y + b) / 2) * (Math.PI / 180))
  return Math.hypot(dx, y - b) * KM
}
export const widen = ([w, s, e, n]: Box, km: number): Box => {
  const dy = km / KM, dx = dy / Math.max(0.1, Math.cos((((s + n) / 2) * Math.PI) / 180))
  return [w - dx, s - dy, e + dx, n + dy]
}
export const around = (center: LngLat, km: number): Area => ({ center, km, box: widen([...center, ...center], km) })

/** The address of an event, else that of the one it is a part of. */
export const eventAddress = (doc: Y.Doc, e: EventInfo): YProp | undefined => [e, ...eventsAbove(doc, e)].map((x) => propsOf(x.t, 'adr')[0]?.[1]).find(Boolean)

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

/** Where it takes place, if somebody set the exact spot. */
export function spotArea(doc: Y.Doc, e: EventInfo): Area | undefined {
  const prop = eventAddress(doc, e), geo = prop && whereIs(doc, prop).geo
  return geo && around(geo, Number(prop.get('radius')) || AROUND_SPOT)
}
/**
 * All events, as far as they say which photos belong together (piles.ts). One that only names a day, without
 * a place and without anybody ("Bins"), says nothing about what was photographed on it. `areaOf`: devices
 * know more places (eventArea.ts) than the server, which only has the spots somebody set.
 */
export function eventSpans(doc: Y.Doc, areaOf = spotArea): Span[] {
  return liveEvents(doc).map((e) => {
    const above = mainEventOf(doc, e)?.id, time = eventTime(e), area = areaOf(doc, e), { date, time: clock } = splitWhen(e.start)
    const says = area || clock || (e.end && splitWhen(e.end).date !== date) || (['host', 'guest'] as const).some((role) => eventPeople(doc, e.t, role).length)
    return { id: e.id, ...(above ? { above } : {}), ...(time && (area || time.exact) && says ? { from: time.from, to: time.to, ...(area ? { area } : {}), ...(time.exact ? {} : { rough: true }) } : {}) }
  })
}
/** What a server can't know of the address book when it is asked for stacks (`PilesOf`). */
export function pilesAsk(doc: Y.Doc, areaOf = spotArea): Pick<PilesOf, 'events' | 'labels' | 'now' | 'places'> {
  const all = orgCategories(doc), forUse = (u: LabelFor) => all.filter((c) => c.uses.includes(u)).map((c) => c.id)
  return { events: eventSpans(doc, areaOf), labels: { all: all.map((c) => c.id), media: forUse('media'), file: forUse('file'), guides: [...guideLabels(doc).keys()] }, now: mergedIds(doc), places: livePlaces(doc).flatMap((p): [string, LngLat][] => (p.geo && !p.part ? [[p.id, p.geo]] : [])) }
}
