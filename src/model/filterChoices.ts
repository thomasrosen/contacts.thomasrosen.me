import type * as Y from 'yjs'
import { filteredIds, type Filter } from './filter'
import { getThing, kindOf, linksOf, liveCategories, liveLinks, liveThings } from './ops'
import { isLoose, shownOn } from './mediaFilter'
import type { Media } from './media'
import { categoriesOf } from './places'
import { getRoots, KIND } from './schema'

/*
 * What a view can still be narrowed down by: only what leaves something and takes something away. All
 * else is not offered at all.
 */

/** So many of these have it: some, but not all. */
const some = (n: number, all: number) => n > 0 && n < all
const count = (ids: Iterable<string>, into = new Map<string, number>()) => {
  for (const id of ids) into.set(id, (into.get(id) ?? 0) + 1)
  return into
}

export type Possible = { persons: number; orgs: number; core: number; /** by label */ labels: Map<string, number>; /** by kind of connection */ links: Map<string, number> }
/** Of people and organisations. Several labels, and several kinds of connections, mean either: so more of them stay possible. */
export function possible(doc: Y.Doc, filter: Filter, { trash = false } = {}): Possible {
  const { core } = getRoots(doc), of = (f: Partial<Filter>) => filteredIds(doc, { ...filter, query: '', ...f }, { trash, map: true })
  const all = of({}), kinds = count(all.map((id) => kindOf(getThing(doc, id))))
  const persons = kinds.get(KIND.person) ?? 0, orgs = kinds.get(KIND.org) ?? 0, inCore = all.filter((id) => core.has(id)).length

  const labels = new Map<string, number>(), chosen = filter.tokens.filter((t) => t.k === 'orgCategory').map((t) => t.id)
  const anyLabel = chosen.length ? of({ tokens: filter.tokens.filter((t) => t.k !== 'orgCategory') }) : all
  for (const id of anyLabel) count(new Set(categoriesOf(doc, getThing(doc, id)).map((c) => c.id)), labels)

  const links = new Map<string, number>()
  if (!trash) {
    const anyLink = filter.categories.length ? of({ categories: [] }) : all
    for (const id of anyLink) count(new Set(linksOf(doc, id).map((l) => l.category)), links)
    for (const [id, n] of links) if (filter.categories.includes(id) || !some(n, anyLink.length)) links.delete(id)
  }
  for (const [id, n] of labels) if (chosen.includes(id) || !some(n, anyLabel.length)) labels.delete(id)
  return { persons: orgs ? persons : 0, orgs: persons ? orgs : 0, core: !filter.coreOnly && some(inCore, all.length) ? inCore : 0, labels, links }
}

/** Whether these photos or files show people, organisations, or neither. */
export function possibleOnMedia(doc: Y.Doc, list: Media[]) {
  const out = { persons: false, orgs: false, loose: false }
  for (const m of list) {
    const kinds = shownOn(doc, m).map((id) => kindOf(getThing(doc, id)))
    out.persons ||= kinds.includes(KIND.person)
    out.orgs ||= kinds.includes(KIND.org)
    out.loose ||= isLoose(doc, m)
    if (out.persons && out.orgs && out.loose) break
  }
  return out
}

/** Whether there are people or organisations in the trash. */
export const trashFull = (doc: Y.Doc) => [...getRoots(doc).things.values()].some((t) => !!t.get('deletedAt') && ([KIND.person, KIND.org] as string[]).includes(kindOf(t)))
/** Whether anybody is in the core. */
export const hasCore = (doc: Y.Doc) => liveThings(doc, KIND.person).some(([id]) => getRoots(doc).core.has(id))
/** The kinds of connections that are used at all. */
export const usedCategories = (doc: Y.Doc) => {
  const used = new Set(liveLinks(doc).map((l) => l.category))
  return liveCategories(doc).filter((c) => used.has(c.id))
}
