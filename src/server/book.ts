import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as Y from 'yjs'
import type { Viewer } from '../model/caldav'
import { photoType } from '../model/carddav'
import { ForIphone } from './iphone'
import { MapData } from './mapData'
import { MediaLibrary, type Viewer as LibraryViewer } from './media'
import type { Media } from '../model/media'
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
import { ApiError } from '../api/run'
import { countIds, isId, uid } from '../model/ids'
import { apiKeys, hashOf } from '../model/apiKeys'
import { runMigrations } from '../model/migrations'
import { isBeforeAreas, toAreas } from '../model/areas/move'
import { ensureOwnArea } from '../model/areas/list'
import { viewAs } from '../model/areas/rights'
import { areaRoot, atLeast, MAIN, MEMBER, membersOf, OBJECTS, OF, ownAreaFor, ownAreaId, SHELL, type Right } from '../model/areas/scope'
import { Scopes, type Sender } from './scopes'
import { idsIn } from '../model/ops'
import { decodeUpdates, encodeUpdates } from '../model/updates'
import { backupsToKeep, DAY } from './backups'
import { CAL_ROOT } from './caldav'
import { basicAuth, DAV_ROOT, hash } from './carddav'
import { VERSION } from '../version'
import type { BookHost, ClaudeKeyIs, Client } from './bookHost'

/** photos set on the iPhone come as they are (not resized in the browser) */
const MAX_CARDDAV_PHOTO_BYTES = 1_000_000
/** Earlier versions of a card are kept this long (to apply an edit made on an older copy). */
const CARD_VERSION_DAYS = 90
const PHOTO_GRACE_MS = 7 * DAY

/** Stored pieces of the document are merged up to this size (also the most sent in one message). */
const CHUNK_BYTES = 512 * 1024
/** The scopes in the order they are sent in: as ORDER in scopes.ts. */
const IN_ORDER = `CASE WHEN scope LIKE '%!' THEN 0 WHEN scope = '${SHELL}' THEN 1 WHEN scope LIKE '@%' THEN 3 ELSE 2 END`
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
/** How the address book is stored: 2 since there are areas. */
const FORMAT = '2'
/** What only the first area has until the rest knows areas: the library, the iPhone, map data. */
const FIRST_AREA = [SHELL, MAIN, membersOf(MAIN)]
/** The session of a connection that is not known yet, and of one that showed nothing good. */
const WAIT = '?', NONE = '-'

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

/** Somebody tried what is not for them to do in an area. Nothing of it was kept. */
export class NotAllowed extends ApiError {
  scopes: string[]
  constructor(scopes: string[]) {
    super('permission', 'This is not allowed in this area, nothing was changed. Who only reads an area can change nothing in it. Who writes can add, change, and take out what they entered themselves; taking out what others entered is for a moderator of the area. See get_help, topic "areas".')
    this.scopes = scopes
  }
}

