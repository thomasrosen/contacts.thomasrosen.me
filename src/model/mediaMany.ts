import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type * as Y from 'yjs'
import { jsonBody, request } from '@/browser/page'
import { inArea, parseArea } from './area'
import { photos } from './documents'
import type { Box } from './eventArea'
import { areasOf, filterActive, isAbout, pileIn, type Filter } from './filter'
import type { MakerGroup, MakersOf } from './makers'
import { sortTime, type Media } from './media'
import { SLIM, SPOT, stays, type Counts, type Find, type More } from './mediaFar'
import { useLikeThis } from './likeThis'
import { identityOfTag } from './identities'
import { filteredMedia } from './mediaFilter'
import { hasAll, libraryChanges, photoPages, photosOn, useLibraryChanges, useMediaVersion } from './mediaStore'
import { labelCounts } from './mediaLabels'
import { docStamp, getThing, idsOf, kindOf } from './ops'
import { orgCategories, parseGeo, type LngLat } from './places'
import { KIND } from './schema'
import { useInPile } from './stacked'
import { fitOfMedia } from './sheetLaid'

/*
 * All photos a view is about, however many there are, without having their entries in memory: only
 * which they are, when they were taken and what shape they have. What is on the screen gets its entry
 * from `mediaOf`. With few photos they are simply the entries.
 *
 * - no filter, or only a circle on the map: the server of this browser has the list
 * - a filter:  the entries pass by a part at a time and the filter looks at each, the newest first;
 *              what is found shows at once
 */

/** One of many: a whole entry, or just this. */
export type Shown = Pick<Media, 'id' | 'w' | 'h'> & { /** connected with so many */ n?: number; spot?: LngLat }
type Slim = Shown & { at: number }

