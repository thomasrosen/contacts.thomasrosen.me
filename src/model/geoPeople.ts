import type * as Y from 'yjs'
import { hasParts, partsOf } from './address'
import { geoEntry } from './geoCache'
import { PLACE_FACETS, targetOf, targetsOf, type GeoEntry, type GeoTarget } from './geoData'
import { hasPlace } from './geoFetch'
import { getThing, liveThings, propsOf } from './ops'

/** A spot on the map with the people (and organisations) whose addresses are there. */
export type MapPlace = { key: string; entry: GeoEntry; target: GeoTarget; ids: string[] }

/** The most exact place of an address that the map knows (house, street, area, town, country). */
export function placeOf(parts: ReturnType<typeof partsOf>): { target: GeoTarget; entry: GeoEntry } | null {
  for (const facet of PLACE_FACETS) {
    const target = targetOf(facet, parts)
    const entry = target && geoEntry(target.key)
    if (target && entry && !entry.missing) return { target, entry }
  }
  return null
}

/** Everyone of `ids` on the map; a person is shown at every address they have. */
export function peoplePlaces(doc: Y.Doc, ids: Iterable<string>) {
  const places = new Map<string, MapPlace>()
  let unplaced = 0
  for (const id of ids) {
    const t = getThing(doc, id)
    for (const [, prop] of propsOf(t, 'adr')) {
      const parts = partsOf(prop)
      if (!hasParts(parts)) continue
      const at = placeOf(parts)
      if (!at) {
        unplaced++
        continue
      }
      const p = places.get(at.entry.key) ?? { key: at.entry.key, entry: at.entry, target: at.target, ids: [] }
      if (!p.ids.includes(id)) p.ids.push(id)
      places.set(at.entry.key, p)
    }
  }
  return { places: [...places.values()], unplaced }
}

/** Places of all addresses in the book that are not loaded yet (country, town, street, house). */
export function missingPlaces(doc: Y.Doc): GeoTarget[] {
  const out = new Map<string, GeoTarget>()
  for (const [, t] of liveThings(doc))
    for (const [, prop] of propsOf(t, 'adr')) {
      const parts = partsOf(prop)
      if (!hasParts(parts)) continue
      for (const target of targetsOf(parts)) if (!out.has(target.key) && !hasPlace(target)) out.set(target.key, target)
    }
  // coarse first: countries and towns show up on the globe soonest
  const order = { country: 0, region: 1, city: 2, area: 3, street: 4, house: 5 }
  return [...out.values()].sort((a, b) => order[a.kind] - order[b.kind])
}

/** Every place key used by an address (to notice new ones). */
export function addressPlaceKeys(doc: Y.Doc) {
  const keys = new Map<string, GeoTarget>()
  for (const [, t] of liveThings(doc))
    for (const [, prop] of propsOf(t, 'adr')) {
      const parts = partsOf(prop)
      if (hasParts(parts)) for (const target of targetsOf(parts)) keys.set(target.key, target)
    }
  return keys
}
