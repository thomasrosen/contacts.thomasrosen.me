import { useSyncExternalStore } from 'react'
import { ask, jsonBody, onServer, request } from '@/browser/page'
import type * as Y from 'yjs'
import { mediaOf } from './mediaStore'
import { collator, getThing, resolveWho, uid } from './ops'
import { addChanges, addCount as add, countElsewhere, type Counts } from './relevance'

export { relevance, type Counts } from './relevance'

/*
 * How often who opened something, and how often who changed it.
 *
 * - Views are counted on the server (src/server/usage.ts) and not in the document. The one in this
 *   browser counts at once and tells the cloud when it can, so they also count offline.
 * - Changes are read from the document: every creation, every saved version of a field and every
 *   deletion counts once. Those of photos and files come from the server like the views.
 */

type Row = { views: number; changes: number }

/** thing → person → counted */
const known: Record<string, Record<string, Row>> = {}
/** up to where this page has everything */
let since = 0

let version = 0
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
/** Re-renders when something was counted. */
export const useUsageVersion = () => useSyncExternalStore(subscribe, () => version)

let loads = 0
export const usageLoaded = () => loads
/** Changes when the counts of the server came, not with every view counted here. */
export const useUsageLoaded = () => useSyncExternalStore(subscribe, () => loads)

function changed() {
  version++
  listeners.forEach((f) => f())
}

/** `who` opened `thing`. */
export function countView(thing: string, who: string) {
  if (!who) return
  row(thing, who).views++
  changed()
  // files are counted for this browser too: those opened most stay in it
  void ask('/usage', jsonBody({ id: uid(), who, views: { [thing]: 1 } }))
}

let running: Promise<void> | null = null
/** What others counted since the last time. */
export const syncUsage = (): Promise<void> =>
  (running ??= (async () => {
    for (let more = true; more; ) {
      const page = (await (await request(`/usage?since=${since}`)).json()) as { rows: [string, string, number, number][]; until: number; more: boolean }
      if (page.rows.length && !loads) loads = 1
      for (const [thing, who, views, changes] of page.rows) Object.assign(row(thing, who), { views, changes })
      since = page.until
      more = page.more
    }
    changed()
  })()
    .catch((err) => console.error('usage', err))
    .finally(() => (running = null)))
onServer('ready', () => loads && void syncUsage())
const row = (thing: string, who: string) => ((known[thing] ??= {})[who] ??= { views: 0, changes: 0 })

export function viewsOf(doc: Y.Doc, thing: string): Counts {
  const out: Counts = new Map()
  for (const [who, r] of Object.entries(known[thing] ?? {})) add(doc, out, who, r.views)
  return out
}

export function changesOf(doc: Y.Doc, thing: string): Counts {
  const out: Counts = new Map(), t = getThing(doc, thing)
  if (t) addChanges(doc, t, out)
  else {
    add(doc, out, mediaOf(thing)?.createdBy)
    for (const [who, r] of Object.entries(known[thing] ?? {})) add(doc, out, who, r.changes)
  }
  return out
}

countElsewhere((doc, thing, me) => (viewsOf(doc, thing).get(me) ?? 0) + (getThing(doc, thing) ? 0 : (changesOf(doc, thing).get(me) ?? 0)))
/** `relevance` for very many files at once: whoever it was is only looked up once. */
export function relevanceOfFiles(doc: Y.Doc, me: string): (file: string) => number {
  const same = new Map<string, boolean>()
  const mine = (who: string) => {
    let is = same.get(who)
    if (is === undefined) same.set(who, (is = !!who && resolveWho(doc, who) === me))
    return is
  }
  return (file) => {
    let n = mine(mediaOf(file)?.createdBy ?? '') ? 1 : 0
    const rows = known[file]
    for (const who in rows) if (mine(who)) n += rows[who].views + rows[who].changes
    return n
  }
}
/** What one has most to do with first; the same much: by name. */
export function byRelevance<T>(list: T[], of: (x: T) => number, name: (x: T) => string): T[] {
  return list
    .map((x) => ({ x, n: of(x), name: name(x) }))
    .sort((a, b) => b.n - a.n || collator.compare(a.name, b.name))
    .map(({ x }) => x)
}
/** How often anybody opened it. */
export const viewsTotal = (doc: Y.Doc, thing: string) => [...viewsOf(doc, thing).values()].reduce((a, b) => a + b, 0)
