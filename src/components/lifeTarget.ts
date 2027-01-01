import type * as Y from 'yjs'
import type { Selection } from '@/context'
import { hasParts, partsOf } from '@/model/address'
import { exactTarget } from '@/model/geoData'
import { placeOf } from '@/model/geoPeople'
import { whereOf, type LifeEntry } from '@/model/life'
import { isLive } from '@/model/ops'
import { linkedPlace } from '@/model/places'
import type { YProp } from '@/model/schema'

/** What an entry of somebody's CV or places opens: the organisation, else the place or everyone at that address. */
export function lifeTarget(doc: Y.Doc, e: LifeEntry, from: string): Selection | null {
  if (e.org) return { kind: 'things', ids: [e.org] }
  // a live location makes no place that could be opened: the map shows it
  if (e.adr && isLive(e.adr)) return null
  const adr = whereOf(doc, e)
  return adr ? addressTarget(doc, adr, from) : null
}

/** The place of an address, else everyone there. */
export function addressTarget(doc: Y.Doc, adr: YProp, from: string): Selection | null {
  const place = linkedPlace(doc, adr)
  if (place) return { kind: 'place', id: place.id }
  const parts = partsOf(adr), known = placeOf(parts)
  const target = hasParts(parts) ? (known && !known.rough ? known.target : exactTarget(parts)) : null
  return target && { kind: 'adr', facet: target.facet, parts: target.parts, from }
}
