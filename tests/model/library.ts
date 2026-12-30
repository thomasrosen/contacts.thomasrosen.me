import { SAYS } from '@/version'
import { createHash, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { MediaLibrary, type MediaHost } from '@/server/media'
import { WrongFile, type FileStore, type Sql } from '@/server/ports'

/*
 * The server's library on this computer: Node's own SQLite and files in memory. Nothing of
 * Cloudflare is in it, so it also shows that the server runs without.
 */

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any

/** Signs in with the password as an app does and gives the token of the new session, or the status if it was refused. */
export async function tokenAt(ask: (path: string, init: RequestInit) => Promise<Response>, password: string, headers: Record<string, string> = {}): Promise<string | number> {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const key = Buffer.from((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer).toString('base64url')
  const res = await ask('/api/session', { method: 'POST', headers: { ...SAYS, ...headers }, body: JSON.stringify({ password, name: 'Test', kind: 'device', key }) })
  return res.ok ? ((await res.json()) as { token: string }).token : res.status
}

/** A database and a place for files, in memory. */
export function memory() {
  const db = new DatabaseSync(':memory:'), files = new Map<string, Uint8Array>(), types = new Map<string, string>()
  const all = (q: string, ...a: Any[]) => db.prepare(q).all(...a) as Any[]
  const sql = {
    exec: (q: string, ...args: Any[]) => {
      const rows = all(q, ...args.map((a) => (a instanceof ArrayBuffer ? new Uint8Array(a) : a))).map((r) => ({ ...r }))
      return { toArray: () => rows, [Symbol.iterator]: () => rows[Symbol.iterator]() }
    },
  } as Sql
  const uploads = new Map<string, Map<number, Uint8Array>>()
  const read = async (body: ReadableStream) => new Uint8Array(await new Response(body).arrayBuffer())
  const store: FileStore = {
    get: async (key, range) => {
      const whole = files.get(key)
      if (!whole) return null
      const part = !range ? whole : 'suffix' in range ? whole.slice(-range.suffix) : whole.slice(range.offset, range.length && range.offset + range.length)
      return { size: whole.byteLength, type: types.get(key), etag: '"x"', body: new Blob([part as Uint8Array<ArrayBuffer>]).stream(), arrayBuffer: async () => part.slice().buffer as ArrayBuffer }
    },
    put: async (key, data, type) => {
      files.set(key, new Uint8Array(data as ArrayBuffer))
      if (type) types.set(key, type)
    },
    receive: async (key, body, _length, type, sha256) => {
      const data = await read(body)
      if (sha256 && createHash('sha256').update(data).digest('hex') !== sha256) throw new WrongFile()
      await store.put(key, data, type)
      return { size: data.byteLength }
    },
    delete: async (keys) => keys.forEach((k) => files.delete(k)),
    list: async (prefix) => [...files.keys()].filter((k) => k.startsWith(prefix)),
    startParts: async () => {
      const id = randomUUID()
      uploads.set(id, new Map())
      return id
    },
    putPart: async (_key, upload, n, body) => {
      uploads.get(upload)!.set(n, await read(body))
      return { partNumber: n, etag: String(n) }
    },
    endParts: async (key, upload, parts) => {
      const data = Buffer.concat(parts.map((p) => uploads.get(upload)!.get(p.partNumber)!))
      await store.put(key, new Uint8Array(data))
      return { size: data.byteLength }
    },
  }
  return { db, files, types, all, sql, store }
}

export function memoryLibrary(more: Partial<MediaHost> = {}) {
  const { db, files, all, sql, store } = memory(), said: Any[] = []
  const library = new MediaLibrary({ sql, files: store, cut: async () => new Uint8Array(), transaction: (f) => f(), changed: () => {}, broadcast: (data) => void said.push(data), noted: () => {}, ...more })
  const ask = (method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}) => library.request(new Request(`https://x${path}`, { method, body, headers }), path.split('?')[0])
  return { library, db, files, all, ask, said }
}
