import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as Y from 'yjs'
import type { Viewer } from '../model/caldav'
import { photoType } from '../model/carddav'
import { ForIphone } from './iphone'
import { MapData } from './mapData'
import { MediaLibrary } from './media'
import { joining, renameIn, type NewIds } from './join'
import { KeyRing, looksLikeKey } from './apiKeys'
import { badOrigin, McpServer, signInAt } from './mcp'
import { MCP_PATH, OAuth } from './oauth'
import { randomText, Signer } from './signed'
import { Sessions } from './sessions'
import { Guesses, netOf } from './password'
import type { ServerIs } from '../model/session'
import { AllowedServers } from './allowed'
import { Usage, type UsageRow } from './usage'
import type { Used } from './homes'
import type { Context } from '../api'
import { countIds, isId, uid } from '../model/ids'
import { hashOf } from '../model/apiKeys'
import { runMigrations } from '../model/migrations'
import { idsIn } from '../model/ops'
import { decodeUpdates, encodeUpdates } from '../model/updates'
import { backupsToKeep, DAY } from './backups'
import { CAL_ROOT } from './caldav'
import { basicAuth, DAV_ROOT, hash } from './carddav'
import { VERSION } from '../version'
import type { BookHost, Client } from './bookHost'

/** photos set on the iPhone come as they are (not resized in the browser) */
const MAX_CARDDAV_PHOTO_BYTES = 1_000_000
/** Earlier versions of a card are kept this long (to apply an edit made on an older copy). */
const CARD_VERSION_DAYS = 90
const PHOTO_GRACE_MS = 7 * DAY

/** Stored pieces of the document are merged up to this size (also the most sent in one message). */
const CHUNK_BYTES = 512 * 1024
/** Below this size the server may load the whole document once (schema checks, photo clean-up). */
const SMALL_DOC = 2 * 1024 * 1024
/** Up to this size, downloads and backups are one plain Yjs update; above, a list of updates. */
const MERGED_MAX = 8 * 1024 * 1024
/** Pending updates are merged into chunks after this quiet time (and at the latest after MAX). */
const COMPACT_WAIT = 5000
/** so long after a note was written its two places are made to say the same; after any other change of the address book */
const NOTE_WAIT = 1500, NOTE_WAIT_BOOK = 20_000, FACT_WAIT = 6000
const COMPACT_MAX_WAIT = 30000

// y-protocols message types
const MSG_SYNC = 0
const MSG_AWARENESS = 1
const MSG_QUERY_AWARENESS = 3
const SYNC_STEP1 = 0
const SYNC_STEP2 = 1
const SYNC_UPDATE = 2
/** Where a change comes from that is stored already. */
const STORED = 'stored'
/** so long the document stays in memory after a request over MCP */
const WARM_TIME = 30_000
const EMPTY_UPDATE = new Uint8Array([0, 0])

type Bytes = Uint8Array<ArrayBuffer>
async function gzip(data: Bytes) {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
}
async function gunzip(data: Bytes) {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
}
const bytesEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

/** Reached with an API key instead of the password. */
export const OUTSIDE = /^\/(mcp$|oauth\/|\.well-known\/oauth-)/

const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } })

/** Photo ids that are still in use in a document (deleted history entries don't count). */
function photoRefs(doc: Y.Doc, into: Set<string>) {
  for (const [, p] of [...doc.getMap<Y.Map<unknown>>('things'), ...doc.getMap<Y.Map<unknown>>('persons')]) {
    const photos = p.get('photos') as Y.Map<Y.Map<unknown>> | undefined
    for (const [id, m] of photos?.entries() ?? []) if (!m.get('deletedAt')) into.add(id)
  }
}

function syncMessage(type: number, data: Uint8Array) {
  const e = encoding.createEncoder()
  encoding.writeVarUint(e, MSG_SYNC)
  encoding.writeVarUint(e, type)
  encoding.writeVarUint8Array(e, data)
  return encoding.toUint8Array(e)
}

/**
 * An address book on a server, wherever that runs: the sync with the devices, sign-in with API keys,
 * contacts and calendar for the iPhone, backups, profile pictures and the library. It knows nothing
 * of the machine but its `BookHost`; who may ask what is decided in http.ts. The start script brings
 * both together (at Cloudflare worker/index.ts, one Durable Object per address book).
 *
 * The server never builds the Yjs document in memory for longer than it has to (a Y.Doc takes about
 * 20× its stored size; a Durable Object has 128 MB). It stores the updates and works on them in binary form:
 * - chunks:  the document as a list of merged Yjs updates of at most CHUNK_BYTES each
 * - pending: incoming updates, appended immediately; merged into chunks once edits settle
 * - meta:    the state vector (which changes the server has), kept up to date from the updates
 * A device that connects tells what it has (state vector) and gets, chunk by chunk, only what it
 * is missing; then every change is passed on to the other devices as it comes.
 *
 * Further tables:
 * - backups: daily gzip'd snapshots, thinned out automatically (see backupsToKeep); there is no delete API
 * - photos:  profile pictures (small WebP/JPEG, cut out in the browser), immutable by id
 * - media, media_links, media_exif, media_uploads: the library of photos and files, see src/server/media.ts
 * - geo:     map data of the places in the address book (a shared cache, not part of the document,
 *            see src/model/geoData.ts); built in the browsers, every device downloads all of it
 * - cards, events (+ versions, extras): what the iPhone gets, made from the document
 * - snapshot/updates: the storage of earlier versions, converted to chunks once (kept as is)
 */