/** The square around a circle on the map; all the way round where it holds a pole or crosses the edge of the map. */
export function boxOf([x, y]: [number, number], metres: number): Box {
  // a touch more than the degrees are long, so that nothing at the rim is lost
  const r = Math.PI / 180, dy = metres / 111_000, s = y - dy, n = y + dy
  const dx = s > -90 && n < 90 ? Math.asin(Math.min(1, Math.sin(dy * r) / Math.cos(y * r))) / r : 180
  return x - dx < -180 || x + dx > 180 ? [-180, s, 180, n] : [x - dx, s, x + dx, n]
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

type List = { rows: Slim[]; busy: boolean; /** as of which change; -1: never looked */ of: number }
/** One question and what is known about it, as long as somebody shows it. */
type Asking = { list: List; run: number; users: number; timer?: ReturnType<typeof setTimeout>; took: number; ended: number }
const asking = new Map<string, Asking>()
const listeners = new Set<() => void>()
const NEVER: List = { rows: [], busy: false, of: -1 }
function askingOf(key: string) {
  let a = asking.get(key)
  if (!a) asking.set(key, (a = { list: NEVER, run: 0, users: 0, took: 0, ended: 0 }))
  return a
}
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
const set = (a: Asking, next: List) => {
  a.list = next
  listeners.forEach((f) => f())
}

/** How often at most what is found so far is shown, and the least time between two searches of the same. */
const SHOW = 400, REST = 3000

/** Where it stands on the map; a picture that is laid there as a map doesn't. */
const spotOf = (m: Media) => (!m.props.sheetOff && fitOfMedia(m) ? undefined : m.props.geo ? parseGeo(m.props.geo) : undefined)
const slimOf = (m: Media): Slim => ({ id: m.id, at: sortTime(m), w: m.w, h: m.h, n: m.links.length, spot: spotOf(m) })
function unpack(all: (string | number)[], spots: boolean): Slim[] {
  const rows: Slim[] = [], step = SLIM + (spots ? SPOT : 0)
  for (let i = 0; i < all.length; i += step) {
    const [id, at, w, h, , n, lng, lat] = all.slice(i, i + step) as [string, ...number[]]
    rows.push({ id, at, w, h, ...(spots ? { n, spot: [lng, lat] } : {}) })
  }
  return rows
}

async function look(doc: Y.Doc, filter: Filter, trash: boolean, spots: boolean, a: Asking) {
  const mine = ++a.run, over = () => mine !== a.run, of = libraryChanges(), start = Date.now(), again = a.list.of >= 0
  let rows: Slim[] = [], shownAt = start
  // the same once more: what was found before stays until everything was looked at
  set(a, again ? { ...a.list, busy: true } : { rows, busy: true, of })
  try {
    const areas = areasOf(filter)
    if (!filterActive({ ...filter, tokens: filter.tokens.filter((t) => t.k !== 'area') }) && !filter.query.trim()) {
      const near = spots || areas.length > 0
      rows = unpack(await (await request('/media/find/slim', jsonBody({ ...before(doc, filter), trash, ...(near ? { spots: true } : {}) } satisfies Find))).json(), near)
      if (areas.length) rows = rows.filter((r) => areas.every((x) => inArea(x, r.spot!)))
    } else {
      // words need an index, which takes the same time for many as for few
      const words = !!filter.query.trim() || filter.tokens.some((t) => t.k === 'text' || t.k === 'query')
      for await (const page of photoPages({ ...before(doc, filter), trash, ...(spots ? { spots: true } : {}) }, words ? 4000 : 1000)) {
        if (over()) return
        for (const m of filteredMedia(doc, filter, page)) rows.push(slimOf(m))
        if (!again && Date.now() - shownAt > SHOW) {
          shownAt = Date.now()
          set(a, { rows: [...rows], busy: true, of })
        }
      }
    }
    if (over()) return
    set(a, { rows, busy: false, of })
  } catch (err) {
    console.error('photos', err)
    if (!over()) set(a, { ...a.list, busy: false, of })
  }
  a.ended = Date.now()
  a.took = a.ended - start
}

/** Those of the database, and what is newer in memory. */
export function joined(rows: Slim[], here: (Media | Slim)[], isHere: (id: string) => boolean): Shown[] {
  const mine = here.map((m) => ('at' in m ? m : slimOf(m))), out: Shown[] = []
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

/** Photos and what is always in memory, like documents, in one list, the newest first. */
export function withPhotos(photos: Shown[], others: Media[]): Shown[] {
  const at = (m: Shown) => ('at' in m ? (m as Slim).at : sortTime(m as Media)), out: Shown[] = [], times = others.map(sortTime)
  let i = 0
  for (const m of photos) {
    const t = at(m)
    while (i < others.length && times[i] >= t) out.push(others[i++])
    out.push(m)
  }
  return [...out, ...others.slice(i)]
}

/** Everything the filter leaves. `busy`: older ones are still being looked at. `spots`: only what stands somewhere on the map, and where. null: nothing. */
export function useManyPhotos(doc: Y.Doc, asked: Filter | null, trash: boolean, docVersion: number, spots = false): { list: Shown[]; busy: boolean } {
  // a picture in the search, or a stack that is open: what else is asked for is found as always, then only those like it or in it stay
  const like = useLikeThis(doc, asked), pile = asked ? pileIn(asked) : '', inside = useInPile(doc, pile), filter = asked?.tokens.some(isAbout) ? { ...asked, tokens: asked.tokens.filter((t) => !isAbout(t)) } : asked
  const media = useMediaVersion(), changes = useLibraryChanges(), all = hasAll()
  // only what stands in it counts, not which object it is
  const key = filter ? JSON.stringify([trash, spots, filter.query.trim(), filter.tokens, filter.categories, filter.coreOnly]) : ''
  const far = useSyncExternalStore(subscribe, () => asking.get(key)?.list ?? NEVER)
  useEffect(() => {
    if (!key) return
    const a = askingOf(key)
    a.users++
    return () => {
      a.users--
      // nobody shows them any more
      setTimeout(() => {
        if (a.users || asking.get(key) !== a) return
        a.run++
        clearTimeout(a.timer)
        asking.delete(key)
      }, 10_000)
    }
  }, [key])
  useEffect(() => {
    if (all || !filter) return
    const a = askingOf(key), go = () => void look(doc, filter, trash, spots, a)
    if (a.list.busy || a.list.of === changes) return
    clearTimeout(a.timer)
    // typing: only when nobody goes on
    if (a.list.of < 0) a.timer = setTimeout(() => a.users && go(), filter.query.trim() ? 300 : 0)
    else a.timer = setTimeout(go, Math.max(0, a.ended + Math.max(REST, a.took * 10) - Date.now()))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, key, changes, docVersion, far.busy])
  // more entries in memory say nothing new when the database is asked too
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const [here, known] = useMemo(() => [photos(trash), all ? undefined : new Set([...photos(false), ...photos(true)].map((m) => m.id))], [trash, all, all ? media : changes])
  const fit = useMemo(() => {
    const fit = filter ? filteredMedia(doc, filter, here) : []
    return spots ? fit.map(slimOf).filter((m) => m.spot) : fit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, key, here, docVersion])
  const { rows } = far
  const shown = useMemo(() => {
    // as of the same moment as those that fit
    return known ? joined(rows, fit, (id) => known.has(id)) : fit
  }, [known, fit, rows])
  const list = useMemo(() => {
    const all = pile ? shown.filter((m) => inside?.has(m.id)) : shown
    if (!like) return all
    const by = new Map(all.map((m) => [m.id, m]))
    return (like.ids ?? []).flatMap((id) => by.get(id) ?? [])
  }, [shown, like, pile, inside])
  return { list, busy: (!!like && !like.ids) || (!!pile && !inside) || (!all && !!filter && (far.of < 0 || far.busy)) }
}

// ---------------------------------------------------------------- how many there are of something

const counting = new Set<() => void>()
const subscribeCounts = (f: () => void) => {
  counting.add(f)
  return () => void counting.delete(f)
}
const kept = new Map<string, { of: number; at: number; data?: unknown; busy?: boolean; /** answers so far */ n: number; users: number }>()
/** What the database says to a question about all photos; undefined while it is not known, or when they are all in memory. No path: nothing is asked. */
function useAsked<T>(path: string, body?: unknown): T | undefined {
  const changes = useLibraryChanges(), all = hasAll(), key = path && path + (body ? JSON.stringify(body) : '')
  const answers = useSyncExternalStore(subscribeCounts, () => kept.get(key)?.n ?? 0)
  useEffect(() => {
    if (!key) return
    const k = kept.get(key) ?? { of: -1, at: 0, n: 0, users: 0 }
    kept.set(key, k)
    k.users++
    return () => {
      k.users--
      // nobody shows it any more; an answer can be long
      setTimeout(() => !k.users && kept.get(key) === k && kept.delete(key), 10_000)
    }
  }, [key])
  useEffect(() => {
    const k = kept.get(key)
    if (all || !k || k.busy || k.of === changes) return
    const t = setTimeout(async () => {
      Object.assign(k, { of: changes, busy: true })
      const data = await request(path, body ? jsonBody(body) : undefined).then((r) => r.json(), (err) => (console.error('count', err), k.data))
      Object.assign(k, { at: Date.now(), data, busy: false, n: k.n + 1 })
      counting.forEach((f) => f())
    }, Math.max(0, k.at + REST - Date.now()))
    return () => clearTimeout(t)
    // `answers`: something may have changed while the last one was on its way
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, key, changes, answers])
  return all ? undefined : (kept.get(key)?.data as T | undefined)
}
/** Of everybody on photos (`on:`), of labels (`label:`) and the like: how many there are, and the newest. */
export const usePhotoCounts = (of: string) => useAsked<Counts>(`/media/find/counts?of=${encodeURIComponent(of)}`)
/** Who else is on the photos of somebody, and how often. */
export const useAlsoOn = (doc: Y.Doc, thing: string) => useAsked<Counts>('/media/find/counts?of=on%3A', photosOn(doc, thing))
/** By which nicknames somebody is on photos. */
export const useNicksOn = (doc: Y.Doc, thing: string) => useAsked<Counts>('/media/find/counts?of=as%3A', photosOn(doc, thing))
/** The question for the photos somebody is on by this nickname ('' as usual); null: not to be asked yet. */
export function photosAs(doc: Y.Doc, thing: string, as: string | undefined, nicks: Counts | undefined): Find | null {
  const q = photosOn(doc, thing)
  if (as === undefined) return q
  if (!nicks) return null
  const tags = nicks.map(([tag]) => tag).filter((tag) => (as ? identityOfTag(doc, tag, thing) === as : identityOfTag(doc, tag, thing))).map((tag) => `as:${tag}`)
  return as ? { tags: [tags] } : { ...q, without: tags }
}
/** Everything the database finds, only which photos they are, the newest first. null: nothing is asked. */
export function useFound(q: Find | null): string[] | undefined {
  const all = useAsked<(string | number)[]>(q ? '/media/find/slim' : '', q)
  return useMemo(() => all && unpack(all, !!q?.spots).map((m) => m.id), [all, q?.spots])
}
/** What else is known of photos that are not in memory, to sort and group them; `on`: only when somebody wants to know. undefined: nothing yet, or all are in memory. */
export const useMore = (on: boolean, trash: boolean) => useAsked<More>(on ? '/media/find/more' : '', { trash } satisfies Find)
/** Where the photos that are not in memory were taken; `on`: only when somebody wants to know. */
export function useSpots(on: boolean, trash: boolean): Map<string, LngLat> | undefined {
  const far = useAsked<(string | number)[]>(on ? '/media/find/slim' : '', { trash, spots: true } satisfies Find)
  return useMemo(() => far && new Map(unpack(far, true).map((m) => [m.id, m.spot!])), [far])
}
const VIDEOS: Find = { tags: [Array.from({ length: 102 }, (_, i) => `video-faces:${i}`)] }
/** Which of the photos that are not in memory are videos; `on`: only when somebody wants to know. */
export function useVideos(on: boolean): Set<string> | undefined {
  const far = useFound(on ? VIDEOS : null)
  return useMemo(() => far && new Set(far), [far])
}
/** Who probably took what, as this browser's server has worked it out; undefined: nothing yet, or all photos are in memory (makersHere.ts). */
export const useFarMakers = (now: [string, string][]) => useAsked<MakerGroup[]>('/media/find/makers', { now } satisfies MakersOf)
/** How many fit. */
export const usePhotoCount = (q: Find) => useAsked<{ total: number; unnamed: number; entries: Media[] }>('/media/find', { ...q, limit: 1, count: true })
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
