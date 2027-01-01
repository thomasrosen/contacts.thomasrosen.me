import { useSyncExternalStore } from 'react'
import { ask, jsonBody, onServer, request } from '@/browser/page'
import type * as Y from 'yjs'
import { library, mediaOf, mediaWith } from './mediaStore'
import { namedInTexts } from './mentions'
import { getThing, resolveWho, uid } from './ops'
import { addChanges, addCount as add, countElsewhere, type Counts } from './relevance'

export type { Counts } from './relevance'

/*
 * How often who opened something, and how often who changed it.
 *
 * - Views are counted on the server (src/server/usage.ts) and not in the document. The one in this
 *   browser counts at once and tells the cloud when it can, so they also count offline.
 *   When it was last stands beside it, for what is relevant now (matters.ts).
 * - Changes are read from the document: every creation, every saved version of a field and every
 *   deletion counts once. Those of photos and files come from the server like the views.
 */

type Row = { views: number; changes: number; /** when that was last; 0: not known */ at: number }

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

let loads = 0, counts = false, texts = false
export const usageLoaded = () => loads
/** Changes when the counts of the server and the texts came, not with every view counted here. */
export const useUsageLoaded = () => useSyncExternalStore(subscribe, () => loads)

/** The texts are here: whom they name counts for what is relevant, too. */
export function textsCame() {
  if (texts) return
  texts = true
  loads++
  changed()
}

function changed() {
  version++
  listeners.forEach((f) => f())
}

/** `who` opened `thing`. */
export function countView(thing: string, who: string) {
  if (!who) return
  const r = row(thing, who), at = Date.now()
  r.views++
  r.at = at
  changed()
  // files are counted for this browser too: those opened most stay in it
  void ask('/usage', jsonBody({ id: uid(), who, at, views: { [thing]: 1 } }))
}

let running: Promise<void> | null = null
/** What others counted since the last time. */
export const syncUsage = (): Promise<void> =>
  (running ??= (async () => {
    for (let more = true; more; ) {
      const page = (await (await request(`/usage?since=${since}`)).json()) as { rows: [string, string, number, number, number?][]; until: number; more: boolean }
      if (page.rows.length && !counts) {
        counts = true
        loads++
      }
      for (const [thing, who, views, changes, at = 0] of page.rows) {
        const r = row(thing, who)
        Object.assign(r, { views, changes, at: Math.max(r.at, at) })
      }
      since = page.until
      more = page.more
    }
    changed()
  })()
    .catch((err) => console.error('usage', err))
    .finally(() => (running = null)))
onServer('ready', () => counts && void syncUsage())
const row = (thing: string, who: string) => ((known[thing] ??= {})[who] ??= { views: 0, changes: 0, at: 0 })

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

countElsewhere((doc, me) => {
  // whoever it was is only looked up once
  const same = new Map<string, boolean>()
  const mine = (who: string) => {
    let is = same.get(who)
    if (is === undefined) same.set(who, (is = !!who && resolveWho(doc, who) === me))
    return is
  }
  return (thing) => {
    const file = !getThing(doc, thing), out = { views: 0, changes: file && mine(mediaOf(thing)?.createdBy ?? '') ? 1 : 0, at: 0 }
    const rows = known[thing]
    for (const who in rows) {
      if (!mine(who)) continue
      out.views += rows[who].views
      if (file) out.changes += rows[who].changes
      out.at = Math.max(out.at, rows[who].at)
    }
    return out
  }
}, { live: () => library().live, one: mediaOf, with: (doc, thing) => mediaWith(doc, thing, true), named: namedInTexts, state: () => loads })
/** How often anybody opened it. */
export const viewsTotal = (doc: Y.Doc, thing: string) => [...viewsOf(doc, thing).values()].reduce((a, b) => a + b, 0)
