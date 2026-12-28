import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type * as Y from 'yjs'
import { jsonBody, request } from '@/browser/page'
import { parseArea } from './area'
import { photos } from './documents'
import type { Box } from './eventArea'
import { filterActive, type Filter } from './filter'
import { sortTime, type Media } from './media'
import { SLIM, stays, type Counts, type Find } from './mediaFar'
import { filteredMedia } from './mediaFilter'
import { hasAll, libraryChanges, photoPages, useLibraryChanges, useMediaVersion } from './mediaStore'
import { labelCounts } from './mediaLabels'
import { docStamp, getThing, idsOf, kindOf } from './ops'
import { orgCategories } from './places'
import { KIND } from './schema'

/*
 * All photos a view is about, however many there are, without having their entries in memory: only
 * which they are, when they were taken and what shape they have. What is on the screen gets its entry
 * from `mediaOf`. With few photos they are simply the entries.
 *
 * - no filter: the server of this browser has the list
 * - a filter:  the entries pass by a part at a time and the filter looks at each, the newest first;
 *              what is found shows at once
 */

/** One of many: a whole entry, or just this. */
export type Shown = Pick<Media, 'id' | 'w' | 'h'>
type Slim = Shown & { at: number }

/** The square around a circle on the map. */
export function boxOf([x, y]: [number, number], metres: number): Box {
  const dy = metres / 111_320, dx = dy / Math.max(0.1, Math.cos((y * Math.PI) / 180))
  return [x - dx, y - dy, x + dx, y + dy]
}

/** What the database can sort out before the filter looks: never one the filter would leave. */
export function before(doc: Y.Doc, { tokens }: Filter): Find {
  const tags: string[][] = [], out: Find = {}
  for (const t of tokens) {
    if (t.k === 'thing' && kindOf(getThing(doc, t.id)) !== KIND.event) {
      const ids = idsOf(doc, t.id)
      tags.push([...(t.role === 'made' ? [] : ids.map((id) => `on:${id}`)), ...(t.role === 'on' ? [] : ids.map((id) => `by:${id}`))])
    } else if (t.k === 'area') {
      const { at, m } = parseArea(t.id)
      out.box = boxOf(at, m)
    }
  }
  return tags.length ? { ...out, tags } : out
}

/** the newest first, as the library is sorted */
const newer = (a: Slim, b: Slim) => b.at - a.at

type List = { key: string; rows: Slim[]; busy: boolean; /** as of which change */ of: number }
let list: List = { key: '', rows: [], busy: false, of: -1 }
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => {
    listeners.delete(f)
    // nobody shows them any more
    setTimeout(() => listeners.size || !list.key || (run++, (list = { key: '', rows: [], busy: false, of: -1 })), 10_000)
  }
}
const set = (next: List) => {
  list = next
  listeners.forEach((f) => f())
}

/** How often at most what is found so far is shown, and the least time between two searches of the same. */
const SHOW = 400, REST = 3000
let run = 0, timer: ReturnType<typeof setTimeout> | undefined, took = 0, ended = 0

async function look(doc: Y.Doc, filter: Filter, trash: boolean, key: string) {
  const mine = ++run, over = () => mine !== run, of = libraryChanges(), start = Date.now(), again = list.key === key
  const rows: Slim[] = []
  let shownAt = start
  // the same once more: what was found before stays until everything was looked at
  set(again ? { ...list, busy: true } : { key, rows: [], busy: true, of })
  try {
    if (!filterActive(filter) && !filter.query.trim()) {
      const all = (await (await request('/media/find/slim', jsonBody({ trash } satisfies Find))).json()) as (string | number)[]
      for (let i = 0; i < all.length; i += SLIM) rows.push({ id: all[i] as string, at: all[i + 1] as number, w: all[i + 2] as number, h: all[i + 3] as number })
    } else {
      // words need an index, which takes the same time for many as for few
      const words = !!filter.query.trim() || filter.tokens.some((t) => t.k === 'text' || t.k === 'query')
      for await (const page of photoPages({ ...before(doc, filter), trash }, words ? 4000 : 1000)) {
        if (over()) return
        for (const m of filteredMedia(doc, filter, page)) rows.push({ id: m.id, at: sortTime(m), w: m.w, h: m.h })
        if (!again && Date.now() - shownAt > SHOW) {
          shownAt = Date.now()
          set({ key, rows: [...rows], busy: true, of })
        }
      }
    }
    if (over()) return
    set({ key, rows, busy: false, of })
  } catch (err) {
    console.error('photos', err)
    if (!over()) set({ ...list, busy: false, of })
  }
  ended = Date.now()
  took = ended - start
}

