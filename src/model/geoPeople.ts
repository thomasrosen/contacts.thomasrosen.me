import type * as Y from 'yjs'
import { hasParts, partsOf } from './address'
import { builtIn } from './countries'
import { geoEntry } from './geoCache'
import { exactTarget, PLACE_FACETS, targetOf, targetsOf, type GeoEntry, type GeoKind, type GeoTarget, type LngLat } from './geoData'
import { hasPlace } from './geoFetch'
import { currentAddresses } from './life'
import { addressTypeOf, displayName, endedBy, fixedAddresses, getThing, isPlaceLink, kindOf, liveThings, propValue, val } from './ops'
import { categoriesOf, formatGeo, linkedPlace, parseGeo, partsText, placeTitle, whereIs, type PlaceInfo } from './places'
import { KIND, type YProp, type YThing } from './schema'

/** A spot on the map with the people (and organisations) whose addresses are there. `place`: set by somebody, else `target` is what it shows. */
export type MapPlace = { key: string; at: LngLat; name: string; place?: string; target?: GeoTarget; ids: string[]; /** the addresses of people that are there; `now`: they live or work there */ adrs: { id: string; prop: YProp; now: boolean }[] }
/** An organisation, exactly where it is. */
export type OrgSpot = { id: string; /** as of a MapPlace */ key: string; at: LngLat; name: string; /** only roughly there */ rough: boolean; past: boolean }

/**
 * The most exact place of an address that the map knows (house, street, area, town, country).
 * `rough`: nothing of it was loaded, but the app itself knows about where the town or country is.
 */
export function placeOf(parts: ReturnType<typeof partsOf>): { target: GeoTarget; entry: GeoEntry; rough?: boolean } | null {
  for (const facet of PLACE_FACETS) {
    const target = targetOf(facet, parts)
    if (!target) continue
    const entry = geoEntry(target.key)
    if (entry && !entry.missing) return { target, entry }
    // a country nobody named is not guessed
    const known = facet !== 'country' || parts.country ? builtIn(target.key) : undefined
    if (known) return { target, entry: known, rough: true }
  }
  return null
}

/**
 * What to look up next to know an address more exactly than now: its house, and what is less exact
 * only when OpenStreetMap does not know that. undefined: there is nothing more to find out.
 */
export function nextTarget(parts: ReturnType<typeof partsOf>): GeoTarget | undefined {
  if (!hasParts(parts)) return undefined
  const known = placeOf(parts)
  for (const facet of PLACE_FACETS) {
    const target = targetOf(facet, parts)
    if (target && !geoEntry(target.key)) return target
    if (target && target.key === known?.target.key) return undefined
  }
  return undefined
}

/** Where a place is: the spot set for it, else what the map knows about its address. `target`: the address to look up for it. `rough`: only its town or country, until that is done. */
export function placeSpot(p: Pick<PlaceInfo, 'geo' | 'parts'>): { center?: LngLat; kind: GeoKind; target: GeoTarget | null; rough?: boolean } {
  if (p.geo) return { center: p.geo, kind: 'house', target: null }
  if (!hasParts(p.parts)) return { kind: 'house', target: null }
  const at = placeOf(p.parts)
  if (at && !at.rough) return { center: at.entry.center, kind: at.entry.kind, target: at.target }
  return { center: at?.entry.center, kind: at?.entry.kind ?? 'house', target: exactTarget(p.parts), rough: at?.rough }
}

export type AddressSpot = { key: string; at: LngLat; name: string; place?: string; target?: GeoTarget; kind: GeoKind; /** only roughly there */ rough: boolean; /** there is still something to look up */ missing: boolean }
/** Where an address is on the map. Null: it says nothing; 'unknown': the map does not know it yet. */
export function addressSpot(doc: Y.Doc, prop: YProp): AddressSpot | 'unknown' | null {
  const { parts, place, geo, own } = whereIs(doc, prop)
  // set at the address itself: a click still leads to the most exact place it lies in
  if (geo && (own || !place)) return { key: `spot:${formatGeo(geo)}`, at: geo, name: propValue(prop).trim() || partsText(parts) || formatGeo(geo), target: exactTarget(parts) ?? undefined, kind: 'house', rough: false, missing: false }
  if (geo) return { key: `place:${place!.id}`, at: geo, name: placeTitle(place!), place: place!.id, kind: 'house', rough: !!place!.rough, missing: false }
  const known = placeOf(parts)
  if (!known) return hasParts(parts) ? 'unknown' : null
  const { target, entry, rough } = known
  return { key: entry.key, at: entry.center, name: rough ? target.label : entry.name, target, kind: entry.kind, rough: false, missing: !!rough && !geoEntry(target.key) }
}

/** A place with a spot of its own needs no map of its address, nor does an address linked to one (many are imported at once). */
const hasOwnSpot = (t: YThing) => kindOf(t) === KIND.place && !!parseGeo(val(t, 'geo'))

/**
 * Everyone of `ids` on the map; a person is shown at every address they have (not where they only
 * would like to go). Organisations come as `spots` of their own where the house or the exact spot is known.
 */
export function peoplePlaces(doc: Y.Doc, ids: Iterable<string>) {
  const places = new Map<string, MapPlace>()
  const spots: OrgSpot[] = []
  let unplaced = 0
  for (const id of ids) {
    const t = getThing(doc, id), org = kindOf(t) === KIND.org
    const categories = org ? categoriesOf(doc, t) : [], current = org ? undefined : currentAddresses(doc, t)
    for (const [, prop] of fixedAddresses(t)) {
      // hundreds of places somebody was at would bury the map under one face: the organisation is there itself
      if (addressTypeOf(doc, prop.get('label')) === 'wish' || (!org && prop.get('org') && isPlaceLink(doc, prop))) continue
      const spot = addressSpot(doc, prop)
      if (spot === 'unknown' || spot?.missing) unplaced++
      if (!spot || spot === 'unknown') continue
      const { key, at, name, place, target } = spot
      if (org && spot.kind === 'house') {
        spots.push({ id, key, at, name: displayName(t), rough: spot.rough, past: endedBy(String(prop.get('end') ?? '')) || (categories.length > 0 && categories.every((c) => c.past)) })
        continue
      }
      const p = places.get(key) ?? { key, at, name, ...(place ? { place } : { target }), ids: [], adrs: [] }
      if (!p.ids.includes(id)) p.ids.push(id)
      if (current) p.adrs.push({ id, prop, now: current.has(prop) })
      places.set(key, p)
    }
  }
  return { places: [...places.values()], spots, unplaced }
}

/** Places of all addresses in the book that are not loaded yet (country, town, street, house). */
export function missingPlaces(doc: Y.Doc): GeoTarget[] {
  const out = new Map<string, GeoTarget>()
  for (const [, t] of liveThings(doc).filter(([, t]) => !hasOwnSpot(t)))
    for (const [, prop] of fixedAddresses(t)) {
      if (linkedPlace(doc, prop)?.geo) continue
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
  for (const [, t] of liveThings(doc).filter(([, t]) => !hasOwnSpot(t)))
    for (const [, prop] of fixedAddresses(t)) {
      if (linkedPlace(doc, prop)?.geo) continue
      const parts = partsOf(prop)
      if (hasParts(parts)) for (const target of targetsOf(parts)) keys.set(target.key, target)
    }
  return keys
}
