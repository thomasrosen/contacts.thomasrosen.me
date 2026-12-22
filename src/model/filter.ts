import type * as Y from 'yjs'
import { getRoots, KIND, type YThing } from './schema'
import { displayName, isDeleted, kindOf, liveLinks, propsOf, propValue, type Link } from './ops'

/** Order of the list: first name, last name, recently changed, recently added. */
export type Sort = 'name' | 'familyName' | 'updated' | 'created'
export type Filter = { query: string; categories: string[]; coreOnly: boolean; showOrgs: boolean; sort: Sort }
export const EMPTY_FILTER: Filter = { query: '', categories: [], coreOnly: false, showOrgs: false, sort: 'name' }
export const filterActive = (f: Filter) => !!f.categories.length || f.coreOnly

const NAME_KEYS = ['givenName', 'familyName', 'additionalName', 'nickname', 'name']
/** Kinds that appear in the list and as graph nodes. */
export const NODE_KINDS: string[] = [KIND.person, KIND.org]

/** Search only looks at names (display name, first/last/middle names, nicknames, org names). */
export function matchesName(t: YThing, query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  if (displayName(t).toLowerCase().includes(q)) return true
  return propsOf(t).some(([, p]) => NAME_KEYS.includes(p.get('key') as string) && propValue(p).toLowerCase().includes(q))
}

export const filteredLinks = (doc: Y.Doc, filter: Filter): Link[] =>
  liveLinks(doc).filter((l) => !filter.categories.length || filter.categories.includes(l.category))

/**
 * Ids of people/organisations matching the filter.
 * - trash: deleted ones instead of live ones
 * - graph: organisations only when "showOrgs" is on (list and map always show them)
 * - graph, map: the search text is ignored – searching only narrows the list, they stay as they are
 */
export function filteredIds(doc: Y.Doc, filter: Filter, opts: { trash?: boolean; graph?: boolean; map?: boolean } = {}): string[] {
  const { things, core } = getRoots(doc)
  let withCategory: Set<string> | null = null
  if (filter.categories.length && !opts.trash) {
    withCategory = new Set()
    for (const l of filteredLinks(doc, filter)) {
      withCategory.add(l.from)
      withCategory.add(l.to)
    }
  }
  const out: string[] = []
  for (const [id, t] of things) {
    const kind = kindOf(t)
    if (!NODE_KINDS.includes(kind)) continue
    if (opts.trash ? !t.get('deletedAt') : isDeleted(t)) continue
    if (kind === KIND.org && (filter.coreOnly || (opts.graph && !filter.showOrgs))) continue
    if (kind === KIND.person && filter.coreOnly && !core.has(id)) continue
    if (withCategory && !withCategory.has(id)) continue
    if (!opts.graph && !opts.map && !matchesName(t, filter.query)) continue
    out.push(id)
  }
  return out
}
