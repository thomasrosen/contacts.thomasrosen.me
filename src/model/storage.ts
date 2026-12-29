import { FACT_FILES, FILES, type LocalFile } from './aiLocalFiles'
import { dbBytes } from './dbBytes'
import { request } from '@/browser/page'
import type { DeviceStorage } from '@/browser/messages'
import { mainServer } from './servers'
import { storageInfo, type StorageInfo } from './sync'
import { tileStats } from './tiles'

/*
 * What takes how much space, for the statistics: on the server (database, pictures) and on this
 * device. The order of the parts is fixed: the same colour is always at the same place.
 */

export const LOCAL_PARTS = ['contacts', 'photos', 'photoData', 'search', 'faces', 'map', 'facts', 'similar', 'app', 'browser'] as const
export type LocalPart = (typeof LOCAL_PARTS)[number]
export type LocalStorage = { total: number; /** so much the browser still gives, or the limit of the app */ free?: number; parts: Record<LocalPart, number> }

/** The files of the models for this device (aiLocal.ts). They are only kept whole, so nothing has to be read. */
async function modelBytes() {
  const bytes = { facts: 0, similar: 0 }
  if (!(await caches.has('ai-local'))) return bytes
  const cache = await caches.open('ai-local')
  const sizes = (files: Record<string, LocalFile>) => new Map(Object.values(files).map((f) => [f.url, f.size]))
  const facts = sizes(FACT_FILES), similar = sizes(FILES)
  for (const req of await cache.keys()) {
    const size = facts.get(req.url)
    if (size) bytes.facts += size
    // also what is left of an earlier version
    else bytes.similar += similar.get(req.url) ?? (await (await cache.match(req))?.blob())?.size ?? 0
  }
  return bytes
}

/** The app itself: every other cache, which is what the service worker keeps for offline (an update that waits, too) and what reads PDFs. */
async function appBytes() {
  let bytes = 0
  for (const name of await caches.keys()) {
    if (name === 'ai-local') continue
    for (const res of await (await caches.open(name)).matchAll()) bytes += (await res.blob()).size
  }
  return bytes
}

/** What the server of this browser has, each kind on its own. */
export const deviceStorage = async (): Promise<DeviceStorage> => (await request('/device/storage')).json()

/** Everything this device stores, each under a name. A new database or cache has to be added here. */
export async function localStorageUse(): Promise<LocalStorage> {
  const none = () => 0
  const [server, vectors, faces, tiles, models, app, [usage = 0, quota]] = await Promise.all([
    deviceStorage(),
    dbBytes('ai-vectors').catch(none),
    Promise.all(['faceprints', 'voiceprints'].map((name) => dbBytes(name).catch(none))).then((all) => all.reduce((a, b) => a + b, 0)),
    tileStats().then((t) => t.bytes, none),
    modelBytes().catch(() => ({ facts: 0, similar: 0 })),
    appBytes().catch(none),
    navigator.storage?.estimate?.().then((e) => [e.usage ?? 0, e.quota], () => [0]) ?? [0],
  ])
  const parts = { contacts: server.document, photos: server.files, photoData: server.entries, search: server.texts + vectors, faces, map: tiles + server.geo, ...models, app }
  const known = Object.values(parts).reduce((n, b) => n + b, 0)
  // the browser only says how much it is in all: the rest is what it needs for its databases and what is deleted, but not freed yet
  const total = Math.max(usage, known), left = Math.min(quota ? quota - usage : Infinity, (Number(localStorage.getItem('storageLimit')) || Infinity) - total)
  return { total, ...(Number.isFinite(left) ? { free: Math.max(0, left) } : {}), parts: { ...parts, browser: Math.max(0, usage - known) } }
}

/** of each server its own: another one may be signed in to by now */
const last = () => `storageInfo ${mainServer().url}`.trim()
/** The server's numbers; without a connection the last ones known here. */
export async function serverStorageUse(): Promise<StorageInfo | null> {
  try {
    const info = await storageInfo()
    localStorage.setItem(last(), JSON.stringify(info))
    return info
  } catch {
    try {
      return JSON.parse(localStorage.getItem(last()) ?? 'null')
    } catch {
      return null
    }
  }
}
