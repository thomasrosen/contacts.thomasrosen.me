import { useSyncExternalStore } from 'react'
import type * as Y from 'yjs'
import { spotOn } from './faceOf'
import { facePrints, sameSpot } from './faces'
import { asShown, circleOf, hasPicture, spotsOf, turnOf, type Circle, type Media, type Shape, type Turn } from './media'
import { findMedia, hasAll, library } from './mediaStore'
import { frameBlob, mediaBlob } from './mediaPictures'
import { getThing, isDeleted, kindOf, resolveWho } from './ops'
import { KIND } from './schema'

/*
 * Who looks like whom. Every face gets a print (facePrint.ts); faces somebody gave a name to are
 * what the others are compared with, so it gets better with every name. All of it happens and
 * stays on this device: prints are never sent anywhere, and signing out deletes them.
 * Measured with 36 people of the LFW pictures and one named picture each: right in 97 of 100.
 */

const DB = 'faceprints'
/** Counts up with another model: older prints can't be compared with newer ones. */
const PRINT_VERSION = 1
/** from here on it is probably the same person; strangers are rarely above 0.37 */
const ALIKE = 0.38
/** surer: two faces nobody knows */
const SAME = 0.45

type Seen = Circle & { print: Float32Array | null }
type Entry = { id: string; v: number; seen: Seen[]; /** how the picture was turned then */ turn?: Turn }

const entries = new Map<string, Entry>()
let version = 0
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
/** Re-renders when another face can be compared. */
export const usePrintsVersion = () => useSyncExternalStore(subscribe, () => version)

/** Computers, iPhones and iPads; it is too much for most Android phones. */
export const canMatch = () => !/android/i.test(navigator.userAgent) && (navigator.hardwareConcurrency ?? 2) >= 4

let dbp: Promise<IDBDatabase> | null = null
const db = () =>
  (dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore('prints', { keyPath: 'id' })
    req.onsuccess = () => {
      // signing out deletes it
      req.result.onversionchange = () => req.result.close()
      resolve(req.result)
    }
    req.onerror = () => reject(req.error)
  }))
let loaded: Promise<void> | null = null
/** Reads what this device knows already (once). */
export const loadPrints = () =>
  (loaded ??= db()
    .then(
      (d) =>
        new Promise<void>((resolve, reject) => {
          const req = d.transaction('prints').objectStore('prints').getAll()
          req.onsuccess = () => {
            for (const e of req.result as Entry[]) if (e.v === PRINT_VERSION) entries.set(e.id, e)
            changed()
            resolve()
          }
          req.onerror = () => reject(req.error)
        }),
    )
    // no IndexedDB (private mode): works for this session
    .catch(() => {}))
function changed() {
  version++
  known = null
  listeners.forEach((f) => f())
}

const circles = (m: Media) => spotsOf(m).filter((s): s is Circle => s.t === 'circle')
/** What is known of a picture the way it is turned now. */
const seenIn = (m: Media) => {
  const e = entries.get(m.id)
  return e && (e.turn ?? 0) === turnOf(m) ? e.seen : []
}
const seenAt = (m: Media, s: Shape) => (s.t === 'circle' ? seenIn(m).find((x) => sameSpot(x, s, m)) : undefined)
/** Faces of a picture this device has no print of yet. */
export const unseen = (m: Media) => (hasPicture(m) ? circles(m).filter((s) => !seenAt(m, s)) : [])

/** What the faces at these spots look like, in a video each on its own picture; null when it can't be done now. */
export async function printsAt(m: Media, spots: Circle[]): Promise<(Float32Array | null)[] | null> {
  const out: (Float32Array | null)[] = spots.map(() => null)
  for (const at of new Set(spots.map((s) => s.at))) {
    const here = spots.flatMap((s, i) => (s.at === at ? [i] : [])), blob = await (at === undefined ? mediaBlob(m, 1600) : frameBlob(m, at))
    if (!blob) return null
    const prints = await facePrints(blob, here.map((i) => spots[i]))
    here.forEach((i, n) => (out[i] = prints[n] ?? null))
  }
  return out
}

const busy = new Map<string, Promise<boolean>>()
/** Makes the prints of all faces in a picture; false when it can't be done now. */
export function describeFaces(m: Media): Promise<boolean> {
  let p = busy.get(m.id)
  if (!p) {
    p = (async () => {
      await loadPrints()
      const spots = unseen(m)
      if (!spots.length) return true
      const prints = await printsAt(m, spots)
      if (!prints) return false
      // spots that were moved away are forgotten
      const kept = seenIn(m).filter((x) => circles(m).some((s) => sameSpot(x, s, m)))
      const entry: Entry = { id: m.id, v: PRINT_VERSION, turn: turnOf(m), seen: [...kept, ...spots.map((s, i) => ({ ...circleOf(s), print: prints[i] ?? null }))] }
      entries.set(m.id, entry)
      changed()
      await db()
        .then((d) => d.transaction('prints', 'readwrite').objectStore('prints').put(entry))
        .catch(() => {})
      return true
    })()
      .catch((err) => (console.error('prints', err), false))
      .finally(() => busy.delete(m.id))
    busy.set(m.id, p)
  }
  return p
}

