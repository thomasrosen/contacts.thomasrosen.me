import { IndexeddbPersistence } from 'y-indexeddb'
import YProvider from 'y-partyserver/provider'
import * as Y from 'yjs'

export const ROOM = 'main'

export type SyncState = {
  /** local IndexedDB copy loaded */
  local: boolean
  /** websocket status */
  status: 'connecting' | 'connected' | 'disconnected'
  /** initial server sync done for this connection */
  synced: boolean
  /** server rejected our key */
  unauthorized: boolean
}

/**
 * Local-first setup:
 * 1. IndexedDB holds the full document on this device (works offline, survives reloads).
 * 2. The YProvider syncs with the Durable Object whenever online and replays offline edits.
 */
let current: { key: string; sync: Sync } | null = null

/** One sync instance per page (survives React StrictMode double effects). */
export function getSync(key: string): Sync {
  if (current?.key !== key) current = { key, sync: startSync(key) }
  // dev only: lets tests simulate going offline via the console
  if (import.meta.env.DEV) (window as unknown as { __sync: Sync }).__sync = current.sync
  return current.sync
}

function startSync(key: string) {
  const doc = new Y.Doc()
  const local = new IndexeddbPersistence(`contacts-${ROOM}`, doc)
  const provider = new YProvider(window.location.host, ROOM, doc, {
    party: 'address-book',
    protocol: window.location.protocol === 'https:' ? 'wss' : 'ws',
    params: { key },
    maxBackoffTime: 5000,
  })
  return { doc, local, provider }
}
export type Sync = ReturnType<typeof startSync>
