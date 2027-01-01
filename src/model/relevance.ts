import type * as Y from 'yjs'
import type { Media } from './media'
import { getThing, resolveWho } from './ops'
import type { HistoryItem, YProp, YThing } from './schema'

/*
 * How often who changed something, read from the document. Without anything of the browser, so the server
 * can do it too. What is counted elsewhere (views, photos) is added by usage.ts where the app runs.
 * What is relevant to somebody now, for every list sorted by that: matters.ts.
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

/** What somebody did with one thing: opened it, changed it, and when that was last (0: not known). */
export type Used = { views: number; changes: number; at: number }
type Elsewhere = (doc: Y.Doc, me: string) => (thing: string) => Used
const NOTHING: Used = { views: 0, changes: 0, at: 0 }
let elsewhere: Elsewhere = () => () => NOTHING
/** The photos and files there are where the app runs, the newest first; the server orders without them. */
type Files = {
  live: () => Media[]
  one: (id: string) => Media | undefined
  with: (doc: Y.Doc, thing: string) => Media[]
  /** whom and what each text names or belongs to */
  named: (doc: Y.Doc) => Map<string, string[]>
  /** another one when the counts or the texts have come */
  state: () => number
}
export let files: Files = { live: () => [], one: () => undefined, with: () => [], named: () => new Map(), state: () => 0 }
export function countElsewhere(f: Elsewhere, all: Files) {
  elsewhere = f
  files = all
}

/** What `me` did with things, for many of them at once. `at`: when it was opened last, of a file also when it was changed. */
export function usedBy(doc: Y.Doc, me: string): (thing: string) => Used {
  const there = elsewhere(doc, me)
  return (thing) => {
    const t = getThing(doc, thing), x = there(thing)
    if (!t) return x
    const mine: Counts = new Map()
    addChanges(doc, t, mine)
    return { ...x, changes: x.changes + (mine.get(me) ?? 0) }
  }
}

/** How often you opened and changed something, added up: how well you know it, to tell two of the same name apart. */
export function familiar(doc: Y.Doc, thing: string, me: string) {
  const { views, changes } = usedBy(doc, me)(thing)
  return views + changes
}
