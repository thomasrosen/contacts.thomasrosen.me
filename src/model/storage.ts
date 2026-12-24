import * as Y from 'yjs'
import { geoBytes } from './geoCache'
import { mediaBytes } from './mediaStore'
import { photoCacheBytes } from './photos'
import { storageInfo, type StorageInfo } from './sync'
import { tileStats } from './tiles'

/*
 * What takes how much space, for the statistics: on the server (database, pictures) and on this
 * device. The order of the parts is fixed: the same colour is always at the same place.
 */

export type LocalPart = 'contacts' | 'photos' | 'map' | 'app'
export type LocalStorage = { total: number; parts: { key: LocalPart; bytes: number }[] }

export async function localStorageUse(doc: Y.Doc): Promise<LocalStorage> {
  const none = () => 0
  const [media, faces, tiles, geo, usage] = await Promise.all([
    mediaBytes().catch(none),
    photoCacheBytes().catch(none),
    tileStats().then((t) => t.bytes, none),
    geoBytes().catch(none),
    navigator.storage?.estimate?.().then((e) => e.usage ?? 0, none) ?? 0,
  ])
  const contacts = Y.encodeStateAsUpdate(doc).byteLength
  const known = contacts + media + faces + tiles + geo
  // the browser only knows the sum: what is not counted above is the app itself
  const parts: LocalStorage['parts'] = [
    { key: 'contacts', bytes: contacts },
    { key: 'photos', bytes: media + faces },
    { key: 'map', bytes: tiles + geo },
    { key: 'app', bytes: Math.max(0, usage - known) },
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
