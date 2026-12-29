import { useSyncExternalStore } from 'react'
import { builtIn } from './countries'
import { GEO_VERSION, type GeoEntry } from './geoData'
import { ask, jsonBody, onServer, request } from '@/browser/page'

/*
 * The map data on this page. This browser's server has all there is (it is small, see geoData.ts),
 * so the map works offline; new entries go there first, and from there to the cloud.
 */

const entries = new Map<string, GeoEntry>()
let version = 0
let loaded: Promise<void> | null = null
const listeners = new Set<() => void>()
const notify = () => {
  version++
  listeners.forEach((f) => f())
}

/** up to where this page has everything */
let since = 0
let syncing: Promise<void> | null = null
/** What others added since the last time. */
export const syncGeo = (): Promise<void> =>
  (syncing ??= (async () => {
    for (let more = true; more; ) {
      const page = (await (await request(`/geo?since=${since}`)).json()) as { until: number; more: boolean; entries: GeoEntry[] }
      const fresh = page.entries.filter((e) => e.v === GEO_VERSION && (entries.get(e.key)?.at ?? 0) <= e.at)
      for (const e of fresh) entries.set(e.key, e)
      since = page.until
      more = page.more
      if (fresh.length) notify()
    }
  })()
    .catch((err) => console.error('geo', err))
    .finally(() => (syncing = null)))
/** Reads what this browser has (once). */
export const loadGeo = () => (loaded ??= syncGeo())
onServer('ready', () => loaded && void syncGeo())

export const geoEntry = (key: string) => entries.get(key)
/** The same to be shown: a country or a big town the map has not loaded is known roughly by the app itself. */
export const shownEntry = (key: string) => {
  const e = entries.get(key)
  return e && !e.missing ? e : (builtIn(key) ?? e)
}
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

/** Stores an entry, for all devices. */
export async function saveGeo(e: GeoEntry) {
  entries.set(e.key, e)
  notify()
  await ask(`/geo/${encodeURIComponent(e.key)}`, { ...jsonBody(e), method: 'PUT' })
}

export function geoStats() {
  let bytes = 0, missing = 0
  for (const e of entries.values()) {
    bytes += JSON.stringify(e).length
    if (e.missing) missing++
  }
  return { n: entries.size, missing, bytes }
}