/** Photo ids that are still in use in a document (deleted history entries don't count). */
function photoRefs(doc: Y.Doc, into: Set<string>) {
  for (const [, p] of [...doc.getMap<Y.Map<unknown>>(OBJECTS), ...doc.getMap<Y.Map<unknown>>('things'), ...doc.getMap<Y.Map<unknown>>('persons')]) {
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
 * - parts:   the document as a list of merged Yjs updates of at most CHUNK_BYTES each. Each holds what
 *            belongs to one scope (src/model/areas/scope.ts): an account gets only those it may read
 * - waiting: incoming updates, appended immediately; merged into parts once edits settle
 * - meta:    the state vector (which changes the server has), kept up to date from the updates
 * - known_clients, kept, gone: what is needed to tell which change belongs where, and who may make it (scopes.ts)
 * A device that connects tells what it has (state vector) and gets, part by part, only what it
 * is missing and may see; then every change is passed on to the other devices as it comes.
 * - chunks, pending: the same before there were areas (1.x). They stay as they were when everything
 *            moved (`moveToAreas`): a copy that nothing changes any more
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
  /** the document as the last request over MCP left it, as that person sees it: the next one usually follows within seconds */
  private warm?: { doc: Y.Doc; person: string; who: Sender | undefined; timer?: ReturnType<typeof setTimeout> }
  private scopes!: Scopes
  /** connections of which it is not known yet whose they are: what they send waits */
  private asked = new WeakMap<Client, Promise<void>>()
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
    sql.exec(`CREATE TABLE IF NOT EXISTS parts (seq INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, data BLOB NOT NULL, size INTEGER NOT NULL)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS waiting (seq INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, created_at INTEGER NOT NULL, data BLOB NOT NULL)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS backups (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER NOT NULL, state_vector BLOB NOT NULL, data BLOB NOT NULL, size INTEGER NOT NULL)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS cards (id TEXT PRIMARY KEY, etag TEXT NOT NULL, vcard TEXT NOT NULL, photo_id TEXT, seq INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0)`)
    sql.exec(`CREATE INDEX IF NOT EXISTS cards_seq ON cards (seq)`)
    // events and tasks as Calendar and Reminders get them (iphone.ts, Shelf)
    for (const one of ['event', 'task']) {
      // JSON (src/model/caldav.ts, reminders.ts); bump: counts up when one has to be sent again unchanged
      sql.exec(`CREATE TABLE IF NOT EXISTS ${one}s (id TEXT PRIMARY KEY, etag TEXT NOT NULL, data TEXT NOT NULL, seq INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, bump INTEGER NOT NULL DEFAULT 0)`)
      sql.exec(`CREATE INDEX IF NOT EXISTS ${one}s_seq ON ${one}s (seq)`)
      sql.exec(`CREATE TABLE IF NOT EXISTS ${one}_versions (id TEXT NOT NULL, etag TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (id, etag))`)
      // what the device sent that the app has no place for; owner '' = for everybody, else a person's id (their alarms)
      sql.exec(`CREATE TABLE IF NOT EXISTS ${one}_extras (id TEXT NOT NULL, owner TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (id, owner))`)
    }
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
      broadcast: (data) => this.tellLibrary(data as Parameters<AddressBook['tellLibrary']>[0]),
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
      withDocument: (f, as) => this.withDocument(f, { first: true, as }),
      writes: (person) => this.inFirst(this.asPerson(person), 'write'),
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
    const saved = this.getMeta('sv2')
    if (saved) {
      const { sv, gaps } = JSON.parse(saved) as { sv: [number, number][]; gaps: [number, [number, number][]][] }
      this.sv = new Map(sv)
      this.gaps = new Map(gaps)
    } else {
      for (const u of this.allUpdates()) this.absorb(u)
      this.saveSv()
    }
    this.scopes = new Scopes(sql, (client) => this.sv.get(client) ?? 0, this.partsOf((scope) => scope.endsWith('!')), () => this.partsOf((scope) => scope === SHELL))
    await this.moveToAreas()
    if (this.pendingCount()) this.scheduleCompaction()

    if (!(await host.wakeAt.get())) await this.wakeTomorrow()
    await this.checkData()
  }

  /** Which server this is: the id stays, wherever it can be reached. */
  is = (): ServerIs => ({ id: this.host.id ?? this.getMeta('server')!, name: this.host.label ?? 'Cloud', kind: this.host.kind ?? 'relay' })

  /** Something for every device that is no change of the address book. Map data and the counts know no areas yet: they are only for who has the first one. */
  tell(data: unknown, all = false) {
    for (const c of this.host.clients()) if (!c.isServer && (all || this.inFirst(this.whose(c)))) this.send(c, `__YPS:${JSON.stringify(data)}`)
  }
  /**
   * A change in the library, for every device: each hears only of what its account sees. `left`: entries that are
   * in fewer areas now; whoever saw one and sees it no more is told that it is `hidden`.
   */
  private tellLibrary({ media, left = [], mediaText }: { media?: Media[]; left?: string[]; mediaText?: { media: string } }) {
    for (const c of this.host.clients()) {
      const who = c.isServer ? null : this.whose(c)
      if (who === null) continue
      const v = this.viewer(who), say = (data: unknown) => this.send(c, `__YPS:${JSON.stringify(data)}`)
      if (mediaText) {
        if (!v || this.media.sees(v, this.media.entry(mediaText.media))) say({ mediaText })
        continue
      }
      if (!media) continue
      if (!v) {
        say({ media })
        continue
      }
      const seen = media.filter((m) => this.media.sees(v, m)), hidden = media.filter((m) => left.includes(m.id) && !seen.includes(m)).map((m) => m.id)
      if (seen.length || hidden.length) say({ media: seen, ...(hidden.length ? { hidden } : {}) })
    }
  }

  // ---------------------------------------------------------------- who somebody is, and what they may

  /** Whose connection it is. undefined: this computer's own, or a server's: it may everything. null: nobody's. */
  private whose(conn: Client): Sender | undefined | null {
    if (conn.isServer) return undefined
    return this.sessions.senderOf(conn.state?.session)
  }
  /** Whether somebody has the first area, with at least this right. Everything that knows no areas yet belongs to it. */
  private inFirst(who: Sender | undefined | null, right: Right = 'read'): boolean {
    if (who === null) return false
    return !who || who.admin || atLeast(this.scopes.rightOf(who.person, MAIN), right)
  }
  /** The area that is somebody's own, where what is only theirs goes (`ownAreaFor`). */
  ownAreaOf(person: string): string | undefined {
    const made = ownAreaId(person)
    return ownAreaFor(person, !!made && this.scopes.hasMembers(made), { of: this.scopes.areas.getMap(areaRoot(MAIN)).get(OF), people: this.scopes.peopleOf(MAIN) })
  }
  /** What somebody sees and may change in the library (src/server/media.ts). undefined: everything. */
  private viewer(who: Sender | undefined | null): LibraryViewer | undefined {
    if (!who || who.admin) return undefined
    const { person } = who, own = ownAreaId(person)
    // A file can come before the news that its area was made (they go different ways): whoever would be the first
    // in an area may put it there. Their own area they also see before it is there, for what they add first.
    const starts = (area: string) => this.scopes.mayStart(person, area)
    return { person, reads: [...this.scopes.areasOf(person), ...(own && starts(own) ? [own] : [])], may: (area, right) => atLeast(this.scopes.rightOf(person, area), right) || starts(area) }
  }
  /** Of whoever asks and does not see everything: whether they see a photo or file. undefined: they see all. */
  async seeing(request: Request): Promise<((id: string) => boolean) | undefined> {
    const v = this.viewer(await this.sessions.asks(request))
    return v && ((id) => this.media.sees(v, this.media.entry(id)))
  }
  /** Somebody of whom only the person is known (an API key, the iPhone). As long as nobody has an account there are no rights: everybody may everything. */
  private asPerson = (person: string): Sender | undefined => (this.sessions.any ? this.sessions.sender(person) : undefined)
  /** Whether somebody may everything here: backups, and joining with another address book. */
  private static all = (who: Sender | undefined | null) => who === undefined || !!who?.admin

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

  /**
   * All stored updates of the scopes asked for, read one at a time (never all in memory at once). Who is in
   * an area comes first, then the objects, then what is in the areas: a server that gets an entry has to
   * know the object it belongs to, or it can't tell later who may take the entry out (scopes.ts).
   */
  private *rowsOf(wanted: (scope: string) => boolean): Generator<{ scope: string; data: Uint8Array }> {
    for (const table of ['parts', 'waiting'])
      for (const row of this.db().exec<{ scope: string; data: ArrayBuffer }>(`SELECT scope, data FROM ${table} ORDER BY ${IN_ORDER}, seq`)) if (wanted(row.scope)) yield { scope: row.scope, data: new Uint8Array(row.data) }
  }
  private *partsOf(wanted: (scope: string) => boolean): Generator<Uint8Array> {
    for (const row of this.rowsOf(wanted)) yield row.data
  }
  /** Everything, or what somebody may read. */
  private allUpdates(who?: Sender): Generator<Uint8Array> {
    return this.partsOf((scope) => this.scopes.mayRead(who, scope))
  }
  /** As it was stored before there were areas. */
  private *oldUpdates(): Generator<Uint8Array> {
    for (const row of this.db().exec<{ data: ArrayBuffer }>('SELECT data FROM chunks ORDER BY seq')) yield new Uint8Array(row.data)
    for (const row of this.db().exec<{ data: ArrayBuffer }>('SELECT data FROM pending ORDER BY seq')) yield new Uint8Array(row.data)
  }

  private pendingCount() {
    return this.db().exec<{ n: number }>('SELECT COUNT(*) AS n FROM waiting').toArray()[0].n
  }

  private totalSize() {
    const sql = this.db()
    const parts = sql.exec<{ n: number }>('SELECT COALESCE(SUM(size), 0) AS n FROM parts').toArray()[0].n
    const waiting = sql.exec<{ n: number }>('SELECT COALESCE(SUM(LENGTH(data)), 0) AS n FROM waiting').toArray()[0].n
    return parts + waiting
  }

  /**
   * Once: an address book from before there were areas moves into its area (src/model/areas/move.ts). Every
   * server that keeps all of it does that by itself, with what it has: the cloud and each archive. The same
   * data becomes the very same changes wherever it is moved, so two that did it and then meet have nothing
   * twice. A device keeps only what its account may see: it begins empty and gets that from its server.
   * What was stored before stays as it is, in its own tables (`chunks`, `pending`): nothing reads or changes
   * it any more, and a version from before would find the address book as it was.
   */
  private async moveToAreas() {
    if (this.getMeta('format')) return
    const sql = this.db(), old = sql.exec<{ n: number }>('SELECT (SELECT COUNT(*) FROM chunks) + (SELECT COUNT(*) FROM pending) AS n').toArray()[0].n
    if (old && (this.host.leads || this.host.kind === 'archive')) {
      const before = new Y.Doc()
      for (const u of this.oldUpdates()) Y.applyUpdate(before, u)
      if (isBeforeAreas(before)) {
        // the whole database once more, where it has a file of its own
        this.host.aside?.('vor-den-bereichen')
        // as it was, also where the copies of every day are: it can be loaded from there. The tables are what counts
        try {
          const all = [...this.oldUpdates()], data = await gzip((all.length === 1 ? all[0] : encodeUpdates(all)) as Bytes)
          sql.exec('INSERT INTO backups (created_at, state_vector, data, size) VALUES (?, ?, ?, ?)', Date.now(), Y.encodeStateVector(before), data, data.byteLength)
        } catch (err) {
          console.error('server', err)
        }
        // all of it or nothing: half of it would be made again with the next start
        this.host.transaction(() => {
          toAreas(before, this.sessions.admins, (u) => this.append(u)).destroy()
          this.setMeta('format', FORMAT)
        })
        return
      }
      before.destroy()
    }
    this.setMeta('format', FORMAT)
    // an address book that begins: it has its first area from the start
    if (this.host.leads && !this.scopes.areas.getMap(areaRoot(MAIN)).size) {
      const doc = new Y.Doc()
      doc.on('update', (u: Uint8Array) => this.append(u))
      doc.transact(() => {
        const area = doc.getMap(areaRoot(MAIN))
        for (const person of this.sessions.admins) area.set(MEMBER + person, 'moderate')
        area.set('at', Date.now())
      })
      doc.destroy()
    }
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
    this.setMeta('sv2', JSON.stringify({ sv: [...this.sv], gaps: [...this.gaps] }))
  }
  private stateVector() {
    return Y.encodeStateVector(this.sv)
  }

  /** the same as long as nothing new was stored */
  private svHash() {
    return hash(JSON.stringify([...this.sv].sort((a, b) => a[0] - b[0])))
  }

  /**
   * Stores an incoming update and passes it on to the other devices: each scope of it to whoever may read
   * that. `from`: who sent it; what they may not do is left out, and they are told. Without: this server
   * itself. `as`: whose doing it is though this server made it (a request with an API key).
   */
  private append(update: Uint8Array, from?: Client, own = false, as?: Sender): string[] {
    if (this.closed) throw new Error('This address book has moved')
    if (bytesEqual(update, EMPTY_UPDATE)) return []
    const who = from ? this.whose(from) : as
    if (who === null) return []
    // what is here already is left out: servers can be connected in a ring, and it would go round forever.
    // All of it is written at once: one by one, every row would be a write to the disk of its own.
    const { parts, refused } = this.host.transaction(() => {
      const sorted = this.scopes.sort(update, who), now = Date.now()
      for (const { scope, update: part } of sorted.parts) {
        this.db().exec('INSERT INTO waiting (scope, created_at, data) VALUES (?, ?, ?)', scope, now, part)
        this.absorb(part)
      }
      if (sorted.parts.length) this.saveSv()
      return sorted
    })
    if (refused.length && from) this.send(from, `__YPS:${JSON.stringify({ refused })}`)
    if (!parts.length) return refused
    const clients = [...this.host.clients()].filter((c) => c !== from).map((c) => [c, this.whose(c)] as const)
    let members = false
    for (const { scope, update: part } of parts) {
      members ||= scope.endsWith('!')
      if (this.warm && !own && this.scopes.mayRead(this.warm.who, scope)) Y.applyUpdate(this.warm.doc, part, STORED)
      const msg = syncMessage(SYNC_UPDATE, part)
      for (const [c, reader] of clients) if (reader !== null && this.scopes.mayRead(reader, scope)) this.send(c, msg)
    }
    this.scheduleCompaction()
    this.noteSoon(own ? NOTE_WAIT : NOTE_WAIT_BOOK)
    if (members) {
      // who may see what changed: every device asks again for what it is missing, and looks what it has too much
      if (!own) this.cool()
      this.tell({ areas: true }, true)
    }
    return refused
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

  /** Fold waiting updates into parts of at most CHUNK_BYTES (merging only small pieces at a time), each scope by itself. */
  private compact() {
    const sql = this.db()
    const waiting = sql.exec<{ seq: number; scope: string; data: ArrayBuffer }>('SELECT seq, scope, data FROM waiting ORDER BY seq').toArray()
    if (!waiting.length) return
    const groups: { scope: string; replace?: number; parts: Uint8Array[]; size: number }[] = []
    for (const scope of new Set(waiting.map((w) => w.scope))) {
      const last = sql.exec<{ seq: number; data: ArrayBuffer; size: number }>('SELECT seq, data, size FROM parts WHERE scope = ? ORDER BY seq DESC LIMIT 1', scope).toArray()[0]
      let cur: (typeof groups)[number] = last && last.size < CHUNK_BYTES ? { scope, replace: last.seq, parts: [new Uint8Array(last.data)], size: last.size } : { scope, parts: [], size: 0 }
      for (const p of waiting) {
        if (p.scope !== scope) continue
        const u = new Uint8Array(p.data)
        if (cur.parts.length && cur.size + u.byteLength > CHUNK_BYTES) {
          groups.push(cur)
          cur = { scope, parts: [], size: 0 }
        }
        cur.parts.push(u)
        cur.size += u.byteLength
      }
      groups.push(cur)
    }
    const maxSeq = waiting[waiting.length - 1].seq
    this.host.transaction(() => {
      for (const g of groups) {
        if (!g.parts.length) continue
        const merged = g.parts.length === 1 ? g.parts[0] : Y.mergeUpdates(g.parts)
        if (g.replace !== undefined) sql.exec('UPDATE parts SET data = ?, size = ? WHERE seq = ?', merged, merged.byteLength, g.replace)
        else sql.exec('INSERT INTO parts (scope, data, size) VALUES (?, ?, ?)', g.scope, merged, merged.byteLength)
      }
      sql.exec('DELETE FROM waiting WHERE seq <= ?', maxSeq)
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
   * `first`: only what is in the first area, for what knows no areas yet. `as`: in whose name.
   */
  private withDocument(f: (doc: Y.Doc) => void | Promise<void>, o: { first?: boolean; as?: string } = {}) {
    return this.alone(async () => {
      if (!o.first && !o.as) this.cool()
      const doc = this.load(o.first ? (scope) => FIRST_AREA.includes(scope) : () => true)
      // it is this server that writes, in the name of somebody who may: what they make is theirs
      if (o.as) viewAs(doc, { user: o.as, admin: true })
      doc.on('update', (u: Uint8Array) => this.append(u))
      try {
        await f(doc)
      } finally {
        doc.destroy()
      }
    })
  }
  private load(wanted: (scope: string) => boolean) {
    const doc = new Y.Doc()
    for (const u of this.partsOf(wanted)) Y.applyUpdate(doc, u, STORED)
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
   * Does something with the document as the person a key acts as sees it; undefined if the key is not valid
   * (any more). What it changes is stored at the end, all of it, or nothing if it fails or is not for them to do.
   */
  private act<T>(keyHash: string, f: (c: Context) => Promise<T>): Promise<{ value: T } | undefined> {
    return this.alone(async () => {
      if (this.closed) return undefined
      // whose key it is: only the keys are looked at for that, they are few
      const keys = this.load((scope) => scope.startsWith('@')), person = apiKeys(keys).find((k) => k.hash === keyHash)?.actsAs
      // all of them are met now, not only this one: an unknown key is looked for only once as long as nothing changes
      this.keys.meet(keys)
      keys.destroy()
      if (!person) return undefined
      const as = this.asPerson(person)
      if (this.warm && (this.warm.person !== person || this.warm.who?.admin !== as?.admin)) this.cool()
      if (!this.warm) {
        const doc = this.load((scope) => this.scopes.mayRead(as, scope))
        viewAs(doc, { user: person, admin: !as || as.admin })
        this.warm = { doc, person, who: as }
        // as in the app: whoever moderates no area has one of their own, so that there is a place for what they enter
        if (as && !as.admin) {
          const made: Uint8Array[] = [], note = (u: Uint8Array) => void made.push(u)
          doc.on('update', note)
          ensureOwnArea(doc, person)
          doc.off('update', note)
          if (made.length) this.append(Y.mergeUpdates(made), undefined, true, as)
        }
      }
      const warm = this.warm, { doc } = warm, updates: Uint8Array[] = []
      clearTimeout(warm.timer)
      const keep = (u: Uint8Array, origin: unknown) => void (origin === STORED || updates.push(u))
      doc.on('update', keep)
      try {
        // looked up every time: a key may have been switched off a moment ago
        const who = this.keys.find(doc, keyHash)
        if (!who) return undefined
        const { actsAs, permissions } = who.key
        const value = await f({ doc, user: actsAs, may: (p) => permissions.includes(p), library: this.media.port(actsAs, this.storePhoto, this.viewer(as)) })
        if (updates.length) {
          const refused = this.append(updates.length === 1 ? updates[0] : Y.mergeUpdates(updates), undefined, true, as)
          if (refused.length) throw new NotAllowed(refused)
        }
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

  /** The states of all that are there whom a connection may see: who shares an area with it. */
  private seenBy(conn: Client): number[] {
    const who = this.whose(conn)
    if (who === null) return []
    const known = this.getAwareness().getStates(), ids = new Set<number>()
    for (const c of this.host.clients()) if (this.share(who, this.whose(c))) for (const id of c.state?.awarenessIds ?? []) if (known.has(id)) ids.add(id)
    return [...ids]
  }
  /** Whether two see anything of each other. */
  private share(a: Sender | undefined | null, b: Sender | undefined | null): boolean {
    if (a === null || b === null) return false
    if (!a || !b || a.admin || b.admin || a.person === b.person) return true
    const mine = new Set(this.scopes.areasOf(a.person))
    return this.scopes.areasOf(b.person).some((area) => mine.has(area))
  }

  /** `shown`: what it came in with. */
  connected(conn: Client, shown = '') {
    if (this.closed) return
    if (!shown) return this.greet(conn)
    // whose it is has to be known before anything goes in or out
    conn.setState({ ...conn.state, session: WAIT })
    this.asked.set(
      conn,
      this.sessions.of(shown).then(
        (session) => {
          this.asked.delete(conn)
          conn.setState({ ...conn.state, session: session ?? NONE })
          this.greet(conn)
        },
        () => void this.asked.delete(conn),
      ),
    )
  }
  private greet(conn: Client) {
    const who = this.whose(conn)
    if (who === null) return conn.close?.()
    // ask the device what it has that the server is missing: of what it may see
    const sv = who ? new Map([...this.sv].filter(([client]) => this.scopes.mayRead(who, this.scopes.scopeOf(client) ?? ''))) : this.sv
    this.send(conn, syncMessage(SYNC_STEP1, Y.encodeStateVector(sv)))
    const states = this.seenBy(conn)
    if (states.length) this.send(conn, this.awarenessMessage(states))
  }

  message(conn: Client, message: string | ArrayBuffer | ArrayBufferView) {
    if (this.closed || typeof message === 'string') return // custom messages are not used
    const wait = this.asked.get(conn)
    if (wait) return void wait.then(() => this.message(conn, message))
    const who = this.whose(conn)
    if (who === null) return
    const data = message instanceof ArrayBuffer ? new Uint8Array(message) : new Uint8Array(message.buffer, message.byteOffset, message.byteLength)
    try {
      const d = decoding.createDecoder(data)
      const type = decoding.readVarUint(d)
      if (type === MSG_SYNC) {
        const sub = decoding.readVarUint(d)
        const payload = decoding.readVarUint8Array(d)
        if (sub === SYNC_STEP1) {
          // What the device is missing of what it may see, part by part (each message stays small), then
          // "done". Parts whose changes the device already has are skipped; only their deletions are
          // collected and sent once, merged (otherwise every reconnect would resend them per part).
          const has = Y.decodeStateVector(payload)
          const deletions: Uint8Array[] = []
          // many small changes of one scope go as one message: whoever gets them stores each message by itself
          let group: { scope: string; updates: Uint8Array[]; size: number } | undefined
          const flush = () => {
            if (group) this.send(conn, syncMessage(SYNC_UPDATE, group.updates.length === 1 ? group.updates[0] : Y.mergeUpdates(group.updates)))
            group = undefined
          }
          for (const { scope, data: u } of this.rowsOf((scope) => this.scopes.mayRead(who, scope))) {
            const { to } = Y.parseUpdateMeta(u)
            const known = [...to].every(([client, clock]) => (has.get(client) ?? 0) >= clock)
            if (known) deletions.push(Y.diffUpdate(u, Y.encodeStateVector(to)))
            else {
              const diff = Y.diffUpdate(u, payload)
              if (diff.byteLength <= 2) continue
              if (group && (group.scope !== scope || group.size + diff.byteLength > CHUNK_BYTES)) flush()
              group ??= { scope, updates: [], size: 0 }
              group.updates.push(diff)
              group.size += diff.byteLength
            }
          }
          flush()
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
        for (const c of this.host.clients()) if ((c !== conn || !c.isServer) && this.share(who, this.whose(c))) this.send(c, msg)
      } else if (type === MSG_QUERY_AWARENESS) {
        this.send(conn, this.awarenessMessage(this.seenBy(conn)))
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
      for (const one of ['event', 'task']) this.db().exec(`DELETE FROM ${one}_versions WHERE created_at < ? AND etag NOT IN (SELECT etag FROM ${one}s WHERE ${one}s.id = ${one}_versions.id)`, Date.now() - CARD_VERSION_DAYS * DAY)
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
    await this.withDocument((doc) => this.iphone.writeDav(doc), { first: true })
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
    const who = await this.signedIn(request)
    // contacts and calendar know no areas yet: they are what is in the first one
    return who && this.inFirst(this.asPerson(who.id)) ? who : null
  }
  private async signedIn(request: Request): Promise<Viewer | null> {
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

  /**
   * What somebody may not ask for: the answer to give then. Backups hold everything, so they are for who may
   * see everything; profile pictures, map data and the counts know no areas yet and are for who has the first
   * one. Of the library everybody gets what lies in their areas (`viewer`).
   */
  async refuses(request: Request): Promise<Response | undefined> {
    const path = new URL(request.url).pathname.replace(/^\/parties\/[^/]+\/[^/]+/, ''), who = await this.sessions.asks(request)
    if (who === null) return new Response('Unauthorized', { status: 401 })
    const may = /^\/(backups?(\/|$)|media\/meet$)/.test(path) ? AddressBook.all(who) : /^\/((photos|geo|usage|storage)(\/|$)|media\/allowed)/.test(path) ? this.inFirst(who) : true
    if (may) return undefined
    // what a device asks for again and again to keep up: nothing is there for them, which is no fault
    if (request.method === 'GET' && /^\/(geo|usage)$/.test(path)) return json({ until: 0, more: false, entries: [], rows: [] })
    return new Response('Not for this account', { status: 403 })
  }

  /**
   * The key for Claude (src/server/ai.ts), put in in the app: only here, never in the address book, a backup or on
   * another server. Nobody gets it back: the app only sees how it ends.
   */
  claudeKey = () => this.getMeta('claudeKey') || undefined
  private async keyRequest(request: Request): Promise<Response> {
    const who = await this.sessions.asks(request), { tryKey } = this.host
    if (who === null) return new Response('Unauthorized', { status: 401 })
    if (!tryKey) return new Response('Not found', { status: 404 })
    const may = AddressBook.all(who), is = () => json({ set: !!this.claudeKey(), may, ...(may && this.claudeKey() ? { end: this.claudeKey()!.slice(-4) } : {}) } satisfies ClaudeKeyIs)
    if (request.method === 'GET') return is()
    if (request.method !== 'POST') return new Response(null, { status: 405 })
    if (!may) return new Response('Not for this account', { status: 403 })
    const { key } = ((await request.json().catch(() => null)) ?? {}) as { key?: unknown }
    if (typeof key !== 'string') return new Response('Bad key', { status: 400 })
    const next = key.trim(), why = !next ? '' : /^sk-ant-[\w-]{20,300}$/.test(next) ? await tryKey(next) : 'wrong'
    if (why) return Response.json({ why }, { status: 422 })
    this.setMeta('claudeKey', next)
    return is()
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
    if (url.pathname === '/api/ai/key') return this.keyRequest(request)
    const path = url.pathname.replace(/^\/parties\/[^/]+\/[^/]+/, '')
    const sql = this.db()
    const no = await this.refuses(request)
    if (no) return no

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
    if (path === '/api-keys' && request.method === 'GET') {
      const who = await this.sessions.asks(request), used = this.keys.usage()
      if (!who || who.admin) return json(used)
      // everybody their own: when the keys of others were used is nothing for them
      const own = this.load((scope) => scope === `@${who.person}`), mine = new Set(apiKeys(own).map((k) => k.id))
      own.destroy()
      return json(Object.fromEntries(Object.entries(used).filter(([id]) => mine.has(id))))
    }

    if (path === '/usage') return this.usage.request(request)

    // another server is about to join its address book with this one: everything is kept as it is before
    if (path === '/media/meet' && request.method === 'POST') {
      if (!url.searchParams.has('empty')) await this.backupAll()
      return new Response(this.wholeDocument(), { headers: { 'content-type': 'application/octet-stream' } })
    }

    if (path.startsWith('/media/allowed')) return (await this.allowed.request(request, path)) ?? new Response('Not found', { status: 404 })

    if (path === '/media' || path.startsWith('/media/')) {
      if (path === '/media') this.host.later(this.adoptPhotos().then(() => this.tidyTexts()).then(() => this.matchNotes()))
      return this.media.request(request, path, this.viewer(await this.sessions.asks(request)))
    }

    if (path === '/geo' || path.startsWith('/geo/')) return (await this.maps.request(request, path)) ?? new Response('Not found', { status: 404 })

    if (path === '/storage' && request.method === 'GET') {
      const one = <T>(q: string) => sql.exec(q).toArray()[0] as T, media = this.media.stats()
      return json({
        used: this.used(media),
        databaseBytes: this.host.databaseBytes(),
        document: this.totalSize(),
        chunks: one<{ n: number }>('SELECT COUNT(*) AS n FROM parts').n,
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