export class AddressBook {
  private host: BookHost
  /** client id → clock up to which the server has all of that client's changes */
  private sv = new Map<number, number>()
  /** client id → ranges stored beyond sv (an update arrived before an earlier one) */
  private gaps = new Map<number, [number, number][]>()
  private compactTimer: ReturnType<typeof setTimeout> | undefined
  private firstPendingAt = 0
  private awareness?: awarenessProtocol.Awareness
  private media!: MediaLibrary
  private usage!: Usage
  private allowed!: AllowedServers
  private sessions!: Sessions
  private guesses = new Guesses()
  private adopting?: Promise<void>
  private keys!: KeyRing
  private oauth!: OAuth
  private mcp!: McpServer
  private iphone!: ForIphone
  private maps!: MapData
  /** one at a time: whoever has the whole document in memory */
  private busy: Promise<unknown> = Promise.resolve()
  /** the document as the last request over MCP left it: the next one usually follows within seconds */
  private warm?: { doc: Y.Doc; timer?: ReturnType<typeof setTimeout> }
  /** nothing may change here any more */
  private closed = false

  constructor(host: BookHost) {
    this.host = host
  }
  private db() {
    return this.host.sql
  }

  /** The data has moved elsewhere: nothing is taken any more. */
  close() {
    this.closed = true
    if (this.compactTimer) clearTimeout(this.compactTimer)
    clearTimeout(this.noteTimer)
  }

  /** Before anything else. */
  async start() {
    const { host } = this
    const sql = this.db()
    sql.exec(`CREATE TABLE IF NOT EXISTS chunks (seq INTEGER PRIMARY KEY AUTOINCREMENT, data BLOB NOT NULL, size INTEGER NOT NULL)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS pending (seq INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER NOT NULL, data BLOB NOT NULL)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS backups (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER NOT NULL, state_vector BLOB NOT NULL, data BLOB NOT NULL, size INTEGER NOT NULL)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS cards (id TEXT PRIMARY KEY, etag TEXT NOT NULL, vcard TEXT NOT NULL, photo_id TEXT, seq INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0)`)
    sql.exec(`CREATE INDEX IF NOT EXISTS cards_seq ON cards (seq)`)
    // events as the calendar gets them (JSON, see src/model/caldav.ts); bump: counts up when one has to be sent again unchanged
    sql.exec(`CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, etag TEXT NOT NULL, data TEXT NOT NULL, seq INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, bump INTEGER NOT NULL DEFAULT 0)`)
    sql.exec(`CREATE INDEX IF NOT EXISTS events_seq ON events (seq)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS event_versions (id TEXT NOT NULL, etag TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (id, etag))`)
    // what the calendar app sent that the app has no place for; owner '' = for everybody, else a person's id (their alarms)
    sql.exec(`CREATE TABLE IF NOT EXISTS event_extras (id TEXT NOT NULL, owner TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (id, owner))`)
    sql.exec(`CREATE TABLE IF NOT EXISTS geo (key TEXT PRIMARY KEY, data TEXT NOT NULL, size INTEGER NOT NULL, updated_at INTEGER NOT NULL)`)
    sql.exec(`CREATE INDEX IF NOT EXISTS geo_updated ON geo (updated_at)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS card_versions (id TEXT NOT NULL, etag TEXT NOT NULL, vcard TEXT NOT NULL, photo_id TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (id, etag))`)
    const usage = (this.usage = new Usage(sql, host.transaction))
    this.media = new MediaLibrary({
      sql,
      leads: host.leads,
      kind: host.kind,
      copies: host.copies,
      files: host.files,
      cut: host.cut,
      transaction: host.transaction,
      changed: (id, by) => usage.add(id, by, 0, 1),
      // the prefix is how the provider in the browser knows messages that are not Yjs
      broadcast: (data) => this.tell(data),
      noted: (writing) => this.noteSoon(writing ? FACT_WAIT : NOTE_WAIT),
    })
    this.allowed = new AllowedServers({ sql, backup: () => this.backupAll(), tell: () => this.tell({ allowed: true }) })
    this.keys = new KeyRing(sql)
    if (!this.getMeta('server')) this.setMeta('server', uid())
    let secret = this.getMeta('signing')
    if (!secret) this.setMeta('signing', (secret = randomText()))
    const signer = new Signer(secret)
    this.oauth = new OAuth({ sql, signer, valid: async (h) => !!(await this.act(h, async () => true)), blocked: (ip) => this.keys.blocked(ip), failed: (ip) => this.keys.failed(ip) })
    this.mcp = new McpServer({ signer, act: (h, f) => this.act(h, f), saved: async () => host.saved?.() })
    this.maps = new MapData({ sql, transaction: host.transaction, tell: (data) => this.tell(data) })
    this.iphone = new ForIphone({
      sql,
      transaction: host.transaction,
      getMeta: (key) => this.getMeta(key),
      setMeta: (key, value) => this.setMeta(key, value),
      withDocument: (f) => this.withDocument(f),
      refreshDav: () => this.refreshDav(),
      davState: () => this.davState(),
      photoOf: (id) => this.photoOf(id),
      storePhoto: this.storePhoto,
      mailUsers: () => this.mailUsers(),
      signIn: (request) => this.signIn(request),
    })
    this.convertOldStorage()

    this.sessions = new Sessions({ sql, signer, getMeta: (key) => this.getMeta(key), setMeta: (key, value) => this.setMeta(key, value), password: host.password, first: host.first, ticket: host.ticket, closed: host.closed, leader: host.leader, guesses: this.guesses, server: () => this.is(), mails: async () => (host.leads ? (await this.refreshDav(), this.mailUsers()) : {}), ended: (id) => [...host.clients()].forEach((c) => c.state?.session === id && c.close?.()) })
    await this.sessions.start()
    const saved = this.getMeta('sv')
    if (saved) {
      const { sv, gaps } = JSON.parse(saved) as { sv: [number, number][]; gaps: [number, [number, number][]][] }
      this.sv = new Map(sv)
      this.gaps = new Map(gaps)
    } else {
      for (const u of this.allUpdates()) this.absorb(u)
      this.saveSv()
    }
    if (this.pendingCount()) this.scheduleCompaction()

    if (!(await host.wakeAt.get())) await this.wakeTomorrow()
    await this.checkData()
  }

