import type * as Y from 'yjs'
import type { Filter } from '@/context'
import { getRoots, type FieldKey, type YConnection, type YRelation } from './schema'
import { displayName, entriesOf, isDeleted, liveConnections, relationsOf } from './ops'

const NAME_KEYS: FieldKey[] = ['givenName', 'familyName', 'additionalName', 'nickname']

/** Search only looks at names: display name, first/last/middle names and nicknames. */
export function matchesName(p: Y.Map<unknown>, query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  if (displayName(p).toLowerCase().includes(q)) return true
  return entriesOf(p).some(([, e]) => NAME_KEYS.includes(e.get('field') as FieldKey) && String(e.get('value') ?? '').toLowerCase().includes(q))
}

export const relationPasses = (r: YRelation, filter: Filter) => !filter.categories.length || filter.categories.includes(r.get('category') as string)

/** Live connections with only the relations that pass the category filter (connections without any are dropped). */
export function filteredConnections(doc: Y.Doc, filter: Filter): { id: string; c: YConnection; relations: [string, YRelation][] }[] {
  return liveConnections(doc)
    .map(([id, c]) => ({ id, c, relations: relationsOf(c, false, doc).filter(([, r]) => relationPasses(r, filter)) }))
    .filter((x) => x.relations.length)
}

/**
 * People matching the filter. With a category filter, only people that have at least one
 * relation of those categories are shown.
 */
export function filteredPersonIds(doc: Y.Doc, filter: Filter, includeDeleted = false): string[] {
  const { persons } = getRoots(doc)
  let withCategory: Set<string> | null = null
  if (filter.categories.length) {
    withCategory = new Set()
    for (const { c } of filteredConnections(doc, filter)) {
      withCategory.add(c.get('a') as string)
      withCategory.add(c.get('b') as string)
    }
  }
  const out: string[] = []
  for (const [id, p] of persons) {
    if (!includeDeleted && isDeleted(p)) continue
    if (withCategory && !withCategory.has(id)) continue
    if (!matchesName(p, filter.query)) continue
    out.push(id)
  }
  return out
}
