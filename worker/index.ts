import { routePartykitRequest } from 'partyserver'
import { YServer } from 'y-partyserver'
import * as Y from 'yjs'
import { convertLegacyOrgs, needsLegacyOrgConversion } from '../src/model/legacyOrgs'
import { ensureLegacyUsers, migrate, needsLegacyUsers, needsMigration } from '../src/model/migrate'
import { backupsToKeep, DAY } from './backups'
import { handleFetchProxy } from './fetchProxy'

interface Env {
  AddressBook: DurableObjectNamespace<AddressBook>
  /** Optional shared password. If unset, access is open (local dev). */
  ACCESS_KEY?: string
}

const MAX_PHOTO_BYTES = 300_000
const PHOTO_GRACE_MS = 7 * DAY
const PHOTO_ID = /^[0-9a-f-]{36}$/

async function gzip(data: Uint8Array) {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
}
async function gunzip(data: Uint8Array) {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
}
const bytesEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } })

/** Photo ids that are still in use in a document (deleted history entries don't count). */
function photoRefs(doc: Y.Doc, into: Set<string>) {
  for (const [, p] of [...doc.getMap<Y.Map<unknown>>('things'), ...doc.getMap<Y.Map<unknown>>('persons')]) {
    const photos = p.get('photos') as Y.Map<Y.Map<unknown>> | undefined
    for (const [id, m] of photos?.entries() ?? []) if (!m.get('deletedAt')) into.add(id)
  }
}

/**
 * One Durable Object per address book ("room"). SQLite tables:
 * - snapshot: compacted Yjs state (rewritten after edits settle)
 * - updates:  every incoming Yjs update, appended immediately (nothing lost if evicted before compaction)
 * - backups:  daily gzip'd snapshots, thinned out automatically (see backupsToKeep); there is no delete API
 * - photos:   contact photos (small WebP/JPEG, resized in the browser), immutable by id
 */
export class AddressBook extends YServer<Env> {
  static options = { hibernate: true }
  static callbackOptions = { debounceWait: 5000, debounceMaxWait: 30000 }

  private db() {
    return this.ctx.storage.sql
  }

  async onLoad() {
    const sql = this.db()
    sql.exec(`CREATE TABLE IF NOT EXISTS snapshot (id INTEGER PRIMARY KEY CHECK (id = 1), state BLOB NOT NULL, updated_at INTEGER NOT NULL)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS updates (seq INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER NOT NULL, data BLOB NOT NULL)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS backups (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER NOT NULL, state_vector BLOB NOT NULL, data BLOB NOT NULL, size INTEGER NOT NULL)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL)`)

    const snap = sql.exec<{ state: ArrayBuffer }>('SELECT state FROM snapshot WHERE id = 1').toArray()[0]
    if (snap) Y.applyUpdate(this.document, new Uint8Array(snap.state))
    for (const row of sql.exec<{ data: ArrayBuffer }>('SELECT data FROM updates ORDER BY seq')) {
      Y.applyUpdate(this.document, new Uint8Array(row.data))
    }
  }

  async onStart() {
    await super.onStart()
    this.document.on('update', (update: Uint8Array) => {
      this.db().exec('INSERT INTO updates (created_at, data) VALUES (?, ?)', Date.now(), update)
    })
    if (!(await this.ctx.storage.getAlarm())) await this.scheduleNextAlarm()
    const hasBackup = this.db().exec('SELECT 1 FROM backups LIMIT 1').toArray().length > 0
    const hasData = this.document.getMap('things').size > 0 || this.document.getMap('persons').size > 0
    // keep a copy of the pre-migration state, then convert the schema (exactly once, here on the server)
    if (hasData && (!hasBackup || needsMigration(this.document))) await this.takeBackup()
    migrate(this.document)
    if (needsLegacyOrgConversion(this.document)) {
      await this.takeBackup()
      convertLegacyOrgs(this.document)
    }
    if (needsLegacyUsers(this.document)) {
      await this.takeBackup()
      ensureLegacyUsers(this.document)
    }
  }

  /** Compaction: fold the update log into one snapshot. */
  async onSave() {
    const state = Y.encodeStateAsUpdate(this.document)
    this.ctx.storage.transactionSync(() => {
      const sql = this.db()
      sql.exec(
        'INSERT INTO snapshot (id, state, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at',
        state,
        Date.now(),
      )
      sql.exec('DELETE FROM updates')
    })
  }

  private async scheduleNextAlarm() {
    const next = new Date()
    next.setUTCHours(3, 0, 0, 0) // daily at 03:00 UTC
    if (next.getTime() <= Date.now()) next.setTime(next.getTime() + DAY)
    await this.ctx.storage.setAlarm(next)
  }

  async onAlarm() {
    try {
      await this.takeBackup()
      this.pruneBackups()
      await this.collectPhotos()
    } finally {
      await this.scheduleNextAlarm()
    }
  }

