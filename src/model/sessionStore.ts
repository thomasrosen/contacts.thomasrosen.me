import type { Kept, SessionStore } from './session'

/*
 * Where this browser keeps its sessions: a database of its own. The private keys can't be taken out of
 * it, not even by the app: copied to another computer nothing of it is of any use.
 */

export const SESSIONS = 'sessions'
/** Closed again at once: signing out deletes it, and must not wait for another tab. */
async function table<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((done, no) => {
    const r = indexedDB.open(SESSIONS, 1)
    r.onupgradeneeded = () => r.result.createObjectStore('sessions')
    r.onsuccess = () => done(r.result)
    r.onerror = () => no(r.error)
  })
  try {
    return await new Promise<T>((done, no) => {
      const t = db.transaction('sessions', mode), r = f(t.objectStore('sessions'))
      t.oncomplete = () => done(r.result)
      t.onerror = t.onabort = () => no(t.error)
    })
  } finally {
    db.close()
  }
}

export const browserSessions: SessionStore = {
  open: false,
  get: (url) => table<Kept | undefined>('readonly', (s) => s.get(url)),
  set: async (url, kept) => void (await table<unknown>('readwrite', (s) => (kept ? s.put(kept, url) : s.delete(url)) as IDBRequest<unknown>)),
  alone: async (url, f) => (await navigator.locks.request(`session ${url}`, f)) as Awaited<ReturnType<typeof f>>,
}
