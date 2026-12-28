import { WrongFile, type FileStore, type Sql } from '../server/ports'

/** Only there in workers, so not in the types of a page. */
type Writable = FileSystemFileHandle & { createSyncAccessHandle(): Promise<{ write(data: Uint8Array, options: { at: number }): number; truncate(size: number): void; flush(): void; close(): void }> }

/** The files of the library in the origin's private file system, their types in the database (a file there has none). Only in a worker. */
export function opfsFiles(sql: Sql, root = 'library'): FileStore {
  sql.exec('CREATE TABLE IF NOT EXISTS file_types (key TEXT PRIMARY KEY, type TEXT NOT NULL)')
  const top = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(root, { create: true })
  /** The folder a key like "preview/64/id" is in, and its name there. */
  const at = async (key: string, create = false) => {
    const parts = key.split('/'), name = parts.pop()!
    let dir = await top()
    for (const p of parts) dir = await dir.getDirectoryHandle(p, { create })
    return { dir, name }
  }
  const missing = (err: unknown) => {
    if ((err as Error).name === 'NotFoundError') return null
    throw err
  }
  const read = async (key: string) => {
    const { dir, name } = await at(key)
    return (await dir.getFileHandle(name)).getFile()
  }
  const setType = (key: string, type?: string) => type && sql.exec('INSERT INTO file_types (key, type) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET type = excluded.type', key, type)
  /** Writes what comes, one piece after the other. */
  const write = async (key: string, bodies: AsyncIterable<Uint8Array<ArrayBuffer>>) => {
    const { dir, name } = await at(key, true), file = await ((await dir.getFileHandle(name, { create: true })) as Writable).createSyncAccessHandle()
    let size = 0
    try {
      file.truncate(0)
      for await (const piece of bodies) size += file.write(piece, { at: size })
      file.flush()
    } finally {
      file.close()
    }
    return size
  }
  async function* pieces(body: ReadableStream): AsyncGenerator<Uint8Array<ArrayBuffer>> {
    const reader = body.getReader()
    for (let r = await reader.read(); !r.done; r = await reader.read()) yield r.value as Uint8Array<ArrayBuffer>
  }
  const remove = async (key: string, recursive = false) => {
    try {
      const { dir, name } = await at(key)
      await dir.removeEntry(name, { recursive })
    } catch (err) {
      missing(err)
    }
  }
  const store: FileStore = {
    async get(key, range) {
      const file = await read(key).catch(missing)
      if (!file) return null
      const part = !range ? file : 'suffix' in range ? file.slice(-range.suffix) : file.slice(range.offset, range.length && range.offset + range.length)
      const type = sql.exec<{ type: string }>('SELECT type FROM file_types WHERE key = ?', key).toArray()[0]?.type
      return { size: file.size, type, etag: `"${file.size}-${file.lastModified}"`, body: part.stream(), arrayBuffer: () => part.arrayBuffer() }
    },
    async put(key, data, type) {
      await write(key, pieces(new Blob([data as ArrayBuffer]).stream()))
      setType(key, type)
    },
    async receive(key, body, _length, type, sha256) {
      // under another name until it is whole: what was there before stays if it fails
      const draft = `drafts/${crypto.randomUUID()}`
      try {
        const size = await write(draft, pieces(body))
        if (sha256) {
          const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', await (await read(draft)).arrayBuffer()))
          if ([...sum].map((b) => b.toString(16).padStart(2, '0')).join('') !== sha256) throw new WrongFile()
        }
        await write(key, pieces((await read(draft)).stream()))
        setType(key, type)
        return { size }
      } finally {
        await remove(draft)
      }
    },
    async delete(keys) {
      for (const key of keys) {
        await remove(key)
        sql.exec('DELETE FROM file_types WHERE key = ?', key)
      }
    },
    async list(prefix) {
      const found: string[] = []
      const look = async (dir: FileSystemDirectoryHandle, path: string) => {
        for await (const [name, h] of dir.entries()) {
          const key = path + name
          if (h.kind === 'file') key.startsWith(prefix) && found.push(key)
          else if (key.startsWith(prefix) || prefix.startsWith(`${key}/`)) await look(h as FileSystemDirectoryHandle, `${key}/`)
        }
      }
      await look(await top(), '')
      return found.sort()
    },
    startParts: async (key, type) => {
      setType(key, type)
      return crypto.randomUUID()
    },
    async putPart(_key, upload, n, body) {
      const size = await write(`parts/${upload}/${n}`, pieces(body))
      return { partNumber: n, etag: String(size) }
    },
    async endParts(key, upload, parts) {
      async function* all() {
        for (const { partNumber } of parts) yield* pieces((await read(`parts/${upload}/${partNumber}`)).stream())
      }
      const size = await write(key, all())
      await remove(`parts/${upload}`, true)
      return { size }
    },
  }
  return store
}
