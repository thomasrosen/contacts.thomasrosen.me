import type * as Y from 'yjs'
import { create } from 'zustand'
import { eventOf, eventPeople, eventsAbove, eventsOf } from './events'
import { AT_ONCE_OF, sortTime, type Media } from './media'
import { limitNow } from './mediaKeep'
import { stays } from './mediaFar'
import { hasAll, library, libraryKnown, mediaOf, mediaWith, photoPages } from './mediaStore'
import { afterShown, loadPreviews, notHere } from './mediaPictures'
import { savesData } from './newHere'
import { deviceStorage } from './storage'
import { currentPhoto, getThing, kindOf, linksOf, photosOf, resolveWho } from './ops'
import { prefetchPhotos } from './photos'
import { KIND } from './schema'
import { byTogether, otherEnd, togetherWith } from './together'
import { viewsTotal } from './usage'

/*
 * Which previews are loaded before anybody sees them.
 *
 * - Only those that probably come next: the pictures of what is looked at, then those of what it is
 *   connected with, a few steps away. Never the whole library by itself: a page can't tell Wi-Fi
 *   from mobile data. The smallest ones (1 KB) reach further than the middle ones (20 to 30 KB).
 * - All of them only when somebody asks for it in the statistics (`allPreviews`).
 */

/** at most so many after each thing that is opened: about 200 KB, and half a megabyte */
export const MOST = { 64: 200, 400: 24 }
/** so many pictures of the thing itself, of each it is connected with, and of each of theirs */
const OF_EACH = [80, 10, 4]
/** so many connections are followed from the thing, and from each of those */
const STEPS = [12, 3]

/** The pictures of a thing: its profile picture, those opened most, then the newest. */
function picturesOf(doc: Y.Doc, id: string): Media[] {
  const face = photosOf(getThing(doc, id)).find((p) => p.current)?.media
  const worth = (m: Media) => (m.id === face ? Infinity : viewsTotal(doc, m.id))
  // only what is in memory: this looks at many things at once
  return mediaWith(doc, id, true)
    .filter((m) => m.preview === 'ok')
    .map((m) => ({ m, n: worth(m) }))
    .sort((a, b) => (a.n === b.n ? 0 : b.n - a.n))
    .map(({ m }) => m)
}

/** What somebody probably goes to from here, the closest first. */
function nextTo(doc: Y.Doc, id: string): string[] {
  const m = mediaOf(id)
  if (m) return m.links.map((l) => resolveWho(doc, l.thing))
  const t = getThing(doc, id)
  if (!t) return []
  if (kindOf(t) === KIND.event) {
    return [...eventsAbove(doc, eventOf(id, t)).map((e) => e.id), ...(['host', 'guest'] as const).flatMap((role) => eventPeople(doc, t, role).map((p) => p.id))]
  }
  const linked = [...new Set(linksOf(doc, id).map((l) => otherEnd(l, id)))], events = eventsOf(doc, id).map(({ event }) => event.id)
  if (kindOf(t) !== KIND.person) return [...linked, ...events.slice(0, 3)]
  const all = togetherWith(doc, id, mediaWith(doc, id, true)), others = [...new Set([...linked, ...all.keys()])]
  others.sort(byTogether(doc, id, all, others))
  // its latest events come after the closest people
  return [...others.slice(0, 6), ...events.slice(0, 3), ...others.slice(6)]
}

/** The pictures that are probably shown next after `ids` were opened, the most probable first. */
export function picturesSoon(doc: Y.Doc, ids: string[]): { pictures: Media[]; /** whom they belong to */ things: string[] } {
  const out = new Map<string, Media>(), been = new Set<string>()
  const all = () => ({ pictures: [...out.values()].slice(0, MOST[64]), things: [...been] })
  let now = ids.filter(Boolean)
  for (const [step, most] of OF_EACH.entries()) {
    const next: string[] = []
    for (const id of now) {
      if (been.has(id)) continue
      been.add(id)
      for (const m of picturesOf(doc, id).slice(0, most)) out.set(m.id, m)
      if (out.size >= MOST[64]) return all()
      if (step < STEPS.length) next.push(...nextTo(doc, id).filter((x) => !been.has(x)).slice(0, STEPS[step]))
    }
    now = next
  }
  return all()
}

