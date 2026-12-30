import { tr } from '../i18n'
import * as Y from 'yjs'
import { ask, forgetAll, jsonBody, request, serverState } from '@/browser/page'
import { BookProvider } from '@/browser/provider'
import { download } from '../lib/download'
import { isBeforeAreas, toAreas } from './areas/move'
import { keepConflictLosers } from './conflicts'
import { freshStart } from './freshStart'
import { runMigrations } from './migrations'
import { ROOM } from './room'
import { leave } from './door'
import { forgetSessions, mainServer, sources } from './servers'
import { SESSIONS } from './sessionStore'
import { clearTiles } from './tiles'
import { decodeUpdates } from './updates'
import type { Used } from '../server/homes'

export { ROOM }

/**
 * Local-first setup:
 * 1. The server of this browser (src/browser) has everything: the address book, the library, texts,
 *    map data. It works offline and brings itself up to date with the cloud whenever it can.
 * 2. The page only asks that one. The document of the address book is in memory here and kept the
 *    same as there (`BookProvider`).
 * 3. Schema migrations run in the cloud only (see migrations.ts).
 */
function startSync(since: string) {
  const doc = new Y.Doc()
  // a plain field edited on two devices at once: the value that lost goes into its history
  keepConflictLosers(doc)
  const provider = new BookProvider(doc)
  const status = { lastSyncAt: 0 }
  // ready: this browser has loaded everything once, now or some time ago
  const local = { synced: false, whenSynced: Promise.resolve() }
  local.whenSynced = new Promise<void>((resolve) => {
    provider.on('state', () => {
      const peers = serverState()?.peers ?? []
      status.lastSyncAt = Math.max(0, ...peers.map((p) => p.lastSyncAt))
      if (local.synced || !provider.here || !peers.some((p) => p.loaded)) return
      local.synced = true
      resolve()
    })
  })
  const sync = { doc, local, provider, since, status }
  provider.connect(since, since === 'old')
  return sync
}
export type Sync = ReturnType<typeof startSync>

let current: Sync | null = null

/** One sync instance per page (survives React StrictMode double effects). */
export function getSync(since = current?.since ?? ''): Sync {
  if (!current) {
    freshStart()
    current = startSync(since)
  } else if (current.since !== since) {
    // signed in again: the document stays
    current = { ...current, since }
    current.provider.connect(since)
  }
  // dev only: lets tests simulate going offline via the console
  if (import.meta.env.DEV) (window as unknown as { __sync: Sync }).__sync = current
  return current
}

export type BackupInfo = { id: number; createdAt: number; size: number }

const reached = async (path: string, text: (status: number) => string) => {
  const res = await ask(path)
  if (!res.ok) throw new Error(text(res.status))
  return res
}

export async function listBackups(): Promise<BackupInfo[]> {
  return (await reached('/backups', (status) => tr('sync.backups-unreachable', { status }))).json()
}

/** When each API key was last used, by its id. */
export async function apiKeyUse(): Promise<Record<string, number>> {
  const res = await ask('/api-keys')
  return res.ok ? res.json() : {}
}

/** Saves a backup as a file, as it is. */
export async function downloadBackup(b: BackupInfo) {
  const res = await reached(`/backups/${b.id}`, (status) => tr('sync.backup-not-loadable', { status }))
  download(`${tr('backup.file')}-backup-${new Date(b.createdAt).toISOString().slice(0, 10)}.yjs`, await res.blob(), 'application/octet-stream')
}

/** Load a server backup into a separate, read-only Y.Doc. */
export async function loadBackup(id: number): Promise<Y.Doc> {
  const res = await reached(`/backups/${id}`, (status) => tr('sync.backup-not-loadable', { status }))
  let doc = new Y.Doc()
  for (const u of decodeUpdates(new Uint8Array(await res.arrayBuffer()))) Y.applyUpdate(doc, u)
  // from before there were areas: as it would look had it been moved then. A throw-away copy
  if (isBeforeAreas(doc)) doc = toAreas(doc)
  await runMigrations(doc) // older backups use an older schema
  return doc
}

export type StorageInfo = {
  /** an older server doesn't say it */
  used?: Used
  databaseBytes: number
  document: number
  photos: { n: number; bytes: number }
  /** the library's files with their previews; n: all, pictures: only the photos */
  media?: { n: number; pictures: number; bytes: number; limitBytes: number }
  backups: { n: number; bytes: number }
  geo?: { n: number; bytes: number }
  limitBytes: number
}
export async function storageInfo(): Promise<StorageInfo> {
  return (await reached('/storage', (status) => tr('sync.unreachable', { status }))).json()
}

export const currentSync = () => current

/** True once this browser has exchanged its state with the cloud (tries to connect, waits up to timeoutMs). */
export function waitForSync(timeoutMs = 6000): Promise<boolean> {
  const s = current
  if (!s || s.provider.synced) return Promise.resolve(true)
  void ask('/device/wake', { method: 'POST' })
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer)
      s.provider.off('sync', onSync)
      resolve(ok)
    }
    const onSync = (synced: boolean) => synced && done(true)
    const timer = setTimeout(() => done(false), timeoutMs)
    s.provider.on('sync', onSync)
  })
}

/** Whether everything that was done here is stored in this browser; false: it keeps nothing (a private window), or has no room left. */
export async function keptHere(): Promise<boolean> {
  if (!current) return true
  await request('/device/ping')
  return !serverState()?.temporary
}

const gone = new BroadcastChannel('contacts-gone')
gone.onmessage = () => {
  forgetAll()
  location.reload()
}

/** Everything this browser's server has goes. The other tabs start again, too. */
async function wipeServer() {
  const s = current
  current = null
  s?.provider.destroy()
  forgetAll()
  await Promise.race([ask('/device/wipe', jsonBody(null)), new Promise((r) => setTimeout(r, 5000))])
  gone.postMessage(1)
}

/** Throw away what this browser has and load it fresh from the cloud (stays signed in). */
export const reloadFromServer = wipeServer

/**
 * Sign out: delete everything this device stores locally (document, photos, caches, settings).
 * The cloud keeps everything.
 */
export async function signOutAndWipe() {
  // the sessions end, there too if they can be reached
  if (current) await Promise.all([mainServer(), ...sources()].map((s) => leave(s.url))).catch(() => {})
  const remembered = forgetSessions()
  localStorage.clear()
  remembered()
  sessionStorage.clear()
  if (current) await wipeServer().catch(() => {})
  // what the faces in the library look like (faceMatch.ts)
  indexedDB.deleteDatabase('faceprints')
  // and the voices (voicePrints.ts)
  indexedDB.deleteDatabase('voiceprints')
  indexedDB.deleteDatabase(SESSIONS)
  await clearTiles().catch(() => {})
  for (const name of await caches.keys()) await caches.delete(name)
  for (const reg of (await navigator.serviceWorker?.getRegistrations?.()) ?? []) await reg.unregister()
}
