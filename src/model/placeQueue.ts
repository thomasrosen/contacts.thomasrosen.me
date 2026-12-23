import type * as Y from 'yjs'
import { create } from 'zustand'
import { hasParts } from './address'
import { addProp, getThing, propsOf } from './ops'
import { Busy, findPlace } from './placeFind'
import { formatGeo, placeInfo, setSpot } from './places'
import type { ToFind } from './placesImport'

/*
 * After an import: looks up the exact spot of every place, one after the other (OpenStreetMap
 * allows one question per second), while the app is open. Kept on this device, so it goes on where
 * it was; what is not found stays roughly where it is.
 */

const KEY = 'placeQueue'
type Stored = { total: number; todo: ToFind[] }
const read = (): Stored => {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored) ?? { total: 0, todo: [] }
  } catch {
    return { total: 0, todo: [] }
  }
}
const write = (s: Stored) => {
  if (s.todo.length) localStorage.setItem(KEY, JSON.stringify(s))
  else localStorage.removeItem(KEY)
  usePlaceQueue.setState({ total: s.todo.length ? s.total : 0, done: s.total - s.todo.length })
}

export const usePlaceQueue = create<{ done: number; total: number }>(() => {
  const s = read()
  return { total: s.todo.length ? s.total : 0, done: s.total - s.todo.length }
})

export function enqueuePlaces(items: ToFind[]) {
  if (!items.length) return
  const s = read()
  write({ total: (s.todo.length ? s.total : 0) + items.length, todo: [...s.todo, ...items] })
}
export const stopPlaceQueue = () => write({ total: 0, todo: [] })

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done) => {
    const t = setTimeout(done, ms)
    signal.addEventListener('abort', () => (clearTimeout(t), done()), { once: true })
  })

async function work(doc: Y.Doc, user: string, key: string, signal: AbortSignal) {
  let failures = 0
  while (!signal.aborted) {
    const [item] = read().todo
    if (!item) return
    const started = Date.now()
    const still = () => {
      const t = getThing(doc, item.id)
      return t && !t.get('deletedAt') && placeInfo(doc, item.id, t).rough ? t : null
    }
    try {
      const hit = still() ? await findPlace(item, key) : null
      if (signal.aborted) return
      // somebody may have moved it in the meantime
      const t = still()
      if (hit && t)
        doc.transact(() => {
          setSpot(doc, user, t, formatGeo(hit.geo))
          if (hasParts(hit.parts) && !propsOf(t, 'adr').length) addProp(doc, user, t, 'adr', { extra: { ...hit.parts } as Record<string, string> })
        })
      failures = 0
    } catch (e) {
      if (e instanceof Busy || !navigator.onLine || ++failures < 3) {
        await sleep(e instanceof Busy ? e.wait : 5000 * Math.max(1, failures), signal)
        continue
      }
      failures = 0
    }
    // read again: an import may have added some, or the queue was stopped
    const s = read()
    write({ ...s, todo: s.todo.filter((x) => x.id !== item.id) })
    await sleep(Math.max(0, 1100 - (Date.now() - started)), signal)
  }
}

/** Works in one tab only; returns how to stop it. */
export function runPlaceQueue(doc: Y.Doc, user: string, key: string): () => void {
  const ctrl = new AbortController()
  const run = () => work(doc, user, key, ctrl.signal)
  if (navigator.locks) navigator.locks.request(KEY, { signal: ctrl.signal }, run).catch(() => {})
  else void run()
  return () => ctrl.abort()
}
