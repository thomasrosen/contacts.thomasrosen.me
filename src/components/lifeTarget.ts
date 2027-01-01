import type * as Y from 'yjs'
import type { Selection } from '@/context'
import { hasParts, partsOf } from '@/model/address'
import { exactTarget } from '@/model/geoData'
import { placeOf } from '@/model/geoPeople'
import { whereOf, type LifeEntry } from '@/model/life'
import { isLive } from '@/model/ops'
import { linkedPlace } from '@/model/places'

/** What an entry of somebody's CV or places opens: the organisation, else the place or everyone at that address. */
export function lifeTarget(doc: Y.Doc, e: LifeEntry, from: string): Selection | null {
  if (e.org) return { kind: 'things', ids: [e.org] }
  // a live location makes no place that could be opened: the map shows it
  if (e.adr && isLive(e.adr)) return null
  const adr = whereOf(doc, e), place = adr && linkedPlace(doc, adr)
  if (place) return { kind: 'place', id: place.id }
  const parts = adr && partsOf(adr), known = parts && placeOf(parts)
  const target = parts && hasParts(parts) ? (known && !known.rough ? known.target : exactTarget(parts)) : null
  return target && { kind: 'adr', facet: target.facet, parts: target.parts, from }
}
