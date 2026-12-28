import * as Y from 'yjs'
import { FACT_FILES, FILES, type LocalFile } from './aiLocalFiles'
import { dbBytes } from './dbBytes'
import { geoBytes } from './geoCache'
import { BIG_CACHE, CACHE, FILE_CACHE, SHEET_CACHE } from './mediaKeep'
import { mediaBytes } from './mediaStore'
import { CACHE as FACES_CACHE, photoCacheBytes } from './photos'
import { DB_NAME, storageInfo, type StorageInfo } from './sync'
import { tileStats } from './tiles'

/*
 * What takes how much space, for the statistics: on the server (database, pictures) and on this
 * device. The order of the parts is fixed: the same colour is always at the same place.
 */

export const LOCAL_PARTS = ['contacts', 'photos', 'photoData', 'search', 'faces', 'map', 'facts', 'similar', 'app', 'browser'] as const
export type LocalPart = (typeof LOCAL_PARTS)[number]
export type LocalStorage = { total: number; parts: Record<LocalPart, number> }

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

const COUNTED = [CACHE, BIG_CACHE, FILE_CACHE, SHEET_CACHE, FACES_CACHE, 'ai-local']
/** The app itself: every other cache, which is what the service worker keeps for offline (an update that waits, too) and what reads PDFs. */
async function appBytes() {
  let bytes = 0
  for (const name of await caches.keys()) {
    if (COUNTED.includes(name)) continue
    for (const res of await (await caches.open(name)).matchAll()) bytes += (await res.blob()).size
  }
  return bytes
}

/** Everything this device stores, each under a name. A new database or cache has to be added here. */
export async function localStorageUse(doc: Y.Doc): Promise<LocalStorage> {
  const none = () => 0
  const [stored, media, profile, photoData, texts, vectors, faces, tiles, geo, models, app, usage] = await Promise.all([
    dbBytes(DB_NAME).catch(none),
    mediaBytes().catch(none),
    photoCacheBytes().catch(none),
    // the files in it, which are still to be sent, count as photos
    dbBytes('media', ['entries', 'ops']).catch(none),
    dbBytes('mediaTexts').catch(none),
    dbBytes('ai-vectors').catch(none),
    dbBytes('faceprints').catch(none),
    tileStats().then((t) => t.bytes, none),
    geoBytes().catch(none),
    modelBytes().catch(() => ({ facts: 0, similar: 0 })),
    appBytes().catch(none),
    navigator.storage?.estimate?.().then((e) => e.usage ?? 0, none) ?? 0,
  ])
  const parts = { contacts: stored || Y.encodeStateAsUpdate(doc).byteLength, photos: media + profile, photoData, search: texts + vectors, faces, map: tiles + geo, ...models, app }
  const known = Object.values(parts).reduce((n, b) => n + b, 0)
  // the browser only says how much it is in all: the rest is what it needs for its databases and what is deleted, but not freed yet
  return { total: Math.max(usage, known), parts: { ...parts, browser: Math.max(0, usage - known) } }
}

const LAST = 'storageInfo'
/** The server's numbers; without a connection the last ones known here. */
export async function serverStorageUse(key: string): Promise<StorageInfo | null> {
  try {
    const info = await storageInfo(key)
    localStorage.setItem(LAST, JSON.stringify(info))
    return info
  } catch {
    try {
      return JSON.parse(localStorage.getItem(LAST) ?? 'null')
    } catch {
      return null
    }
  }
}