  /** Which server this is: the id stays, wherever it can be reached. */
  is = (): ServerIs => ({ id: this.host.id ?? this.getMeta('server')!, name: this.host.label ?? 'Cloud', kind: this.host.kind ?? 'relay' })

  /** Something for every device that is no change of the address book. */
  tell(data: unknown) {
    for (const c of this.host.clients()) if (!c.isServer) this.send(c, `__YPS:${JSON.stringify(data)}`)
  }

  // ---------------------------------------------------------------- what another server has (peers.ts)

  /** Photos and files. */
  get library() {
    return this.media
  }
  /** Map data. */
  takeGeo = (entries: { key: string; at?: number }[]) => this.maps.take(entries)
  /** How often what was opened and changed. `waiting`: counted here, and not known there yet. */
  takeUsage(rows: UsageRow[], waiting: { who: string; views: Record<string, number> }[]) {
    this.usage.take(rows, waiting)
    if (rows.length) this.tell({ usage: true })
  }

  /** The same, but nothing that was counted here gets less: with several servers. Gives what is new. */
  joinUsage(rows: UsageRow[]): UsageRow[] {
    const news = this.usage.most(rows)
    if (news.length) this.tell({ usage: true })
    return news
  }
  /** Everything as it is now, before another address book flows in. */
  private async backupAll() {
    if (this.isEmpty()) return
    await this.takeBackup()
    await this.media.backup(gzip)
  }
  /** Nothing at all was entered here. */
  isEmpty = () => !this.totalSize() && !this.media.count()
  /** The address book of another server, which may have begun apart from this one, becomes one with it (join.ts). */
  join(theirs: Uint8Array[]): Promise<void> {
    return this.alone(async () => {
      this.cool()
      const more = joining(this.allUpdates(), theirs)
      this.host.transaction(() => {
        for (const u of [...theirs, ...(more ? [more] : [])]) this.append(u)
      })
    })
  }
  /** Files that are known under another ID now: whatever names them. */
  async renamed(ids: NewIds) {
    this.media.renamed(ids)
    await this.withDocument((doc) => renameIn(doc, ids))
  }

  // ---------------------------------------------------------------- storage

  /** What takes how much space here. */
  used(media = this.media.stats()): Used {
    const { sql, databaseBytes, used } = this.host, sum = (table: string) => sql.exec<{ n: number }>(`SELECT COALESCE(SUM(size), 0) AS n FROM ${table}`).toArray()[0].n
    const contacts = this.totalSize(), portraits = sum('photos'), backups = sum('backups'), { originals, previews } = media, own = used?.() ?? {}, { most } = this.host
    const all: Used = { originals, contacts, backups, data: Math.max(0, databaseBytes() - contacts - portraits - backups), ...own, previews: (own.previews ?? previews) + portraits }
    if (!most) return all
    const left = Math.max(0, most - all.originals - all.previews - all.contacts - all.data - all.backups)
    return { ...all, most, free: Math.min(all.free ?? Infinity, left) }
  }

