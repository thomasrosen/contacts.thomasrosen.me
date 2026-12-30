import type * as Y from 'yjs'
import { tr } from '../i18n'
import { areasIn, nameIn, ownerOf, type AreaInfo } from './areas/list'
import { viewerOf } from './areas/rights'
import { MAIN } from './areas/scope'
import { displayName, getThing } from './ops'
import { fold } from './text'

/* What areas are called, for whoever looks: the app has words for the first one and for somebody's own. */

type Named = Pick<AreaInfo, 'id' | 'name'> & Partial<Pick<AreaInfo, 'names' | 'owner'>>

export function areaName(doc: Y.Doc, a: Named, me: string = viewerOf(doc)?.user ?? ''): string {
  if (a.name) return nameIn(a)
  const owner = a.owner ?? ownerOf(a.id)
  if (!owner) return a.id === MAIN ? tr('areas.first') : tr('areas.unnamed')
  return owner === me ? tr('areas.own') : tr('areas.own-of', { name: displayName(getThing(doc, owner)) })
}

/** Everything an area is found by, folded: its names in every language, what the app calls it, its id. */
export const areaWords = (doc: Y.Doc, a: Named): string[] => [...new Set([...Object.values(a.names ?? {}), a.name, areaName(doc, a), a.id].filter(Boolean).map(fold))]

/** The ids of the areas that are called so, or whose id it is; none is called so: those that begin like it. */
export function areasCalled(doc: Y.Doc, said: string): string[] {
  const q = fold(said.trim()), all = areasIn(doc).map((a) => ({ id: a.id, words: areaWords(doc, a) }))
  if (!q) return []
  const exact = all.filter((a) => a.words.includes(q))
  return (exact.length ? exact : all.filter((a) => a.words.some((w) => w.startsWith(q)))).map((a) => a.id)
}
