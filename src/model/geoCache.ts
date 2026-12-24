import { useSyncExternalStore } from 'react'
import { GEO_VERSION, type GeoEntry } from './geoData'
import { ROOM } from './room'

/*
 * The map data on this device: IndexedDB (`geo-cache`), mirrored from the server's `geo` table.
 * Every device downloads everything there is (it is small, see geoData.ts) so the map works
 * offline. New entries are stored here first and uploaded right away (or once back online).
 */

const DB = 'geo-cache'
const STORE = 'entries'
const SINCE_KEY = 'geoSince'
const PENDING_KEY = 'geoPending'

const entries = new Map<string, GeoEntry>()
let version = 0
let loaded: Promise<void> | null = null
const listeners = new Set<() => void>()
const notify = () => {
  version++
  listeners.forEach((f) => f())
}

let accessKey = ''
export const setGeoKey = (key: string) => {
  accessKey = key
}
const api = (path: string) => `/parties/address-book/${ROOM}${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(accessKey)}`

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
let dbp: Promise<IDBDatabase> | null = null
const db = () => (dbp ??= openDb())

async function idbPut(list: GeoEntry[]) {
  if (!list.length) return
  const d = await db()
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite')
    for (const e of list) tx.objectStore(STORE).put(e)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

/** Reads what this device has (once). */
export function loadGeo() {
  loaded ??= (async () => {
    try {
      const d = await db()
      const all = await new Promise<GeoEntry[]>((resolve, reject) => {
        const req = d.transaction(STORE).objectStore(STORE).getAll()
        req.onsuccess = () => resolve(req.result as GeoEntry[])
        req.onerror = () => reject(req.error)
      })
      for (const e of all) if (e.v === GEO_VERSION) entries.set(e.key, e)
      notify()
    } catch {
      /* no IndexedDB (private mode): the map works with what is downloaded this session */
    }
  })()
  return loaded
}

/** How much the outlines of streets and places take on this device (about). */
export async function geoBytes() {
  await loadGeo()
  let bytes = 0
  for (const e of entries.values()) bytes += JSON.stringify(e).length
  return bytes
}

export const geoEntry = (key: string) => entries.get(key)
export const geoEntries = () => entries
/** Re-renders when map data arrives. */
export function useGeoVersion() {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    () => version,
  )
}
export const onGeoChanged = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}

const pending = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY) ?? '[]')
  } catch {
    return []
  }
}
const setPending = (keys: string[]) => localStorage.setItem(PENDING_KEY, JSON.stringify(keys))

async function upload(e: GeoEntry) {
  const res = await fetch(api(`/geo/${encodeURIComponent(e.key)}`), { method: 'PUT', body: JSON.stringify(e), headers: { 'content-type': 'application/json' } })
  if (!res.ok) throw new Error(String(res.status))
}

/** Stores an entry here and on the server (later, if offline). */
export async function saveGeo(e: GeoEntry) {
  entries.set(e.key, e)
  notify()
  await idbPut([e]).catch(() => {})
  try {
    await upload(e)
  } catch {
    setPending([...new Set([...pending(), e.key])])
  }
}

let syncing: Promise<void> | null = null
/** Downloads what others added since the last time, uploads what is still waiting. */
export function syncGeo() {
  syncing ??= (async () => {
    await loadGeo()
    try {
      for (const key of pending()) {
        const e = entries.get(key)
        if (e) await upload(e)
        setPending(pending().filter((k) => k !== key))
      }
      let since = Number(localStorage.getItem(SINCE_KEY) ?? 0) || 0
      for (let page = 0; page < 100; page++) {
        const res = await fetch(api(`/geo?since=${since}`))
        if (!res.ok) break
        const data = (await res.json()) as { until: number; more: boolean; entries: GeoEntry[] }
        const fresh = data.entries.filter((e) => e.v === GEO_VERSION && (entries.get(e.key)?.at ?? 0) <= e.at)
        for (const e of fresh) entries.set(e.key, e)
        await idbPut(fresh).catch(() => {})
        since = data.until
        localStorage.setItem(SINCE_KEY, String(since))
        if (fresh.length) notify()
        if (!data.more) break
      }
    } catch {
      /* offline: next time */
    }
  })().finally(() => {
    syncing = null
  })
  return syncing
}

export function geoStats() {
  let bytes = 0, missing = 0
  for (const e of entries.values()) {
    bytes += JSON.stringify(e).length
    if (e.missing) missing++
  }
  return { n: entries.size, missing, bytes }
}

export async function clearGeoCache() {
  entries.clear()
  localStorage.removeItem(SINCE_KEY)
  localStorage.removeItem(PENDING_KEY)
  dbp = null
  loaded = null
  await new Promise<void>((r) => {
    const req = indexedDB.deleteDatabase(DB)
    req.onsuccess = req.onerror = req.onblocked = () => r()
  })
  notify()
}
