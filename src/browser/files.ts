import type { PeersHost } from '../server/peers'
import { WrongFile, type FileStore, type Sql } from '../server/ports'

/*
 * The files of the server in the browser: what is known of each stands in the database (a file on
 * its own has no type), small ones are in it whole, as reading thousands of tiny files takes far
 * longer. Bigger ones are in the origin's private file system.
 */

/** Only there in workers, so not in the types of a page. */
type Writable = FileSystemFileHandle & { createSyncAccessHandle(): Promise<{ write(data: Uint8Array, options: { at: number }): number; truncate(size: number): void; flush(): void; close(): void }> }

/** Where files lie, by name. */
export type Disk = {
  write(name: string, data: Blob): Promise<void>
  read(name: string): Promise<Blob | null>
  remove(name: string): Promise<void>
}

const ROOT = 'library'
/** up to this size it is in the database */
const SMALL = 100_000
/** so much is in memory at once */
const PIECE = 4 * 1024 * 1024

export function memoryDisk(): Disk & { size: () => number } {
  const files = new Map<string, Blob>()
  return {
    write: async (name, data) => void files.set(name, data),
    read: async (name) => files.get(name) ?? null,
    remove: async (name) => void files.delete(name),
    size: () => files.size,
  }
}

/** The private file system; what there is no room for stays in `spare`, as long as the page is open. */
export function opfsDisk(spare: Disk): Disk {
  /** The folder a name like "preview/64/id" is in, and its last part. */
  const at = async (key: string, create = false) => {
    const parts = key.split('/'), name = parts.pop()!
    let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT, { create: true })
    for (const p of parts) dir = await dir.getDirectoryHandle(p, { create })
    return { dir, name }
  }
  const missing = (err: unknown) => {
    if ((err as Error).name === 'NotFoundError') return null
    throw err
  }
  const remove = async (key: string) => {
    try {
      const { dir, name } = await at(key)
      await dir.removeEntry(name)
    } catch (err) {
      missing(err)
    }
  }
  return {
    async write(key, data) {
      await spare.remove(key)
      try {
        const { dir, name } = await at(key, true), file = await ((await dir.getFileHandle(name, { create: true })) as Writable).createSyncAccessHandle()
        try {
          file.truncate(0)
          for (let i = 0; i < data.size; i += PIECE) {
            const piece = new Uint8Array(await data.slice(i, i + PIECE).arrayBuffer())
            if (file.write(piece, { at: i }) < piece.byteLength) throw new DOMException('no room', 'QuotaExceededError')
          }
          file.flush()
        } finally {
          file.close()
        }
      } catch (err) {
        if ((err as Error).name !== 'QuotaExceededError') throw err
        await remove(key)
        await spare.write(key, data)
      }
    },
    async read(key) {
      const kept = await spare.read(key)
      if (kept) return kept
      try {
        const { dir, name } = await at(key)
        return await (await dir.getFileHandle(name)).getFile()
      } catch (err) {
        return missing(err)
      }
    },
    async remove(key) {
      await spare.remove(key)
      await remove(key)
    },
  }
}
export async function wipeDisk() {
  await (await navigator.storage.getDirectory()).removeEntry(ROOT, { recursive: true }).catch(() => {})
}

/** What a stream was made from: a file of a gigabyte must not be put together again in memory. */
const sources = new WeakMap<ReadableStream, Blob>()
export function streamOf(blob: Blob) {
  const stream = blob.stream()
  sources.set(stream, blob)
  return stream
}
const blobOf = async (stream: ReadableStream) => sources.get(stream) ?? new Response(stream).blob()

export type Kept = { key: string; size: number; /** when it was shown last */ seen: number }
export type DeviceFiles = FileStore & PeersHost['files'] & { all(): Kept[]; sizeOf(key: string): number }