  /** Store a gzip'd snapshot, unless nothing changed since the last one. */
  private async takeBackup() {
    const sv = Y.encodeStateVector(this.document)
    const last = this.db().exec<{ state_vector: ArrayBuffer }>('SELECT state_vector FROM backups ORDER BY id DESC LIMIT 1').toArray()[0]
    if (last && bytesEqual(new Uint8Array(last.state_vector), sv)) return
    const data = await gzip(Y.encodeStateAsUpdate(this.document))
    this.db().exec('INSERT INTO backups (created_at, state_vector, data, size) VALUES (?, ?, ?, ?)', Date.now(), sv, data, data.byteLength)
  }

  private pruneBackups() {
    const rows = this.db().exec<{ id: number; created_at: number }>('SELECT id, created_at FROM backups').toArray()
    const keep = backupsToKeep(rows, Date.now())
    for (const r of rows) if (!keep.has(r.id)) this.db().exec('DELETE FROM backups WHERE id = ?', r.id)
  }

  /** Delete photos no longer used by the document or by any kept backup (after a grace period). */
  private async collectPhotos() {
    const used = new Set<string>()
    photoRefs(this.document, used)
    for (const row of this.db().exec<{ data: ArrayBuffer }>('SELECT data FROM backups').toArray()) {
      const d = new Y.Doc()
      Y.applyUpdate(d, await gunzip(new Uint8Array(row.data)))
      photoRefs(d, used)
      d.destroy()
    }
    const old = this.db().exec<{ id: string }>('SELECT id FROM photos WHERE created_at < ?', Date.now() - PHOTO_GRACE_MS).toArray()
    for (const { id } of old) if (!used.has(id)) this.db().exec('DELETE FROM photos WHERE id = ?', id)
  }

  async onRequest(request: Request) {
    const url = new URL(request.url)
    const path = url.pathname.replace(/^\/parties\/[^/]+\/[^/]+/, '')
    const sql = this.db()

    if (path === '/backup' && request.method === 'GET') {
      return new Response(Y.encodeStateAsUpdate(this.document), {
        headers: {
          'content-type': 'application/octet-stream',
          'content-disposition': `attachment; filename="${this.name}-${new Date().toISOString().slice(0, 10)}.yjs"`,
        },
      })
    }

    if (path === '/backups' && request.method === 'GET') {
      return json(sql.exec('SELECT id, created_at AS createdAt, size FROM backups ORDER BY created_at DESC').toArray())
    }

    const backup = path.match(/^\/backups\/(\d+)$/)
    if (backup && request.method === 'GET') {
      const row = sql.exec<{ data: ArrayBuffer }>('SELECT data FROM backups WHERE id = ?', Number(backup[1])).toArray()[0]
      if (!row) return new Response('Not found', { status: 404 })
      return new Response(await gunzip(new Uint8Array(row.data)), { headers: { 'content-type': 'application/octet-stream' } })
    }

    const photo = path.match(/^\/photos\/([^/]+)$/)
    if (photo) {
      const id = photo[1]
      if (!PHOTO_ID.test(id)) return new Response('Bad id', { status: 400 })
      if (request.method === 'GET') {
        const row = sql.exec<{ mime: string; data: ArrayBuffer }>('SELECT mime, data FROM photos WHERE id = ?', id).toArray()[0]
        if (!row) return new Response('Not found', { status: 404 })
        return new Response(row.data, { headers: { 'content-type': row.mime, 'cache-control': 'private, max-age=31536000, immutable' } })
      }
      if (request.method === 'PUT') {
        const mime = request.headers.get('content-type') ?? ''
        if (!/^image\/(webp|jpeg|png|avif)$/.test(mime)) return new Response('Unsupported type', { status: 415 })
        const data = new Uint8Array(await request.arrayBuffer())
        if (data.byteLength > MAX_PHOTO_BYTES) return new Response('Too large', { status: 413 })
        sql.exec('INSERT OR IGNORE INTO photos (id, mime, data, size, created_at) VALUES (?, ?, ?, ?, ?)', id, mime, data, data.byteLength, Date.now())
        return new Response(null, { status: 204 })
      }
    }

    if (path === '/storage' && request.method === 'GET') {
      const one = <T>(q: string) => sql.exec(q).toArray()[0] as T
      return json({
        databaseBytes: this.ctx.storage.sql.databaseSize,
        document: Y.encodeStateAsUpdate(this.document).byteLength,
        photos: one<{ n: number; bytes: number }>('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM photos'),
        backups: one<{ n: number; bytes: number }>('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM backups'),
        limitBytes: 1_000_000_000,
      })
    }

    return new Response('Not found', { status: 404 })
  }
}

function authorized(request: Request, env: Env) {
  if (!env.ACCESS_KEY) return true
  const url = new URL(request.url)
  const key = url.searchParams.get('key') ?? request.headers.get('x-access-key')
  return key === env.ACCESS_KEY
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    if (url.pathname === '/api/check') {
      return new Response(null, { status: authorized(request, env) ? 204 : 401 })
    }

    if (url.pathname === '/api/fetch') {
      if (!authorized(request, env)) return new Response('Unauthorized', { status: 401 })
      return handleFetchProxy(url)
    }

    const guard = (req: Request) => (authorized(req, env) ? undefined : new Response('Unauthorized', { status: 401 }))
    const res = await routePartykitRequest(request, env, { onBeforeConnect: guard, onBeforeRequest: guard })
    return res ?? new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>