  private getMeta(key: string) {
    return this.db().exec<{ value: string }>('SELECT value FROM meta WHERE key = ?', key).toArray()[0]?.value
  }
  private setMeta(key: string, value: string) {
    this.db().exec('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value)
  }

  /** Earlier versions kept one snapshot plus a log of updates: becomes the first chunk + pending (once). */
  private convertOldStorage() {
    const sql = this.db()
    if (sql.exec('SELECT 1 FROM chunks LIMIT 1').toArray().length) return
    const old = sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('snapshot', 'updates')`).toArray()[0]
    if (!old?.n) return
    this.host.transaction(() => {
      const hasSnapshot = sql.exec(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'snapshot'`).toArray().length > 0
      const snap = hasSnapshot ? sql.exec<{ state: ArrayBuffer }>('SELECT state FROM snapshot WHERE id = 1').toArray()[0] : undefined
      if (snap) sql.exec('INSERT INTO chunks (data, size) VALUES (?, ?)', snap.state, snap.state.byteLength)
      const hasUpdates = sql.exec(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'updates'`).toArray().length > 0
      if (hasUpdates) {
        sql.exec('INSERT INTO pending (created_at, data) SELECT created_at, data FROM updates ORDER BY seq')
        sql.exec('DELETE FROM updates')
      }
    })
  }

  /** All stored updates in order, read one at a time (never all in memory at once). */
  private *allUpdates(): Generator<Uint8Array> {
    for (const row of this.db().exec<{ data: ArrayBuffer }>('SELECT data FROM chunks ORDER BY seq')) yield new Uint8Array(row.data)
    for (const row of this.db().exec<{ data: ArrayBuffer }>('SELECT data FROM pending ORDER BY seq')) yield new Uint8Array(row.data)
  }

  private pendingCount() {
    return this.db().exec<{ n: number }>('SELECT COUNT(*) AS n FROM pending').toArray()[0].n
  }

  private totalSize() {
    const sql = this.db()
    const chunks = sql.exec<{ n: number }>('SELECT COALESCE(SUM(size), 0) AS n FROM chunks').toArray()[0].n
    const pending = sql.exec<{ n: number }>('SELECT COALESCE(SUM(LENGTH(data)), 0) AS n FROM pending').toArray()[0].n
    return chunks + pending
  }

  /** Track which changes are stored: only a gap-free run of a client's changes counts (never claims too much). */
  private absorb(update: Uint8Array) {
    const { from, to } = Y.parseUpdateMeta(update)
    for (const [client, start] of from) {
      const ranges = [...(this.gaps.get(client) ?? []), [start, to.get(client)!] as [number, number]].sort((a, b) => a[0] - b[0])
      let cur = this.sv.get(client) ?? 0
      const rest: [number, number][] = []
      for (const r of ranges) {
        if (r[0] <= cur) cur = Math.max(cur, r[1])
        else rest.push(r)
      }
      if (cur) this.sv.set(client, cur)
      const left = rest.filter((r) => r[1] > cur)
      if (left.length) this.gaps.set(client, left)
      else this.gaps.delete(client)
    }
  }
  private saveSv() {
    this.setMeta('sv', JSON.stringify({ sv: [...this.sv], gaps: [...this.gaps] }))
  }
  private stateVector() {
    return Y.encodeStateVector(this.sv)
  }

  /** the same as long as nothing new was stored */
  private svHash() {
    return hash(JSON.stringify([...this.sv].sort((a, b) => a[0] - b[0])))
  }

  /** changes that came lately, as they came */
  private lately: Uint8Array[] = []
  /** Servers can be connected in a ring: what is known already goes no further, or it would go round forever. */
  private isKnown(update: Uint8Array): boolean {
    const { to } = Y.parseUpdateMeta(update)
    if (![...to].every(([client, clock]) => (this.sv.get(client) ?? 0) >= clock)) return false
    if (this.lately.some((u) => bytesEqual(u, update))) return true
    return !Y.decodeUpdate(update).ds.clients.size
  }
  private noteLately(update: Uint8Array) {
    // only deletions have to be looked up here
    if (update.byteLength > CHUNK_BYTES) return
    this.lately.push(update.slice())
    let bytes = this.lately.reduce((n, u) => n + u.byteLength, 0)
    while (this.lately.length > 200 || bytes > 4 * CHUNK_BYTES) bytes -= this.lately.shift()!.byteLength
  }

  /** Store an incoming update and pass it on to the other devices. */
  private append(update: Uint8Array, from?: Client, own = false) {
    if (this.closed) throw new Error('This address book has moved')
    if (bytesEqual(update, EMPTY_UPDATE) || this.isKnown(update)) return
    this.noteLately(update)
    this.db().exec('INSERT INTO pending (created_at, data) VALUES (?, ?)', Date.now(), update)
    this.absorb(update)
    this.saveSv()
    this.scheduleCompaction()
    this.noteSoon(own ? NOTE_WAIT : NOTE_WAIT_BOOK)
    if (this.warm && !own) Y.applyUpdate(this.warm.doc, update, STORED)
    const msg = syncMessage(SYNC_UPDATE, update)
    for (const c of this.host.clients()) if (c !== from) this.send(c, msg)
  }

  private scheduleCompaction() {
    const now = Date.now()
    if (!this.compactTimer) this.firstPendingAt = now
    if (this.compactTimer) clearTimeout(this.compactTimer)
    const wait = Math.max(0, Math.min(COMPACT_WAIT, this.firstPendingAt + COMPACT_MAX_WAIT - now))
    this.compactTimer = setTimeout(() => {
      this.compactTimer = undefined
      this.compact()
    }, wait)
  }

  /** Fold pending updates into chunks of at most CHUNK_BYTES (merging only small pieces at a time). */
  private compact() {
    const sql = this.db()
    const pending = sql.exec<{ seq: number; data: ArrayBuffer }>('SELECT seq, data FROM pending ORDER BY seq').toArray()
    if (!pending.length) return
    const last = sql.exec<{ seq: number; data: ArrayBuffer; size: number }>('SELECT seq, data, size FROM chunks ORDER BY seq DESC LIMIT 1').toArray()[0]
    const groups: { replace?: number; parts: Uint8Array[]; size: number }[] = []
    let cur: (typeof groups)[number] = last && last.size < CHUNK_BYTES ? { replace: last.seq, parts: [new Uint8Array(last.data)], size: last.size } : { parts: [], size: 0 }
    for (const p of pending) {
      const u = new Uint8Array(p.data)
      if (cur.parts.length && cur.size + u.byteLength > CHUNK_BYTES) {
        groups.push(cur)
        cur = { parts: [], size: 0 }
      }
      cur.parts.push(u)
      cur.size += u.byteLength
    }
    groups.push(cur)
    const maxSeq = pending[pending.length - 1].seq
    this.host.transaction(() => {
      for (const g of groups) {
        if (!g.parts.length) continue
        const merged = g.parts.length === 1 ? g.parts[0] : Y.mergeUpdates(g.parts)
        if (g.replace !== undefined) sql.exec('UPDATE chunks SET data = ?, size = ? WHERE seq = ?', merged, merged.byteLength, g.replace)
        else sql.exec('INSERT INTO chunks (data, size) VALUES (?, ?)', merged, merged.byteLength)
      }
      sql.exec('DELETE FROM pending WHERE seq <= ?', maxSeq)
    })
  }

  /** The whole document as one update (small address books) or as a list of updates (see updates.ts). */
  private wholeDocument(): Bytes {
    const parts = [...this.allUpdates()]
    const size = parts.reduce((s, p) => s + p.byteLength, 0)
    if (!parts.length) return EMPTY_UPDATE.slice() as Bytes
    return (size <= MERGED_MAX ? Y.mergeUpdates(parts) : encodeUpdates(parts)) as Bytes
  }

  /**
   * Runs `f` on the whole document loaded into memory, and stores the changes it makes. Only for
   * small address books (or when the schema version changed); big ones would not fit.
   */
  private withDocument(f: (doc: Y.Doc) => void | Promise<void>) {
    return this.alone(async () => {
      this.cool()
      const doc = this.load()
      doc.on('update', (u: Uint8Array) => this.append(u))
      try {
        await f(doc)
      } finally {
        doc.destroy()
      }
    })
  }
  private load() {
    const doc = new Y.Doc()
    for (const u of this.allUpdates()) Y.applyUpdate(doc, u, STORED)
    countIds(idsIn(doc) + this.media.count())
    return doc
  }
  private alone<T>(f: () => Promise<T>): Promise<T> {
    const run = this.busy.then(f, f)
    this.busy = run.catch(() => {})
    return run
  }

  // ---------------------------------------------------------------- API keys and MCP (see apiKeys.ts, mcp.ts, oauth.ts)

  private cool() {
    clearTimeout(this.warm?.timer)
    this.warm?.doc.destroy()
    this.warm = undefined
  }
  /**
   * Does something with the whole document as the person a key acts as; undefined if the key is not valid (any
   * more). What it changes is stored at the end, all of it, or nothing if it fails.
   */
  private act<T>(keyHash: string, f: (c: Context) => Promise<T>): Promise<{ value: T } | undefined> {
    return this.alone(async () => {
      if (this.closed) return undefined
      const warm = (this.warm ??= { doc: this.load() }), { doc } = warm, updates: Uint8Array[] = []
      clearTimeout(warm.timer)
      const keep = (u: Uint8Array, origin: unknown) => void (origin === STORED || updates.push(u))
      doc.on('update', keep)
      try {
        // looked up every time: a key may have been switched off a moment ago
        const who = this.keys.find(doc, keyHash)
        if (!who) return undefined
        const { actsAs, permissions } = who.key
        const value = await f({ doc, user: actsAs, may: (p) => permissions.includes(p), library: this.media.port(actsAs, this.storePhoto) })
        if (updates.length) this.append(updates.length === 1 ? updates[0] : Y.mergeUpdates(updates), undefined, true)
        return { value }
      } catch (err) {
        // nothing of what it did half is kept
        this.cool()
        throw err
      } finally {
        doc.off('update', keep)
        if (this.warm) this.warm.timer = setTimeout(() => this.cool(), WARM_TIME)
      }
    })
  }

  /** Requests from outside with an API key or a token that stands for one. */
  private async outside(request: Request, path: string): Promise<Response> {
    const ip = netOf(this.host.ipOf(request))
    if (path !== MCP_PATH) return (await this.oauth.request(request, path, ip)) ?? new Response('Not found', { status: 404 })
    if (badOrigin(request)) return new Response('Forbidden', { status: 403 })
    const no = (error = '') => new Response(error ? 'The API key is not valid' : 'An API key is needed', { status: 401, headers: { 'www-authenticate': signInAt(request, error) } })
    const token = /^Bearer +(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
    if (!token) return no()
    const key = looksLikeKey(token) ? await hashOf(token) : await this.oauth.keyOf(token)
    if (!key) return no('invalid_token')
    if (!this.keys.known(key)) {
      if (this.keys.blocked(ip)) return new Response('Too many wrong keys', { status: 429, headers: { 'retry-after': '600' } })
      if (!this.keys.worthLooking(this.davState()) || !(await this.act(key, async () => true))) {
        this.keys.failed(ip)
        return no('invalid_token')
      }
    }
    if (this.keys.tooMany(key)) return new Response('Too many requests', { status: 429, headers: { 'retry-after': '60' } })
    // before anything is read: an old key gets no further than here
    if (!(await this.act(key, async () => true))) return no('invalid_token')
    return this.mcp.request(request, key)
  }

  /**
   * Schema conversions, exactly once and here on the server. Older app versions can still write
   * old data, so small address books are checked on every start; big ones once with every new
   * version of the server: a new label or category among the defaults changes no schema version, and
   * would never arrive there.
   */
  private async checkData() {
    const size = this.totalSize()
    if ((!size && !this.host.fresh) || !this.host.leads) return
    if (size > SMALL_DOC && this.getMeta('schemaChecked') === VERSION) return
    const hasBackup = this.db().exec('SELECT 1 FROM backups LIMIT 1').toArray().length > 0
    await this.withDocument(async (doc) => {
      if (!hasBackup && size) await this.takeBackup()
      // every step in src/model/migrations.ts that has work, each after a copy of the state before
      await runMigrations(doc, async (m) => {
        if (!m.id.startsWith('default-')) await this.takeBackup() // those only add
      })
    })
    this.setMeta('schemaChecked', VERSION)
  }

  // ---------------------------------------------------------------- connections (y-protocols)

  private send(conn: Client, msg: Uint8Array | string) {
    try {
      conn.send(msg)
    } catch {
      /* closed meanwhile */
    }
  }

  private getAwareness() {
    if (!this.awareness) {
      const aw = new awarenessProtocol.Awareness(new Y.Doc())
      aw.setLocalState(null)
      clearInterval(aw._checkInterval) // no timer: a Durable Object can sleep
      aw.on('update', ({ added, removed }: { added: number[]; removed: number[] }, conn: Client | null) => {
        if (!conn) return
        const ids = new Set(conn.state?.awarenessIds ?? [])
        for (const id of added) ids.add(id)
        for (const id of removed) ids.delete(id)
        conn.setState({ ...conn.state, awarenessIds: [...ids] })
      })
      this.awareness = aw
    }
    return this.awareness
  }

  private awarenessMessage(clients: number[]) {
    const e = encoding.createEncoder()
    encoding.writeVarUint(e, MSG_AWARENESS)
    encoding.writeVarUint8Array(e, awarenessProtocol.encodeAwarenessUpdate(this.getAwareness(), clients))
    return encoding.toUint8Array(e)
  }

  /** `shown`: what it came in with. */
  connected(conn: Client, shown = '') {
    if (this.closed) return
    if (shown) void this.sessions.of(shown).then((session) => session && conn.setState({ ...conn.state, session }))
    // ask the device what it has that the server is missing
    this.send(conn, syncMessage(SYNC_STEP1, this.stateVector()))
    const states = this.getAwareness().getStates()
    if (states.size) this.send(conn, this.awarenessMessage([...states.keys()]))
  }

  message(conn: Client, message: string | ArrayBuffer | ArrayBufferView) {
    if (this.closed || typeof message === 'string') return // custom messages are not used
    const data = message instanceof ArrayBuffer ? new Uint8Array(message) : new Uint8Array(message.buffer, message.byteOffset, message.byteLength)
    try {
      const d = decoding.createDecoder(data)
      const type = decoding.readVarUint(d)
      if (type === MSG_SYNC) {
        const sub = decoding.readVarUint(d)
        const payload = decoding.readVarUint8Array(d)
        if (sub === SYNC_STEP1) {
          // What the device is missing, chunk by chunk (each message stays small), then "done".
          // Chunks whose changes the device already has are skipped; only their deletions are
          // collected and sent once, merged (otherwise every reconnect would resend them per chunk).
          const has = Y.decodeStateVector(payload)
          const deletions: Uint8Array[] = []
          for (const u of this.allUpdates()) {
            const { to } = Y.parseUpdateMeta(u)
            const known = [...to].every(([client, clock]) => (has.get(client) ?? 0) >= clock)
            if (known) deletions.push(Y.diffUpdate(u, Y.encodeStateVector(to)))
            else {
              const diff = Y.diffUpdate(u, payload)
              if (diff.byteLength > 2) this.send(conn, syncMessage(SYNC_UPDATE, diff))
            }
          }
          const ds = deletions.length ? Y.mergeUpdates(deletions) : EMPTY_UPDATE
          this.send(conn, syncMessage(SYNC_STEP2, ds))
        } else if (sub === SYNC_STEP2 || sub === SYNC_UPDATE) this.append(payload, conn)
      } else if (type === MSG_AWARENESS) {
        const update = decoding.readVarUint8Array(d)
        awarenessProtocol.applyAwarenessUpdate(this.getAwareness(), update, conn)
        const e = encoding.createEncoder()
        encoding.writeVarUint(e, MSG_AWARENESS)
        encoding.writeVarUint8Array(e, update)
        const msg = encoding.toUint8Array(e)
        for (const c of this.host.clients()) if (c !== conn || !c.isServer) this.send(c, msg)
      } else if (type === MSG_QUERY_AWARENESS) {
        this.send(conn, this.awarenessMessage([...this.getAwareness().getStates().keys()]))
      }
    } catch (err) {
      console.error('message failed', err)
    }
  }

  disconnected(conn: Client) {
    // the server stops, and its database is gone already
    if (!this.closed && conn.state?.session) this.sessions.left(conn.state.session)
    const ids = conn.state?.awarenessIds ?? []
    if (ids.length) awarenessProtocol.removeAwarenessStates(this.getAwareness(), [...ids], null)
  }

  // ---------------------------------------------------------------- backups, photos

  private async wakeTomorrow() {
    const next = new Date()
    next.setUTCHours(3, 0, 0, 0) // daily at 03:00 UTC
    if (next.getTime() <= Date.now()) next.setTime(next.getTime() + DAY)
    await this.host.wakeAt.set(next.getTime())
  }

  /** Once a day (`wakeAt`): a backup, and what is no longer needed goes. */
  async daily() {
    if (this.closed) return
    try {
      this.compact()
      await this.takeBackup()
      this.pruneBackups()
      await this.adoptPhotos()
      await this.collectPhotos()
      this.usage.daily()
      this.sessions.daily()
      await this.media.daily(gzip)
      this.db().exec('DELETE FROM card_versions WHERE created_at < ? AND etag NOT IN (SELECT etag FROM cards WHERE cards.id = card_versions.id)', Date.now() - CARD_VERSION_DAYS * DAY)
      this.db().exec('DELETE FROM event_versions WHERE created_at < ? AND etag NOT IN (SELECT etag FROM events WHERE events.id = event_versions.id)', Date.now() - CARD_VERSION_DAYS * DAY)
    } finally {
      await this.wakeTomorrow()
    }
  }

  /** Store a gzip'd snapshot, unless nothing changed since the last one. */
  private async takeBackup() {
    const sv = this.stateVector()
    const last = this.db().exec<{ state_vector: ArrayBuffer }>('SELECT state_vector FROM backups ORDER BY id DESC LIMIT 1').toArray()[0]
    if (last && bytesEqual(new Uint8Array(last.state_vector), sv)) return
    const data = await gzip(this.wholeDocument())
    if (this.closed) return
    this.db().exec('INSERT INTO backups (created_at, state_vector, data, size) VALUES (?, ?, ?, ?)', Date.now(), sv, data, data.byteLength)
  }

  private pruneBackups() {
    const rows = this.db().exec<{ id: number; created_at: number }>('SELECT id, created_at FROM backups').toArray()
    const keep = backupsToKeep(rows, Date.now())
    for (const r of rows) if (!keep.has(r.id)) this.db().exec('DELETE FROM backups WHERE id = ?', r.id)
  }

  /**
   * Delete photos no longer used by the document or by any kept backup (after a grace period).
   * Needs every document in memory, so it is skipped for big address books (photos are then kept).
   */
  private async collectPhotos() {
    if (this.totalSize() > SMALL_DOC) return
    const backups = this.db().exec<{ id: number; size: number }>('SELECT id, size FROM backups').toArray()
    if (backups.some((b) => b.size > SMALL_DOC / 4)) return
    const used = new Set<string>()
    await this.withDocument((doc) => photoRefs(doc, used))
    for (const { id } of backups) {
      const row = this.db().exec<{ data: ArrayBuffer }>('SELECT data FROM backups WHERE id = ?', id).toArray()[0]
      if (!row) continue
      const d = new Y.Doc()
      for (const u of decodeUpdates(await gunzip(new Uint8Array(row.data)))) Y.applyUpdate(d, u)
      photoRefs(d, used)
      d.destroy()
    }
    const old = this.db().exec<{ id: string }>('SELECT id FROM photos WHERE created_at < ?', Date.now() - PHOTO_GRACE_MS).toArray()
    for (const { id } of old) if (!used.has(id)) this.db().exec('DELETE FROM photos WHERE id = ?', id)
  }

  /**
   * Moves profile pictures that are not in the library yet into it (see MediaLibrary.adopt). Asked
   * for with every look at the library, so it goes on until all are moved; looks at the document
   * only when it changed since. Big address books: only until they are done once.
   */
  private async adoptPhotos(): Promise<void> {
    if (!this.host.leads) return
    return (this.adopting ??= (async () => {
      const size = this.totalSize(), state = this.svHash()
      const last = this.getMeta('adopted')
      if (!size || last === state || (last && size > SMALL_DOC)) return
      let more = false
      await this.withDocument(async (doc) => {
        if (!this.media.toAdopt(doc).length) return
        if (!last) await this.takeBackup()
        more = await this.media.adopt(doc, (id) => this.db().exec<{ mime: string; data: ArrayBuffer }>('SELECT mime, data FROM photos WHERE id = ?', id).toArray()[0])
      })
      if (!more) this.setMeta('adopted', this.svHash())
    })()
      .catch((err) => console.error('adopt', err))
      .finally(() => (this.adopting = undefined)))
  }

  private noteTimer?: ReturnType<typeof setTimeout>
  private noteAt = 0
  /** Notes and their documents are brought together a little after something was written, not with every letter. */
  private noteSoon(wait: number) {
    if (!this.host.leads) return
    const at = Date.now() + wait
    if (this.noteTimer && this.noteAt <= at) return
    clearTimeout(this.noteTimer)
    this.noteAt = at
    this.noteTimer = setTimeout(() => {
      this.noteTimer = undefined
      void this.matchNotes()
    }, wait)
  }
  /** See notes.ts. Looks at the document only when it or a note changed since. */
  /** as of which change notes and facts were compared the last time */
  private notesLooked = ''
  private async matchNotes() {
    if (this.closed) return
    const size = this.totalSize(), state = () => `${this.svHash()} ${this.media.noteState()}`
    const last = this.getMeta('facts')
    if (!this.host.leads || !size || size > 4 * SMALL_DOC) return
    // looking through all entries takes a while when there are many, and this is asked with every page of them
    const now = `${this.svHash()} ${this.media.lastChange()}`
    if (now === this.notesLooked) return
    this.notesLooked = now
    if (last === state()) return
    try {
      await this.withDocument(async (doc) => {
        // the first time every note and every fact there is becomes a document
        if (!last) await this.takeBackup()
        this.media.matchNotes(doc)
      })
      this.setMeta('facts', state())
    } catch (err) {
      this.notesLooked = ''
      console.error('notes', err)
    }
  }

  private tidied = false
  /** Goes up when `tidy` learns something new: then it looks at everything once more. */
  private static TIDY = 1
  /** Texts that were kept as files move into the database (MediaLibrary.tidy); looked at after every start, but only what changed since the last time. */
  private async tidyTexts() {
    if (this.tidied || !this.host.leads) return
    this.tidied = true
    try {
      const now = this.media.lastChange(), [version, since, texts] = (this.getMeta('tidied') ?? '').split(' ').map(Number), known = version === AddressBook.TIDY
      this.tidied = !(await this.media.tidy(known ? since : 0, known ? texts : 0))
      if (this.tidied) this.setMeta('tidied', `${AddressBook.TIDY} ${now}`)
    } catch (err) {
      console.error('tidy', err)
    }
  }

  // ---------------------------------------------------------------- contacts and calendar on the iPhone (iphone.ts)

  /** Brings what the iPhone gets up to date, if the document changed since. */
  private async refreshDav() {
    if (this.getMeta('davState') === this.davState()) return
    await this.withDocument((doc) => this.iphone.writeDav(doc))
  }
  /** The number changes when cards or events are written differently than before; the day, because something may be out of date by then. */
  private davState() {
    return `2 ${new Date().toISOString().slice(0, 10)} ${this.svHash()}`
  }
  private photoOf(photoId: string | null | undefined) {
    if (!photoId) return undefined
    const row = this.db().exec<{ mime: string; data: ArrayBuffer }>('SELECT mime, data FROM photos WHERE id = ?', photoId).toArray()[0]
    return row ? { id: photoId, mime: row.mime, data: new Uint8Array(row.data) } : undefined
  }

  /** A photo set on the iPhone: stored like the ones uploaded from the browser. */
  private storePhoto = (data: Uint8Array, mime: string) => {
    const type = photoType(data) || mime
    if (!/^image\/(jpeg|png|webp)$/.test(type) || data.byteLength > MAX_CARDDAV_PHOTO_BYTES) return null
    const id = uid((x) => !!this.photoOf(x))
    this.db().exec('INSERT INTO photos (id, mime, data, size, created_at) VALUES (?, ?, ?, ?, ?)', id, type, data, data.byteLength, Date.now())
    return id
  }

  /**
   * Sign-in with the own account, as in the app. Changes are recorded under that person. Until there
   * is an account, the password for setting up counts (`mayUseOld`).
   */
  private async signIn(request: Request): Promise<Viewer | null> {
    const auth = basicAuth(request)
    if (!auth) return null
    await this.refreshDav()
    const mail = auth.user.trim().toLowerCase(), who = this.mailUsers()[mail]
    if (this.sessions.isOpen(request.url)) return who ? { id: who[0], name: who[1], mail } : null
    const from = `iphone ${netOf(this.host.ipOf(request))}`
    if (this.guesses.blocked(from)) return null
    if (who && this.sessions.mayUseOld && (await this.host.davPassword?.is(auth.password))) {
      this.guesses.passed(from)
      return { id: who[0], name: who[1], mail }
    }
    const is = await this.sessions.enter(mail, auth.password)
    if (!is?.person) {
      await this.guesses.failed(from, `${mail} ${auth.password}`)
      return null
    }
    this.guesses.passed(from)
    return { id: is.person, name: is.name || who?.[1] || mail, mail }
  }
  /** Hears from the server whose accounts are good here, too. */
  follow = () => this.sessions.follow()
  get hasAccounts() {
    return this.sessions.any
  }
  /** e-mail address → [person id, name] */
  private mailUsers() {
    return JSON.parse(this.getMeta('cardUsers') ?? '{}') as Record<string, [string, string]>
  }

  /** Requests that belong to this address book. The caller has checked the password (http.ts), but for those that sign in themselves. */
  async request(request: Request): Promise<Response> {
    if (this.closed) return new Response('Moved', { status: 503, headers: { 'retry-after': '5' } })
    const url = new URL(request.url)
    if (url.pathname.startsWith(CAL_ROOT)) return this.iphone.caldav(request)
    if (url.pathname.startsWith(DAV_ROOT) || url.pathname === DAV_ROOT.slice(0, -1)) return this.iphone.dav(request)
    if (OUTSIDE.test(url.pathname)) return this.outside(request, url.pathname)
    if (url.pathname === '/api/who') return Response.json({ id: this.is().id, version: VERSION, /** iPhones and AI programs ask here */ leads: this.host.leads })
    if (/^\/api\/(sessions?|accounts|invite|online)(\/|$)/.test(url.pathname)) return (await this.sessions.request(request, url.pathname, this.host.ipOf(request))) ?? new Response('Not found', { status: 404 })
    const path = url.pathname.replace(/^\/parties\/[^/]+\/[^/]+/, '')
    const sql = this.db()

    if (path === '/backup' && request.method === 'GET') {
      return new Response(this.wholeDocument(), {
        headers: {
          'content-type': 'application/octet-stream',
          'content-disposition': `attachment; filename="${this.host.name}-${new Date().toISOString().slice(0, 10)}.yjs"`,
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
      if (!isId(id)) return new Response('Bad id', { status: 400 })
      if (request.method === 'GET') {
        const row = sql.exec<{ mime: string; data: ArrayBuffer }>('SELECT mime, data FROM photos WHERE id = ?', id).toArray()[0]
        if (!row) return (await this.media.original(id)) ?? new Response('Not found', { status: 404 })
        return new Response(row.data, { headers: { 'content-type': row.mime, 'cache-control': 'private, max-age=31536000, immutable' } })
      }
      if (request.method === 'PUT') {
        const mime = request.headers.get('content-type') ?? ''
        if (!/^image\/(webp|jpeg|png|avif)$/.test(mime)) return new Response('Unsupported type', { status: 415 })
        const data = new Uint8Array(await request.arrayBuffer())
        if (data.byteLength > MAX_CARDDAV_PHOTO_BYTES) return new Response('Too large', { status: 413 })
        sql.exec('INSERT OR IGNORE INTO photos (id, mime, data, size, created_at) VALUES (?, ?, ?, ?, ?)', id, mime, data, data.byteLength, Date.now())
        return new Response(null, { status: 204 })
      }
    }

    // when each API key was last used; the keys themselves are only in the address book
    if (path === '/api-keys' && request.method === 'GET') return json(this.keys.usage())

    if (path === '/usage') return this.usage.request(request)

    // another server is about to join its address book with this one: everything is kept as it is before
    if (path === '/media/meet' && request.method === 'POST') {
      if (!url.searchParams.has('empty')) await this.backupAll()
      return new Response(this.wholeDocument(), { headers: { 'content-type': 'application/octet-stream' } })
    }

    if (path.startsWith('/media/allowed')) return (await this.allowed.request(request, path)) ?? new Response('Not found', { status: 404 })

    if (path === '/media' || path.startsWith('/media/')) {
      if (path === '/media') this.host.later(this.adoptPhotos().then(() => this.tidyTexts()).then(() => this.matchNotes()))
      return this.media.request(request, path)
    }

    if (path === '/geo' || path.startsWith('/geo/')) return (await this.maps.request(request, path)) ?? new Response('Not found', { status: 404 })

    if (path === '/storage' && request.method === 'GET') {
      const one = <T>(q: string) => sql.exec(q).toArray()[0] as T, media = this.media.stats()
      return json({
        used: this.used(media),
        databaseBytes: this.host.databaseBytes(),
        document: this.totalSize(),
        chunks: one<{ n: number }>('SELECT COUNT(*) AS n FROM chunks').n,
        photos: one<{ n: number; bytes: number }>('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM photos'),
        media: { ...media, limitBytes: this.host.limits.files },
        backups: one<{ n: number; bytes: number }>('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM backups'),
        geo: one<{ n: number; bytes: number }>('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM geo'),
        limitBytes: this.host.limits.database,
      })
    }

    return new Response('Not found', { status: 404 })
  }
}
