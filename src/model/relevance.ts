import type * as Y from 'yjs'
import { getThing, resolveWho } from './ops'
import type { HistoryItem, YProp, YThing } from './schema'

/*
 * How often who changed something, read from the document, and how much something is about somebody.
 * Without anything of the browser, so the server can order things the same way. What is counted
 * elsewhere (views, photos) is added by usage.ts where the app runs.
 */

/** person id → how often */
export type Counts = Map<string, number>

export const addCount = (doc: Y.Doc, m: Counts, by: unknown, n = 1) => {
  if (typeof by !== 'string' || !by || by === 'system' || !n) return
  // former names and merged people count for the same person
  const id = resolveWho(doc, by)
  m.set(id, (m.get(id) ?? 0) + n)
}

/** Adds every change of a thing in the document to `out`. */
export function addChanges(doc: Y.Doc, t: YThing, out: Counts) {
  addCount(doc, out, t.get('createdBy'))
  if (t.get('deletedAt')) addCount(doc, out, t.get('deletedBy'))
  for (const p of (t.get('props') as Y.Map<YProp> | undefined)?.values() ?? []) {
    for (const h of (p.get('history') as Y.Array<HistoryItem> | undefined)?.toArray() ?? []) addCount(doc, out, h.by)
    addCount(doc, out, p.get('updatedBy'))
    if (p.get('deletedAt')) addCount(doc, out, p.get('deletedBy'))
  }
}

type Elsewhere = (doc: Y.Doc, thing: string, me: string) => number
let elsewhere: Elsewhere = () => 0
export const countElsewhere = (f: Elsewhere) => void (elsewhere = f)

/** How much something is about you: your changes to it and how often you opened it, added up. */
export function relevance(doc: Y.Doc, thing: string, me: string) {
  const t = getThing(doc, thing), mine: Counts = new Map()
  if (t) addChanges(doc, t, mine)
  return (mine.get(me) ?? 0) + elsewhere(doc, thing, me)
}