export const likeness = (a: Float32Array, b: Float32Array) => {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i]
  return sum
}

/** Who is where in a picture. */
export function namedFaces(doc: Y.Doc, m: Media): { who: string; at: Circle }[] {
  return [...new Set(m.links.flatMap((l) => (l.thing ? resolveWho(doc, l.thing) : [])))].flatMap((who) => {
    const t = getThing(doc, who), at = t && !isDeleted(t) && kindOf(t) === KIND.person ? spotOn(doc, m, who) : undefined
    return at?.t === 'circle' ? [{ who, at }] : []
  })
}

/** Named faces of photos that are not in memory, as they were when the app was opened: who, on which photo. */
let olderNamed: { who: string; m: string; print: Float32Array }[] | null = null
async function readOlder(doc: Y.Doc) {
  olderNamed = []
  const { live } = library(), here = new Set(live.map((m) => m.id)), ids = [...entries.keys()].filter((id) => !here.has(id)), found: typeof olderNamed = []
  for (let i = 0; i < ids.length; i += 500)
    for (const m of (await findMedia({ ids: ids.slice(i, i + 500), trash: false, limit: 500 })).entries)
      for (const { who, at } of namedFaces(doc, asShown(m))) {
        const print = seenAt(asShown(m), at)?.print
        if (print) found.push({ who, m: m.id, print })
      }
  olderNamed = found
  changed()
}

let known: { lib: Media[]; people: Map<string, { m: string; print: Float32Array }[]> } | null = null
function people(doc: Y.Doc) {
  const { live } = library()
  if (known?.lib !== live) {
    const map: NonNullable<typeof known>['people'] = new Map()
    // added to the same list: a new one each time takes ever longer with hundreds of pictures of somebody
    const add = (who: string, x: { m: string; print: Float32Array }) => {
      const list = map.get(who)
      if (list) list.push(x)
      else map.set(who, [x])
    }
    for (const m of live) {
      if (!entries.has(m.id)) continue
      for (const { who, at } of namedFaces(doc, m)) {
        const print = seenAt(m, at)?.print
        if (print) add(who, { m: m.id, print })
      }
    }
    if (!hasAll()) {
      if (!olderNamed) void readOlder(doc).catch((err) => console.error('faces', err))
      const here = new Set(live.map((m) => m.id))
      for (const { who, m, print } of olderNamed ?? []) if (!here.has(m)) add(who, { m, print })
    }
    known = { lib: live, people: map }
  }
  return known.people
}

/** How many pictures there are to compare somebody with. */
export const comparable = (doc: Y.Doc, who: string) => people(doc).get(who)?.length ?? 0

/** Whom the face at that spot looks like, most alike first. */
export function lookalikes(doc: Y.Doc, m: Media, at: Shape): string[] {
  const print = seenAt(m, at)?.print
  if (!print) return []
  return [...people(doc)]
    .map(([who, list]) => ({ who, much: Math.max(...list.map((x) => (x.m === m.id ? -1 : likeness(x.print, print)))) }))
    .filter((x) => x.much >= ALIKE)
    .sort((a, b) => b.much - a.much)
    .map((x) => x.who)
}

/** Whom these faces of a picture from elsewhere look like most, each once. */
export async function whoIs(doc: Y.Doc, faces: (Float32Array | null)[]): Promise<string[]> {
  await loadPrints()
  return [...new Set(faces.flatMap((print) => {
    let best = '', much = ALIKE
    if (print) for (const [who, list] of people(doc)) for (const x of list) {
      const now = likeness(x.print, print)
      if (now >= much) [best, much] = [who, now]
    }
    return best ? [best] : []
  }))]
}

/** The same order, but faces that are probably the same person stand next to each other. */
export function bySamePerson<T extends { m: Media; shape: Shape }>(spots: T[]): T[] {
  const groups: { sum: Float32Array | null; list: T[] }[] = []
  for (const s of spots) {
    const print = seenAt(s.m, s.shape)?.print ?? null
    let best: (typeof groups)[number] | undefined, much = SAME
    if (print)
      for (const g of groups) {
        const now = g.sum ? likeness(g.sum, print) / (Math.sqrt(likeness(g.sum, g.sum)) || 1) : 0
        if (now >= much) [best, much] = [g, now]
      }
    if (best) {
      best.list.push(s)
      best.sum = best.sum!.map((x, i) => x + print![i])
    } else groups.push({ sum: print, list: [s] })
  }
  return groups.flatMap((g) => g.list)
}