/** Those of the database, and what is newer in memory. */
export function joined(rows: Slim[], here: Media[], isHere: (id: string) => boolean): Shown[] {
  const mine = here.map((m) => ({ id: m.id, at: sortTime(m), w: m.w, h: m.h })), out: Shown[] = []
  let i = 0
  for (const r of rows) {
    // what is in memory is as it is now: whether it belongs here is known from there
    if (isHere(r.id)) continue
    while (i < mine.length && newer(mine[i], r) <= 0) out.push(mine[i++])
    out.push(r)
  }
  while (i < mine.length) out.push(mine[i++])
  return out
}

/** Everything the filter leaves. `busy`: older ones are still being looked at. */
export function useManyPhotos(doc: Y.Doc, filter: Filter, trash: boolean, docVersion: number): { list: Shown[]; busy: boolean } {
  const media = useMediaVersion(), changes = useLibraryChanges(), all = hasAll()
  const far = useSyncExternalStore(subscribe, () => list)
  // only what stands in it counts, not which object it is
  const key = JSON.stringify([trash, filter.query.trim(), filter.tokens, filter.categories, filter.coreOnly])
  useEffect(() => {
    if (all) return
    const go = () => void look(doc, filter, trash, key)
    if (list.key !== key) {
      clearTimeout(timer)
      // typing
      timer = setTimeout(go, filter.query.trim() ? 300 : 0)
    } else if (list.of !== changes && !list.busy) {
      clearTimeout(timer)
      timer = setTimeout(go, Math.max(0, ended + Math.max(REST, took * 10) - Date.now()))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, key, changes, docVersion, far.busy])
  // more entries in memory say nothing new when the database is asked too
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const [here, known] = useMemo(() => [photos(trash), all ? undefined : new Set([...photos(false), ...photos(true)].map((m) => m.id))], [trash, all, all ? media : changes])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fit = useMemo(() => filteredMedia(doc, filter, here), [doc, filter, here, docVersion])
  const rows = far.key === key ? far.rows : NONE
  const shown = useMemo(() => {
    // as of the same moment as those that fit
    return known ? joined(rows, fit, (id) => known.has(id)) : fit
  }, [known, fit, rows])
  return { list: shown, busy: !all && (far.key !== key || far.busy) }
}
const NONE: Slim[] = []

// ---------------------------------------------------------------- how many there are of something

const counting = new Set<() => void>()
const subscribeCounts = (f: () => void) => {
  counting.add(f)
  return () => void counting.delete(f)
}
const kept = new Map<string, { of: number; at: number; data?: unknown; busy?: boolean }>()
/** What the database says to a question about all photos; undefined while it is not known, or when they are all in memory. */
function useAsked<T>(path: string, body?: Find): T | undefined {
  const changes = useLibraryChanges(), all = hasAll(), key = path + (body ? JSON.stringify(body) : '')
  useSyncExternalStore(subscribeCounts, () => kept.get(key)?.data)
  useEffect(() => {
    if (all) return
    const k = kept.get(key)
    if (k?.busy || k?.of === changes) return
    const t = setTimeout(async () => {
      kept.set(key, { of: changes, at: Date.now(), data: k?.data, busy: true })
      const data = await request(path, body && jsonBody(body)).then((r) => r.json(), (err) => (console.error('count', err), k?.data))
      kept.set(key, { of: changes, at: Date.now(), data })
      counting.forEach((f) => f())
    }, k ? Math.max(0, k.at + REST - Date.now()) : 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, key, changes])
  return all ? undefined : (kept.get(key)?.data as T | undefined)
}
/** Of everybody on photos (`on:`), of labels (`label:`) and the like: how many there are, and the newest. */
export const usePhotoCounts = (of: string) => useAsked<Counts>(`/media/find/counts?of=${encodeURIComponent(of)}`)
/** How many fit. */
export const usePhotoCount = (q: Find) => useAsked<{ total: number; entries: Media[] }>('/media/find', { ...q, limit: 1, count: true })
/** How many photos and files have each label, also photos that are not in memory. */
export function useLabelCounts(doc: Y.Doc, list: () => Media[], withPhotos = true): Map<string, number> {
  const media = useMediaVersion(), all = usePhotoCounts('label:'), hand = usePhotoCounts('hand:')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => {
    if (!withPhotos || hasAll() || !all || !hand) return labelCounts(doc, list())
    const out = labelCounts(doc, list().filter(stays)), any = new Map(all.map(([id, n]) => [id, n])), given = new Map(hand.map(([id, n]) => [id, n]))
    for (const c of orgCategories(doc)) {
      // one that is not meant for photos counts only where somebody gave it
      const n = (c.uses.includes('media') ? any : given).get(c.id)
      if (n) out.set(c.id, (out.get(c.id) ?? 0) + n)
    }
    return out
  }, [doc, media, all, hand, list, withPhotos, docStamp(doc, { keys: ['name', 'uses'] })])
}
export const usePhotoYears = () => useAsked<number[]>('/media/find/years')
