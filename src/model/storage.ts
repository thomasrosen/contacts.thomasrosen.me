import * as Y from 'yjs'
import { FACT_FILES, FILES, type LocalFile } from './aiLocalFiles'
import { geoBytes } from './geoCache'
import { mediaBytes } from './mediaStore'
import { photoCacheBytes } from './photos'
import { storageInfo, type StorageInfo } from './sync'
import { tileStats } from './tiles'

/*
 * What takes how much space, for the statistics: on the server (database, pictures) and on this
 * device. The order of the parts is fixed: the same colour is always at the same place.
 */

export type LocalPart = 'contacts' | 'photos' | 'map' | 'facts' | 'similar' | 'app' | 'other'
export type LocalStorage = { total: number; parts: { key: LocalPart; bytes: number }[] }

/** How much a model for this device takes (aiLocal.ts). Its files are only kept whole, so nothing has to be read. */
async function modelBytes(files: Record<string, LocalFile>) {
  if (!(await caches.has('ai-local'))) return 0
  const cache = await caches.open('ai-local'), there = new Set((await cache.keys()).map((r) => r.url))
  return Object.values(files).reduce((sum, f) => sum + (there.has(f.url) ? f.size : 0), 0)
}

/** The app itself: what the service worker keeps for offline, and what reads PDFs. */
async function appBytes() {
  let bytes = 0
  for (const name of await caches.keys()) {
    if (!name.includes('precache') && name !== 'pdf-reader') continue
    for (const res of await (await caches.open(name)).matchAll()) bytes += (await res.blob()).size
  }
  return bytes
}

export async function localStorageUse(doc: Y.Doc): Promise<LocalStorage> {
  const none = () => 0
  const [media, faces, tiles, geo, facts, similar, app, usage] = await Promise.all([
    mediaBytes().catch(none),
    photoCacheBytes().catch(none),
    tileStats().then((t) => t.bytes, none),
    geoBytes().catch(none),
    modelBytes(FACT_FILES).catch(none),
    modelBytes(FILES).catch(none),
    appBytes().catch(none),
    navigator.storage?.estimate?.().then((e) => e.usage ?? 0, none) ?? 0,
  ])
  const contacts = Y.encodeStateAsUpdate(doc).byteLength
  const known = contacts + media + faces + tiles + geo + facts + similar + app
  // the browser only knows the sum: the rest are the databases (entries of photos, texts for the search, faces) and room it did not free yet
  const parts: LocalStorage['parts'] = [
    { key: 'contacts', bytes: contacts },
    { key: 'photos', bytes: media + faces },
    { key: 'map', bytes: tiles + geo },
    { key: 'facts', bytes: facts },
    { key: 'similar', bytes: similar },
    { key: 'app', bytes: app },
    { key: 'other', bytes: Math.max(0, usage - known) },
  ]
  return { total: Math.max(usage, known), parts }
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
