/*
 * How much an IndexedDB database holds. The browser does not say it, so what is in it is counted:
 * numbers and texts about as they are stored, files and bytes exactly.
 */

export function bytesOf(value: unknown): number {
  if (typeof value === 'string') return value.length
  if (typeof value === 'number' || value instanceof Date) return 8
  if (typeof value !== 'object' || value === null) return 1
  if (value instanceof Blob) return value.size
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return value.byteLength
  if (Array.isArray(value)) return value.reduce<number>((n, v) => n + bytesOf(v), 0)
  return Object.entries(value).reduce((n, [k, v]) => n + k.length + bytesOf(v), 0)
}

const done = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

/** so many entries are in memory at once */
const AT_ONCE = 200

/** 0 when there is no such database; `stores`: only these. */
export async function dbBytes(name: string, stores?: string[]): Promise<number> {
  const open = indexedDB.open(name)
  // it is not there: don't leave an empty one behind
  open.onupgradeneeded = () => open.transaction?.abort()
  const db = await done(open).catch(() => null)
  if (!db) return 0
  try {
    let bytes = 0
    for (const store of [...db.objectStoreNames].filter((s) => !stores || stores.includes(s))) {
      for (let after: IDBKeyRange | undefined; ; ) {
        const from = db.transaction(store).objectStore(store)
        const [keys, values] = await Promise.all([done(from.getAllKeys(after, AT_ONCE)), done(from.getAll(after, AT_ONCE))])
        bytes += bytesOf(keys) + bytesOf(values)
        if (keys.length < AT_ONCE) break
        after = IDBKeyRange.lowerBound(keys[keys.length - 1], true)
      }
    }
    return bytes
  } finally {
    db.close()
  }
}