/** `added`: something new is here, so there may be too much. */
export function deviceFiles(sql: Sql, disk: Disk, added: () => void = () => {}): DeviceFiles {
  sql.exec('CREATE TABLE IF NOT EXISTS files (key TEXT PRIMARY KEY, type TEXT NOT NULL, size INTEGER NOT NULL, seen INTEGER NOT NULL, data BLOB)')
  type Row = { type: string; size: number; data: ArrayBuffer | null; seen: number }
  const find = (key: string) => sql.exec<Row>('SELECT type, size, seen, data FROM files WHERE key = ?', key).toArray()[0]
  const forget = (key: string) => sql.exec('DELETE FROM files WHERE key = ?', key)
  /** where a file comes from that was read here: one is never written over itself */
  const from = new WeakMap<Blob, string>()
  const keep = async (key: string, data: Blob, type: string) => {
    if (from.get(data) === key && find(key)) return void sql.exec('UPDATE files SET type = ? WHERE key = ?', type, key)
    const small = data.size <= SMALL, known = find(key)
    if (small) {
      const bytes = await data.arrayBuffer()
      if (known && !known.data) await disk.remove(key)
      sql.exec('INSERT OR REPLACE INTO files (key, type, size, seen, data) VALUES (?, ?, ?, ?, ?)', key, type, data.size, Date.now(), bytes)
    } else {
      await disk.write(key, data)
      sql.exec('INSERT OR REPLACE INTO files (key, type, size, seen, data) VALUES (?, ?, ?, ?, NULL)', key, type, data.size, Date.now())
    }
    added()
  }
  const blob = async (key: string) => {
    const row = find(key)
    if (!row) return null
    // not with every look at it
    if (Date.now() - row.seen > 60_000) sql.exec('UPDATE files SET seen = ? WHERE key = ?', Date.now(), key)
    const file = row.data ? new Blob([row.data]) : await disk.read(key)
    if (file && file.size === row.size) {
      const mine = file.slice(0, file.size, row.type)
      from.set(mine, key)
      return mine
    }
    // the browser lost it
    forget(key)
    return null
  }
  const part = (upload: string, n: number) => `parts/${upload}/${n}`
  const store: DeviceFiles = {
    blob,
    keep,
    all: () => sql.exec<Kept>('SELECT key, size, seen FROM files').toArray(),
    sizeOf: (key) => find(key)?.size ?? 0,
    async get(key, range) {
      const file = await blob(key)
      if (!file) return null
      const some = !range ? file : 'suffix' in range ? file.slice(-range.suffix) : file.slice(range.offset, range.length && range.offset + range.length)
      return { size: file.size, type: file.type || undefined, etag: `"${file.size}"`, body: some.stream(), arrayBuffer: () => some.arrayBuffer() }
    },
    put: (key, data, type) => keep(key, new Blob([data as ArrayBuffer]), type ?? find(key)?.type ?? ''),
    async receive(key, body, _length, type, sha256) {
      const file = await blobOf(body)
      if (sha256) {
        const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))
        if ([...sum].map((b) => b.toString(16).padStart(2, '0')).join('') !== sha256) throw new WrongFile()
      }
      await keep(key, file, type)
      return { size: file.size }
    },
    async delete(keys) {
      for (const key of keys) {
        const row = find(key)
        if (!row) continue
        forget(key)
        if (!row.data) await disk.remove(key)
      }
    },
    list: async (prefix) => store.all().map((f) => f.key).filter((k) => k.startsWith(prefix)).sort(),
    startParts: async (key, type) => {
      const upload = crypto.randomUUID()
      sql.exec('INSERT OR REPLACE INTO files (key, type, size, seen, data) VALUES (?, ?, 0, ?, ?)', `parts/${upload}`, type, Date.now(), new Uint8Array(new TextEncoder().encode(key)))
      return upload
    },
    async putPart(_key, upload, n, body) {
      const file = await blobOf(body)
      await keep(part(upload, n), file, '')
      return { partNumber: n, etag: String(file.size) }
    },
    async endParts(key, upload, parts) {
      const all = await Promise.all(parts.map((p) => blob(part(upload, p.partNumber)))), whole = new Blob(all.filter((b) => b !== null))
      await keep(key, whole, find(`parts/${upload}`)?.type ?? '')
      await store.delete([`parts/${upload}`, ...parts.map((p) => part(upload, p.partNumber))])
      return { size: whole.size }
    },
  }
  return store
}