let turn = 0
/** Loads what probably comes next. Whatever was still to come for the thing before is given up. */
export async function loadSoon(doc: Y.Doc, ids: string[]) {
  const mine = ++turn, over = () => mine !== turn || !navigator.onLine || savesData()
  await libraryKnown
  if (over()) return
  // what is shown right now comes first
  await afterShown()
  if (over()) return
  const { pictures: list, things } = picturesSoon(doc, ids)
  try {
    await prefetchPhotos(things.map((id) => currentPhoto(getThing(doc, id))).filter((x): x is string => !!x))
    for (const size of [64, 400] as const) {
      const left = await notHere(list.slice(0, MOST[size]), size), n = size === 64 ? AT_ONCE_OF[64] : 6
      while (left.length && !over()) {
        await loadPreviews(left.splice(0, n), size)
        await afterShown()
      }
    }
  } catch {
    /* no connection: they are loaded when they are shown */
  }
}

// ---------------------------------------------------------------- all of them, when somebody wants that

const ALL_KEY = 'allPreviews'
type All = { state: 'idle' | 'running' | 'done' | 'full' | 'failed'; done: number; total: number }
/** How far it is. `full`: the limit of this device is reached; `failed`: no connection, it goes on with the next start. */
export const useAllPreviews = create<All>(() => ({ state: 'idle', done: 0, total: 0 }))

/** Whether so much more would only push out other pictures again. */
async function isFull() {
  const { usage = 0, quota = 0 } = (await navigator.storage?.estimate?.().catch(() => undefined)) ?? {}
  return (quota > 0 && usage > quota * 0.75) || (limitNow() !== Infinity && (await deviceStorage()).files > limitNow() * 0.95)
}

/** Loads the two smaller previews of every picture, the newest first, one request after the other. */
export async function loadAllPreviews() {
  if (useAllPreviews.getState().state === 'running') return
  localStorage.setItem(ALL_KEY, '1')
  const set = (x: Partial<All>) => useAllPreviews.setState(x), stopped = () => useAllPreviews.getState().state !== 'running'
  set({ state: 'running', done: 0, total: 0 })
  try {
    await libraryKnown
    const left: Record<64 | 400, string[]> = { 64: [], 400: [] }
    const look = async (list: Media[]) => {
      for (const size of [64, 400] as const) left[size].push(...(await notHere(list, size)))
    }
    await look([...library().live].filter((m) => hasAll() || stays(m)).sort((a, b) => sortTime(b) - sortTime(a)))
    if (!hasAll()) for await (const page of photoPages({}, 2000)) await look(page)
    set({ total: left[64].length + left[400].length })
    let bytes = 0
    for (const size of [64, 400] as const)
      for (let i = 0; i < left[size].length; i += AT_ONCE_OF[size]) {
        await afterShown()
        if (stopped()) return
        // measuring takes a while: every 5 MB is enough
        if (size === 400 && (i === 0 || bytes > 5_000_000)) {
          bytes = 0
          if (await isFull()) return set({ state: 'full' }), localStorage.removeItem(ALL_KEY)
        }
        const ids = left[size].slice(i, i + AT_ONCE_OF[size])
        bytes += await loadPreviews(ids, size)
        set({ done: useAllPreviews.getState().done + ids.length })
      }
    if (stopped()) return
    localStorage.removeItem(ALL_KEY)
    set({ state: 'done' })
  } catch {
    if (!stopped()) set({ state: 'failed' })
  }
}
export function stopAllPreviews() {
  localStorage.removeItem(ALL_KEY)
  useAllPreviews.setState({ state: 'idle' })
}
/** The app was closed in between: goes on. */
export const goOnWithAll = () => void (localStorage.getItem(ALL_KEY) && loadAllPreviews())
