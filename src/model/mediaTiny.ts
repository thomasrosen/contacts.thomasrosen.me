import type { Packed } from '../server/pack'
import { openedAgain, type Opened } from '../server/keep'
import { dbBytes } from './dbBytes'

/*
 * What this device has of every picture, and what it knows of those that were opened. In a database
 * of its own: hundreds of thousands of small pictures, one after the other, are far quicker in there
 * than each as a file in the browser's cache.
 *
 * - tiny:   the smallest preview of each picture (about 1 KB), so that nothing is ever just grey
 * - opened: how often each file was opened on this device; decides what stays here (src/server/keep.ts)
 */

export const TINY_DB = 'mediaTiny'
type Tiny = { type: string; data: Uint8Array<ArrayBuffer> }

let dbp: Promise<IDBDatabase> | null = null
const db = () =>
  (dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(TINY_DB, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('tiny')
      req.result.createObjectStore('opened')
    }
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close()
      resolve(req.result)
    }
    req.onerror = () => reject(req.error)
  }))
const done = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
async function write(store: 'tiny' | 'opened', f: (s: IDBObjectStore) => void) {
  const tx = (await db()).transaction(store, 'readwrite')
  f(tx.objectStore(store))
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
}

const here = new Set<string>()
const counts = new Map<string, Opened>()
let loading: Promise<void> | null = null
/** Reads what there is (once). Without IndexedDB (private mode) there is nothing, and nothing is kept. */
export const loadTiny = () =>
  (loading ??= (async () => {
    const tx = (await db()).transaction(['tiny', 'opened']), opened = tx.objectStore('opened')
    const [ids, keys, values] = await Promise.all([done(tx.objectStore('tiny').getAllKeys()), done(opened.getAllKeys()), done<Opened[]>(opened.getAll())])
    for (const id of ids) here.add(String(id))
    // what was opened meanwhile counts too
    keys.forEach((id, i) => counts.set(String(id), counts.has(String(id)) ? openedAgain(values[i], Date.now()) : values[i]))
  })().catch(() => {}))

export const hasTiny = (id: string) => here.has(id)
export async function tinyOf(id: string): Promise<Blob | null> {
  await loadTiny()
  if (!here.has(id)) return null
  const x = await done<Tiny | undefined>((await db()).transaction('tiny').objectStore('tiny').get(id)).catch(() => undefined)
  return x ? new Blob([x.data], { type: x.type }) : null
}
export async function keepTiny(list: Packed[]) {
  await loadTiny()
  await write('tiny', (s) => list.forEach(({ id, type, data }) => s.put({ type, data } satisfies Tiny, id)))
  for (const { id } of list) here.add(id)
}
/** The files are gone for good. */
export async function dropTiny(ids: string[]) {
  const known = ids.filter((id) => here.delete(id)), opened = ids.filter((id) => counts.delete(id))
  if (known.length) await write('tiny', (s) => known.forEach((id) => s.delete(id))).catch(() => {})
  if (opened.length) await write('opened', (s) => opened.forEach((id) => s.delete(id))).catch(() => {})
}

/** Somebody opened a file on this device, of whatever kind. */
export function countOpened(id: string) {
  const next = openedAgain(counts.get(id), Date.now())
  counts.set(id, next)
  void loadTiny().then(() => write('opened', (s) => s.put(counts.get(id) ?? next, id))).catch(() => {})
}
export const openedOf = (id: string) => counts.get(id)

export const tinyBytes = () => dbBytes(TINY_DB)
export async function clearTiny() {
  const d = await dbp?.catch(() => null)
  d?.close()
  dbp = loading = null
  here.clear()
  counts.clear()
}
