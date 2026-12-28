import { ROOM } from './room'

/*
 * Until December 2026 the page kept everything itself (IndexedDB, the browser's cache). Now the
 * server of this browser does (src/browser), and loads all of it from the cloud: what is left of
 * the old way goes, once. Who is signed in, the language and the settings of this device stay.
 */

const MARK = 'browserServer'
const DATABASES = ['contacts-main', `contacts-${ROOM}`, 'media', 'mediaTiny', 'mediaTexts', 'geo-cache']
const CACHES = ['media-v1', 'media-big-v1', 'media-files-v1', 'media-sheets-v1', 'contact-photos-v1']
const KEYS = /^(mediaSince|mediaTextSince|geoSince|geoPending|usage|pendingPhotos|serverHas|lastSyncAt|previewTrying:.*)$/

export function freshStart() {
  if (localStorage.getItem(MARK)) return
  localStorage.setItem(MARK, '1')
  for (const name of DATABASES) indexedDB.deleteDatabase(name)
  for (const name of CACHES) void caches.delete(name).catch(() => {})
  for (const key of Object.keys(localStorage)) if (KEYS.test(key)) localStorage.removeItem(key)
}
