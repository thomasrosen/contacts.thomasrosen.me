import type * as Y from 'yjs'
import { closest, eventAddress } from './eventArea'
import { eventOf, type EventInfo } from './events'
import type { Filter } from './filter'
import type { LngLat } from './geoData'
import { addressSpot } from './geoPeople'
import { journeyOf } from './journey'
import { EVENT_MARK } from './mark'
import { getThing, isDeleted, kindOf, propsOf } from './ops'
import { KIND, type YProp } from './schema'
import { addressMark } from './sign'

/** Somewhere an event took place. `e`: the one part of it that did so there; without it the place stands for itself. */
export type EventSpot = { key: string; at: LngLat; mark: string; name: string; rough: boolean; e?: EventInfo; /** its address */ prop: YProp; /** whose address that is */ of: string }

/** The event whose places alone the map shows. */
export const placesAsked = (f: Filter) => f.tokens.find((t) => t.k === 'thing' && t.role === 'at')?.id

/**
 * What the small map of an event shows, for the big one: where it was, its parts, and where people
 * went meanwhile; its photos come from the filter. `seen`: all of it, photos too, and how close to look.
 */
export function eventSpots(doc: Y.Doc, id: string): { spots: EventSpot[]; seen: { at: LngLat; zoom: number }[] } {
  const t = getThing(doc, id)
  if (!t || kindOf(t) !== KIND.event || isDeleted(t)) return { spots: [], seen: [] }
  const journey = journeyOf(doc, eventOf(id, t)), items = journey.chapters.flatMap((c) => c.items)
  const seen = items.flatMap((x) => (x.spot ? [{ at: x.spot, zoom: x.zoom ?? closest('house') }] : []))
  const all: EventSpot[] = items.flatMap((x): EventSpot[] => {
    if (!x.spot || x.k === 'photo') return []
    const prop = x.k === 'visit' ? x.prop : propsOf(x.e.t, 'adr')[0][1]
    return [x.k === 'visit' ? { key: x.key, at: x.spot, mark: addressMark(doc, prop), name: x.name, rough: false, prop, of: x.who[0] } : { key: x.key, at: x.spot, mark: EVENT_MARK, name: x.e.title, rough: false, e: x.e, prop, of: x.key }]
  })
  // of a whole town or country only what happened in it, if anything did
  const adr = eventAddress(doc, eventOf(id, t)), home = adr && (journey.area?.km || !seen.length) ? addressSpot(doc, adr) : null
  if (adr && home && home !== 'unknown') {
    all.unshift({ key: id, at: home.at, mark: addressMark(doc, adr), name: home.name, rough: home.rough, prop: adr, of: id })
    seen.push({ at: home.at, zoom: journey.sight?.zoom ?? closest(home.kind) })
  }
  const spots = new Map<string, EventSpot>()
  for (const s of all) {
    const cell = s.at.map((x) => x.toFixed(5)).join(), there = spots.get(cell)
    if (!there) spots.set(cell, s)
    // several at one place: the place, which lists them
    else if (there.e) {
      const spot = addressSpot(doc, there.prop)
      spots.set(cell, { ...there, e: undefined, mark: addressMark(doc, there.prop), name: (spot && spot !== 'unknown' && spot.name) || there.name })
    }
  }
  return { spots: [...spots.values()], seen }
}
