import { useSyncExternalStore } from 'react'
import type * as Y from 'yjs'
import { mediaOf } from './mediaStore'
import { collator, getThing, resolveWho, uid } from './ops'
import { ROOM } from './room'
import type { HistoryItem, YProp, YThing } from './schema'

/*
 * How often who opened something, and how often who changed it.
 *
 * - Views are counted on the server (worker/usage.ts) and not in the document. A device keeps what
 *   it counted until it could send it, so they also count offline.
 * - Changes are read from the document: every creation, every saved version of a field and every
 *   deletion counts once. Those of photos and files come from the server like the views.
 */

/** person id → how often */
export type Counts = Map<string, number>
type Row = { views: number; changes: number }

const KEY = 'usage'
/** thing → person → counted on the server */
let known: Record<string, Record<string, Row>> = {}
let until = 0
/** tried: it may have arrived although no answer came, so it must not grow any more */
type Batch = { id: string; who: string; views: Record<string, number>; tried?: boolean }
/** counted here and not on the server yet; the last one still grows */
let batches: Batch[] = []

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

try {
  const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { known: typeof known; until: number; batches: Batch[] } | null
  if (s) ({ known, until, batches } = s)
} catch {
  /* starts again */
}
let saving: ReturnType<typeof setTimeout> | undefined
function changed() {
  version++
  listeners.forEach((f) => f())
  saving ??= setTimeout(() => {
    saving = undefined
    store()
  }, 1000)
}
function store() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ known, until, batches }))
  } catch {
    /* full: what is not sent yet is what matters */
    try {
      localStorage.setItem(KEY, JSON.stringify({ known: {}, until: 0, batches }))
    } catch {
      /* counts for this session */
    }
  }
}
globalThis.window?.addEventListener('pagehide', store)

/** `who` opened `thing`. */
export function countView(thing: string, who: string) {
  if (!who) return
  let b = batches.at(-1)
  if (!b || b.who !== who || b.tried) batches.push((b = { id: uid(), who, views: {} }))
  b.views[thing] = (b.views[thing] ?? 0) + 1
  changed()
  clearTimeout(timer)
  timer = setTimeout(() => void syncUsage(accessKey), 5000)
}

let accessKey = ''
let timer: ReturnType<typeof setTimeout> | undefined
let running: Promise<void> | null = null
/** Sends what was counted here and loads what others counted. */
export function syncUsage(key: string): Promise<void> {
  accessKey = key
  const api = (query = '') => `/parties/address-book/${ROOM}/usage?key=${encodeURIComponent(key)}${query}`
  return (running ??= (async () => {
    if (!navigator.onLine) return
    while (batches.length) {
      const b = batches[0]
      b.tried = true
      const res = await fetch(api(), { method: 'POST', body: JSON.stringify(b), headers: { 'content-type': 'application/json' } })
      // refused: it would never work. Anything else: later
      if (!res.ok && res.status !== 400) return
      // counted there now; comes back with the numbers below
      if (res.ok) for (const [thing, n] of Object.entries(b.views)) row(thing, b.who).views += n
      batches = batches.filter((x) => x !== b)
    }
    for (let more = true; more; ) {
      const res = await fetch(api(`&since=${until}`))
      if (!res.ok) return
      const page = (await res.json()) as { rows: [string, string, number, number][]; until: number; more: boolean }
      if (page.rows.length && !loads) loads = 1
      for (const [thing, who, views, changes] of page.rows) Object.assign(row(thing, who), { views, changes })
      until = page.until
      more = page.more
    }
    changed()
  })()
    .catch(() => {})
    .finally(() => (running = null)))
}
const row = (thing: string, who: string) => ((known[thing] ??= {})[who] ??= { views: 0, changes: 0 })

const add = (doc: Y.Doc, m: Counts, by: unknown, n = 1) => {
  if (typeof by !== 'string' || !by || by === 'system' || !n) return
  // former names and merged people count for the same person
  const id = resolveWho(doc, by)
  m.set(id, (m.get(id) ?? 0) + n)
}

export function viewsOf(doc: Y.Doc, thing: string): Counts {
  const out: Counts = new Map()
  for (const [who, r] of Object.entries(known[thing] ?? {})) add(doc, out, who, r.views)
  for (const b of batches) add(doc, out, b.who, b.views[thing] ?? 0)
  return out
}

/** Adds every change of a thing in the document to `out`. */
export function addChanges(doc: Y.Doc, t: YThing, out: Counts) {
  add(doc, out, t.get('createdBy'))
  if (t.get('deletedAt')) add(doc, out, t.get('deletedBy'))
  for (const p of (t.get('props') as Y.Map<YProp> | undefined)?.values() ?? []) {
    for (const h of (p.get('history') as Y.Array<HistoryItem> | undefined)?.toArray() ?? []) add(doc, out, h.by)
    add(doc, out, p.get('updatedBy'))
    if (p.get('deletedAt')) add(doc, out, p.get('deletedBy'))
  }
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

/** How much something is about you: your changes to it and how often you opened it, added up. */
export const relevance = (doc: Y.Doc, thing: string, me: string) => (changesOf(doc, thing).get(me) ?? 0) + (viewsOf(doc, thing).get(me) ?? 0)
/** What one has most to do with first; the same much: by name. */
export function byRelevance<T>(list: T[], of: (x: T) => number, name: (x: T) => string): T[] {
  return list
    .map((x) => ({ x, n: of(x), name: name(x) }))
    .sort((a, b) => b.n - a.n || collator.compare(a.name, b.name))
    .map(({ x }) => x)
}
/** How often anybody opened it. */
export const viewsTotal = (doc: Y.Doc, thing: string) => [...viewsOf(doc, thing).values()].reduce((a, b) => a + b, 0)
