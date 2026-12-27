import { tr } from '../i18n'
import { IndexeddbPersistence } from 'y-indexeddb'
import YProvider from 'y-partyserver/provider'
import * as Y from 'yjs'
import { keepConflictLosers } from './conflicts'
import { runMigrations } from './migrations'
import { ROOM } from './room'
import { decodeUpdates } from './updates'
import { clearGeoCache } from './geoCache'
import { clearMedia } from './mediaStore'
import { clearTiles } from './tiles'

export { ROOM }

export const DB_NAME = `contacts-${ROOM}`
/** Local copies of earlier rooms: deleted so they can never be synced into the new one. */
const OLD_DB_NAMES = ['contacts-main']
for (const name of OLD_DB_NAMES) indexedDB.deleteDatabase(name)

/**
 * Local-first setup:
 * 1. IndexedDB holds the full document on this device (works offline, survives reloads).
 * 2. The YProvider syncs with the Durable Object whenever online and replays offline edits.
 * 3. Schema migrations run on the server only (see migrate.ts); a device with an old local copy
 *    shows the new format as soon as it has synced once.
 */
function startSync(key: string) {
  const doc = new Y.Doc()
  // a plain field edited on two devices at once: the value that lost goes into its history
  keepConflictLosers(doc)
  return startSyncWith(doc, new IndexeddbPersistence(DB_NAME, doc), key)
}

function startSyncWith(doc: Y.Doc, local: IndexeddbPersistence, key: string) {
  const provider = new YProvider(window.location.host, ROOM, doc, {
    party: 'address-book',
    protocol: window.location.protocol === 'https:' ? 'wss' : 'ws',
    params: { key },
    maxBackoffTime: 5000,
    // Connect only once the local copy is loaded: otherwise loading it from IndexedDB looks like a
    // big local edit and the whole document is uploaded again on every page load, and the
    // handshake would ask the server for everything instead of only what this device is missing.
    connect: false,
  })
  void local.whenSynced.then(() => {
    if (current?.provider === provider) provider.connect() // not if replaced or signed out meanwhile
  })
  const status = { lastSyncAt: Number(localStorage.getItem('lastSyncAt')) || 0 }
  const mark = () => {
    status.lastSyncAt = Date.now()
    try {
      localStorage.setItem('lastSyncAt', String(status.lastSyncAt))
    } catch {
      /* ignore */
    }
  }
  provider.on('sync', (synced: boolean) => synced && mark())
  doc.on('update', (_u: Uint8Array, origin: unknown) => origin === provider && mark())
  return { doc, local, provider, key, status }
}
export type Sync = ReturnType<typeof startSync>

let current: Sync | null = null

/** One sync instance per page (survives React StrictMode double effects). */
export function getSync(key: string): Sync {
  if (current?.key !== key) {
    current?.provider.destroy() // e.g. after a password change: keep the document, reconnect with the new key
    current = current ? startSyncWith(current.doc, current.local, key) : startSync(key)
  }
  // dev only: lets tests simulate going offline via the console
  if (import.meta.env.DEV) (window as unknown as { __sync: Sync }).__sync = current
  return current
}

const api = (key: string, path: string) => `/parties/address-book/${ROOM}${path}?key=${encodeURIComponent(key)}`

export type BackupInfo = { id: number; createdAt: number; size: number }

export async function listBackups(key: string): Promise<BackupInfo[]> {
  const res = await fetch(api(key, '/backups'))
  if (!res.ok) throw new Error(tr('sync.backups-unreachable', { status: res.status }))
  return res.json()
}

/** When each API key was last used, by its id. */
export async function apiKeyUse(key: string): Promise<Record<string, number>> {
  const res = await fetch(api(key, '/api-keys'))
  return res.ok ? res.json() : {}
}

/** Load a server backup into a separate, read-only Y.Doc. */
export async function loadBackup(key: string, id: number): Promise<Y.Doc> {
  const res = await fetch(api(key, `/backups/${id}`))
  if (!res.ok) throw new Error(tr('sync.backup-not-loadable', { status: res.status }))
  const doc = new Y.Doc()
  for (const u of decodeUpdates(new Uint8Array(await res.arrayBuffer()))) Y.applyUpdate(doc, u)
  await runMigrations(doc) // older backups use an older schema; this is a throw-away copy
  return doc
}

export type StorageInfo = {
  databaseBytes: number
  document: number
  photos: { n: number; bytes: number }
  /** the library's files with their previews; n: all, pictures: only the photos */
  media?: { n: number; pictures: number; bytes: number; limitBytes: number }
  backups: { n: number; bytes: number }
  geo?: { n: number; bytes: number }
  limitBytes: number
}
export async function storageInfo(key: string): Promise<StorageInfo> {
  const res = await fetch(api(key, '/storage'))
  if (!res.ok) throw new Error(tr('sync.unreachable', { status: res.status }))
  return res.json()
}

export const currentSync = () => current

/** True once this device has exchanged its state with the server (tries to connect, waits up to timeoutMs). */
export function waitForSync(timeoutMs = 6000): Promise<boolean> {
  const s = current
  if (!s) return Promise.resolve(true)
  if (s.provider.wsconnected && s.provider.synced) return Promise.resolve(true)
  if (!s.provider.shouldConnect) void s.local.whenSynced.then(() => {
      if (current === s) s.provider.connect()
    })
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer)
      s.provider.off('sync', onSync)
      resolve(ok)
    }
    const onSync = (synced: boolean) => synced && s.provider.wsconnected && done(true)
    const timer = setTimeout(() => done(false), timeoutMs)
    s.provider.on('sync', onSync)
  })
}

/**
 * Every change is stored on this device as it is made. This checks it, and stores what may be missing;
 * false: it can't be stored here (no IndexedDB, no room left).
 */
export async function keepDocument(): Promise<boolean> {
  const s = current
  if (!s) return true
  const db = s.local.db as IDBDatabase | null
  if (!db) return false
  try {
    const stored = await new Promise<Uint8Array[]>((resolve, reject) => {
      const req = db.transaction('updates').objectStore('updates').getAll() as IDBRequest<Uint8Array[]>
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    const has = stored.length ? Y.encodeStateVectorFromUpdate(Y.mergeUpdates(stored)) : undefined
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('updates', 'readwrite')
      // also all deletions, which the state vector says nothing about
      tx.objectStore('updates').add(Y.encodeStateAsUpdate(s.doc, has))
      tx.oncomplete = () => resolve()
      tx.onerror = tx.onabort = () => reject(tx.error)
    })
    return true
  } catch {
    return false
  }
}

async function deleteLocalDocument() {
  if (current) {
    current.provider.destroy()
    await current.local.clearData() // deletes the IndexedDB database
    current.doc.destroy()
    current = null
  }
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME)
    req.onsuccess = req.onerror = req.onblocked = () => resolve()
  })
}

/** Throw away this device's copy of the address book and load it fresh from the server (stays signed in). */
export async function reloadFromServer() {
  await deleteLocalDocument()
  localStorage.removeItem('lastSyncAt')
}

/**
 * Sign out: delete everything this device stores locally (document, photos, caches, settings).
 * The server keeps everything.
 */
export async function signOutAndWipe() {
  await deleteLocalDocument().catch(() => {})
  await clearGeoCache().catch(() => {})
  await clearMedia().catch(() => {})
  await clearTiles().catch(() => {})
  for (const name of await caches.keys()) await caches.delete(name)
  for (const reg of (await navigator.serviceWorker?.getRegistrations?.()) ?? []) await reg.unregister()
  localStorage.clear()
  sessionStorage.clear()
}
