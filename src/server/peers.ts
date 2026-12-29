import * as decoding from 'lib0/decoding'
import * as Y from 'yjs'
import { withCopy } from '../model/copies'
import { uid } from '../model/ids'
import { applyPatch, AT_ONCE_OF, isLost, PART_BYTES, PREVIEW_SIZES, type ExifTag, type Media, type MediaCreate, type MediaPatch, type MediaTextRow, type PreviewSize } from '../model/media'
import { fromBase64 } from './mediaText'
import { isPlain, MAX_WRITTEN } from '../model/writtenText'
import { failed, isReadable, isTemporary, refused, type SendError } from '../model/transfer'
import type { AddressBook, Client } from './book'
import type { Frees, Held, ServerInfo, Used } from './homes'
import { mayDrop, SERVERS, type ServerKind } from './kinds'
import { BULK, contentOf, isNewer, SYNCED, type Synced } from './media'
import { decodeUpdates } from '../model/updates'
import { pack, unpack, type Packed } from './pack'
import type { FileStore, Sql } from './ports'
import type { UsageRow } from './usage'

/*
 * A server and the others that have the same address book. This one works on its own; whenever it
 * reaches another, both bring each other up to date. It is what a device asks (`request`):
 *
 * - What it has it answers itself. What is missing (the original of a photo) it gets from the
 *   others, in the order of `ORDER`, and keeps it.
 * - What is changed is stored here first. The other servers get it from the outbox, in order and as
 *   often as it takes; a file stays here at least until then.
 * - What changed elsewhere comes over the open connection, or, after a while without one,
 *   everything since the last number that is known of that server (`since`).
 *
 * The document of the address book needs no outbox: with each connection both sides say what they
 * have and send each other the rest (Yjs), as with every device. The other server sees nothing but
 * another device, so it can be of an older version.
 *
 * In the browser (src/browser/server.worker.ts) it knows one other, which has everything the browser has.
 *
 * A server on a computer (src/archive) can have any number of them, and an address book of its own from
 * before (`merge`). Then all become one:
 *
 * - `meet`: before the first connection both keep a copy of what they have, and the documents are brought
 *   together (join.ts). Then everything from there is fetched, and everything from here is sent
 *   (`everything`), where it is only taken if it is new.
 * - What comes from one goes on to all others (`forward`), as whole entries (`sync`). Of two versions
 *   everybody takes the newer one, so it doesn't matter in which order or by which way they come, and
 *   what changes nothing goes no further.
 */

/** who is asked first for something that is not here */
const ORDER: ServerKind[] = ['relay', 'archive', 'device']
/** so many files are sent at once */
const LANES = 3
/** bigger originals that were only looked at are not kept */
const KEEP_FILE = 50_000_000
/** nothing heard for so long: asked for a sign, and given up a little later */
const QUIET = 25_000, DEAD = 45_000
/** map data and counters are not said over the connection */
const AGAIN = 10 * 60_000
/** what a server has is asked so long after the last change */
const PROBE_AFTER = 4000
const LIVE = '__YPS:'
const QUERY_AWARENESS = new Uint8Array([3])

export type Line = { send(data: Uint8Array): void; close(): void }
/** How another server is reached; paths begin after the name of the address book. Throws a `SendError`. */
export type Transport = {
  request(path: string, init?: RequestInit): Promise<Response>
  put(path: string, body: Blob, type: string, onProgress?: (sent: number) => void): Promise<string>
  /** `version`: that of the server, as soon as it is known. If it does not fit, no connection is made. */
  open(on: { version?: (v: string) => void; open: () => void; message: (data: string | Uint8Array) => void; close: () => void }): Line
  /** false: this server does not take the password any more; undefined: not reached */
  welcome(): Promise<boolean | undefined>
}
export type PeersHost = {
  sql: Sql
  transaction: <T>(f: () => T) => T
  book: AddressBook
  files: FileStore & { blob(key: string): Promise<Blob | null>; keep(key: string, blob: Blob, type: string): Promise<void>; /** the file of this entry belongs to that one from now on */ became?(id: string, known: string): void }
  clients: Set<Client>
  transport: (url: string) => Transport
  online: () => boolean
  /** something in `state` is different now */
  changed: () => void
  /** how much of a file is sent, 0 to 1 */
  progress: (id: string, part: number) => void
  /** the original of a file stays here, whoever else has it */
  stays: (id: string) => boolean
  /**
   * An archive says who it is and which files it has (homes.ts). It never sends originals: what was
   * put here directly is said to be here, and the others only get its entry and its previews.
   */
  archive?: { id: string; name: string; /** that server may delete originals that are here */ frees: (url: string) => Frees; used: () => Used; /** where it can be reached */ at?: () => string[] }
  /** This server had an address book before it knew the others, and passes on what it hears. `before`: keeps a copy of everything. */
  merge?: { /** how it says who it is when it asks whether it may bring something (allowed.ts) */ me: { id: string; name: string; kind: ServerKind }; before(): void }
  /** servers that are only asked for files nobody else has; nothing else is exchanged with them */
  sources?: () => Source[]
}
export type Source = { id: string; name: string; server: Transport }
/** One server of the list, as it is written down. */
export type Peer = { id: string; name: string; url: string; kind: ServerKind; /** the address book here is a copy of the one there: nobody has to be asked */ same?: boolean }

export type Fault = { status?: number; kind?: string }
export type Waiting = { id: string; size: number; stage: 'waiting' | 'sending'; fault?: Fault; tries: number }
/** What else waits for a server, one of each kind per thing. */
export type WaitingChange = { id: string; what: 'entry' | 'text' | 'found' | 'stream' | 'photo'; fault?: Fault }
export type PeerState = Peer & {
  /** which one it runs, once it was reached */
  version?: string
  connected: boolean
  /** has everything of the address book that is here, and the other way round */
  synced: boolean
  /** everything was brought here once */
  loaded: boolean
  /** how much of that, 0 to 1 */
  part: number
  lastSyncAt: number
  /** the password is not the right one any more */
  rejected: boolean
  /** which changes of the address book it has, as Yjs says it */
  has?: Uint8Array
  files: Waiting[]
  changes: WaitingChange[]
}

/** A row of the database takes 2 MB; more letters (up to three bytes each) or bytes than this do not wait in the outbox themselves. */
const LONG = 600_000
type Kind = 'sync' | 'counts' | 'create' | 'patch' | 'text' | 'parts' | 'photo' | 'geo' | 'usage' | 'preview' | 'file' | 'stream' | 'held' | 'gone'
type Out = { n: number; peer: string; kind: Kind; id: string; detail: string; data: string | ArrayBuffer | null; at: number; tries: number; fault: string | null }
/** sent on their own, several at once */
const BIG: Kind[] = ['preview', 'file', 'stream']
const isBig = (r: Out) => BIG.includes(r.kind)

/** `met`: 0 not yet, 1 the address books are one here, 2 everything else was fetched once, too */
type Row = Omit<Peer, 'same'> & { met: number; /** 0: things are only fetched until somebody there says yes; 1: may bring something; 2: everything from here was put on its way */ ok: number; media: number; texts: number; geo: number; usage: number; has: ArrayBuffer | null; synced_at: number; loaded: number }
const SINCE = ['media', 'texts', 'geo', 'usage'] as const
type What = (typeof SINCE)[number]

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
const JSON_TYPE = { 'content-type': 'application/json' }
const entryOf = async (res: Response) => ((await res.json()) as { entry: Media }).entry
/** The answer for a device when another server was needed and did not help. */
export const answerOf = (err: unknown) => {
  const { status, kind } = err as SendError
  return new Response(null, { status: status ?? 503, headers: { ...(kind ? { 'x-kind': kind } : {}) } })
}

/** The connection with one other server. */
class Link {
  row: Row
  readonly server: Transport
  private host: PeersHost
  private outbox: Outbox
  private line?: Line
  private client?: Client
  private heard = 0
  private wait = 1000
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private on = false
  connected = false
  synced = false
  rejected = false
  version?: string
  part = 0

  constructor(row: Row, host: PeersHost, outbox: Outbox) {
    this.row = row
    this.host = host
    this.outbox = outbox
    this.server = host.transport(row.url)
  }

  private after(name: string, ms: number, f: () => void) {
    clearTimeout(this.timers.get(name))
    this.timers.set(name, setTimeout(f, ms))
  }
  private set(more: Partial<Row>) {
    Object.assign(this.row, more)
    for (const [k, v] of Object.entries(more)) this.host.sql.exec(`UPDATE peers SET ${k} = ? WHERE id = ?`, v as never, this.row.id)
  }

  /** Whether something from here goes there. */
  get may() {
    return !this.host.merge || this.row.ok > 0
  }
  /** Asks there whether somebody said yes. */
  private async ask() {
    if (this.may || !this.host.merge) return
    const { ok } = (await (await this.server.request('/media/allowed/ask', { method: 'POST', body: JSON.stringify(this.host.merge.me), headers: JSON_TYPE })).json()) as { ok: boolean }
    if (!ok || !this.on) return
    this.set({ ok: 1 })
    // what is here is asked for when a connection begins
    if (this.connected) this.again()
  }

  start() {
    this.on = true
    this.open()
  }
  stop() {
    this.on = false
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
    this.closed()
  }
  /** Somebody is here again, or there is a net again: at once instead of later. */
  wake() {
    if (!this.on) return
    this.wait = 1000
    if (!this.line) this.open()
    else if (Date.now() - this.heard > QUIET) this.check()
    this.outbox.soon(0)
  }
  again() {
    this.rejected = false
    this.closed()
    this.wake()
  }

  // ---------------------------------------------------------------- the open connection

  private open() {
    if (!this.on || this.line) return
    if (!this.host.online()) return this.after('open', 5000, () => this.open())
    if (this.host.merge && !this.row.met) return void this.meet()
    const line = this.server.open({
      version: (v) => {
        this.version = v
        this.host.changed()
      },
      open: () => {
        if (this.line !== line) return
        this.connected = true
        this.rejected = false
        this.wait = 1000
        this.heard = Date.now()
        const client: Client = {
          isServer: true,
          state: null,
          setState: (s) => void (client.state = s),
          // before a yes it is only told what is here already, so that it sends the rest
          send: (m) => typeof m !== 'string' && (this.may || (m[0] === 0 && m[1] === 0)) && line.send(m),
        }
        this.client = client
        this.host.clients.add(client)
        this.host.book.connected(client)
        this.check()
        this.host.changed()
        void this.greet().then(() => this.outbox.soon(0))
        void this.pull()
      },
      message: (data) => this.line === line && this.message(data),
      close: () => this.line === line && this.lost(),
    })
    this.line = line
    this.after('opening', 20_000, () => this.line === line && !this.connected && this.lost())
  }
  private meeting = false
  /** The first time: two address books become one. */
  private async meet() {
    if (this.meeting) return
    this.meeting = true
    try {
      await this.ask()
      // nothing is here yet, or it may not get there: then nothing changes there, either
      const empty = this.host.book.isEmpty(), theirs = decodeUpdates(new Uint8Array(await (await this.server.request(`/media/meet${empty || !this.may ? '?empty=1' : ''}`, { method: 'POST' })).arrayBuffer()))
      if (!this.on) return
      if (!empty) this.host.merge!.before()
      await this.host.book.join(theirs)
      if (!this.on) return
      this.set({ met: 1 })
      this.outdated = this.rejected = false
      this.wait = 1000
      this.after('open', 0, () => this.open())
    } catch (err) {
      const { status, kind } = err as SendError
      if (!status && !kind) console.error('meet', err)
      this.outdated = [400, 404].includes(status ?? 0)
      this.rejected = status === 401
      this.after('open', this.wait, () => this.open())
      this.wait = Math.min(this.wait * 2, 30_000)
    } finally {
      this.meeting = false
      this.host.changed()
    }
  }
  /** An archive has to be known before it can say what it has. */
  outdated = false
  frees = false
  async greet() {
    const me = this.host.archive
    if (!this.may) return
    if (!me) return this.introduce()
    try {
      const { servers, frees } = (await (await this.server.request('/media/servers', { method: 'POST', body: JSON.stringify({ ...me, frees: me.frees(this.row.url), used: me.used(), at: me.at?.(), kind: 'archive' }), headers: JSON_TYPE })).json()) as { servers: ServerInfo[]; frees: boolean }
      this.outdated = false
      this.frees = frees
      this.known(servers)
      await this.introduce()
    } catch (err) {
      // a version from before there were archives
      this.outdated = [400, 404].includes((err as SendError).status ?? 0)
      this.host.changed()
    }
  }
  /** Which archives there are, and where. */
  async servers() {
    this.known((await (await this.server.request('/media/servers').catch((err: SendError) => (err.status ? json([]) : Promise.reject(err)))).json()) as ServerInfo[])
  }
  private known(servers: ServerInfo[]) {
    const { homes } = this.host.book.library
    for (const s of servers) if (this.host.merge) homes.heard(s)
      else homes.meet(s, s.seenAt)
  }
  /** Which other archives there are. */
  private async introduce() {
    const me = this.host.archive?.id, servers = this.host.merge ? this.host.book.library.homes.servers().filter((s) => s.id !== me) : []
    if (servers.length) await this.server.request('/media/sync', { method: 'POST', body: JSON.stringify({ servers }), headers: JSON_TYPE }).catch((err: SendError) => err.status || err.kind || console.error('servers', err))
  }
  private closed() {
    const { line, client } = this
    this.line = this.client = undefined
    this.connected = this.synced = false
    if (client) {
      this.host.clients.delete(client)
      this.host.book.disconnected(client)
    }
    line?.close()
    this.host.changed()
  }
  private lost() {
    const never = !this.connected
    this.outbox.forget()
    this.closed()
    // a wrong password looks like a server that is not there
    if (never && this.host.online())
      void this.server.welcome().then((ok) => {
        if (ok === undefined || this.rejected === !ok) return
        this.rejected = !ok
        this.host.changed()
      })
    this.after('open', this.wait * (0.7 + Math.random() * 0.6), () => this.open())
    this.wait = Math.min(this.wait * 2, 30_000)
  }
  /** Whether anything is heard at all: a phone loses its connection without noticing. */
  private check() {
    const quiet = Date.now() - this.heard
    if (!this.line) return
    if (quiet > DEAD) return this.again()
    if (quiet > QUIET - 1000) this.line.send(QUERY_AWARENESS)
    this.after('check', quiet > QUIET - 1000 ? DEAD - quiet + 100 : QUIET - quiet, () => this.check())
  }

  private message(data: string | Uint8Array) {
    this.heard = Date.now()
    if (typeof data === 'string') return void (data.startsWith(LIVE) && this.live(JSON.parse(data.slice(LIVE.length)) as { media?: Media[]; mediaText?: MediaTextRow; allowed?: boolean }))
    this.host.book.message(this.client!, data)
    if (data[0] !== 0) return
    // sync messages: what it has; everything that was missing here is there; a change
    if (data[1] === 0) this.hasNow(data)
    else {
      if (data[1] === 1) {
        this.synced = true
        this.ahead('book')
      }
      this.set({ synced_at: Date.now() })
      this.moved()
      this.host.changed()
    }
  }
  private hasNow(message: Uint8Array) {
    const d = decoding.createDecoder(message)
    decoding.readVarUint(d)
    decoding.readVarUint(d)
    this.set({ has: decoding.readVarUint8Array(d).slice().buffer })
  }
  /** The address book changed, here or there: a while later it is asked what it has. */
  moved() {
    if (this.connected) this.after('probe', PROBE_AFTER, () => void this.probe())
  }
  /** Asks what it has: it says so as soon as a connection is open. false: not reached. */
  probe(ms = 5000): Promise<boolean> {
    return new Promise((resolve) => {
      const done = (ok: boolean) => {
        clearTimeout(timer)
        resolve(ok)
        line.close()
        if (ok) this.host.changed()
      }
      const timer = setTimeout(() => done(false), ms)
      const line = this.server.open({
        open: () => {},
        message: (m) => {
          if (typeof m === 'string' || m[0] !== 0 || m[1] !== 0) return
          this.hasNow(m)
          done(true)
        },
        close: () => done(false),
      })
    })
  }

  // ---------------------------------------------------------------- what changed there

  /** the parts of the first time, for how far it is */
  private done = new Set<string>()
  private ahead(what: string) {
    this.done.add(what)
    this.part = this.done.size / (SINCE.length + 1)
    if (!this.row.loaded && this.part === 1) this.set({ loaded: 1 })
    this.host.changed()
  }

  private pulling?: Promise<void>
  private more = false
  /** Everything since the last time. */
  pull(): Promise<void> {
    if (this.pulling) {
      this.more = true
      return this.pulling
    }
    return (this.pulling = (async () => {
      do {
        this.more = false
        for (const what of SINCE) {
          while (await this.page(what));
          this.ahead(what)
        }
      } while (this.more)
      await this.outbox.renames()
      if (this.host.merge && this.row.met === 1) this.set({ met: 2 })
      if (this.host.merge && this.row.ok === 1)
        this.host.transaction(() => {
          this.outbox.everything(this.row.id)
          this.set({ ok: 2 })
        })
      // somebody may have said yes, and it was not heard
      await this.ask()
      // names of the archives, for saying where a file is; an older version knows none
      if (!this.host.archive || this.host.merge) await this.servers()
      this.after('pull', AGAIN, () => void this.pull())
    })()
      .catch((err: SendError) => {
        if (!err.status && !err.kind) console.error('pull', err)
        if (this.connected) this.after('pull', 15_000, () => void this.pull())
      })
      .finally(() => {
        this.pulling = undefined
        // asked for while the last of it was done
        if (this.more && this.connected) this.after('pull', 0, () => void this.pull())
      }))
  }
  private async page(what: What): Promise<boolean> {
    const { book, transaction } = this.host, since = this.row[what]
    const path = { media: '/media', texts: '/media/texts', geo: '/geo', usage: '/usage' }[what]
    const page = (await (await this.server.request(`${path}?since=${since}`)).json()) as { until: number; more: boolean; entries?: unknown[]; texts?: MediaTextRow[]; rows?: UsageRow[] }
    transaction(() => {
      if (what === 'media') this.outbox.take(this.row.id, page.entries as Media[])
      else if (what === 'texts') for (const t of page.texts!) this.outbox.takeText(this.row.id, t)
      else if (what === 'geo') {
        const news = book.takeGeo(page.entries as { key: string; at?: number }[])
        if (this.host.merge) for (const key of news) this.outbox.add('geo', key, null, '', Date.now(), { but: this.row.id })
      } else if (this.host.merge) {
        // counted here and not known there yet
        const waiting = this.outbox.of(this.row.id, 'usage').map((r) => JSON.parse(r.data as string) as { who: string; views: Record<string, number> })
        const news = book.joinUsage(page.rows!.map(([thing, who, views, changes]) => [thing, who, views + waiting.reduce((n, b) => n + (b.who === who ? (b.views[thing] ?? 0) : 0), 0), changes]))
        if (news.length) this.outbox.add('counts', crypto.randomUUID(), JSON.stringify(news), '', Date.now(), { but: this.row.id })
      } else book.takeUsage(page.rows!, this.outbox.of(this.row.id, 'usage').map((r) => JSON.parse(r.data as string) as { who: string; views: Record<string, number> }))
      // it may have said something newer meanwhile
      this.set({ [what]: Math.max(this.row[what], page.until) })
    })
    return page.more
  }
  private live({ media, mediaText, allowed }: { media?: Media[]; mediaText?: MediaTextRow; allowed?: boolean }) {
    if (allowed) {
      void this.ask().catch(() => {})
      // a device: whoever looks at it hears of the question
      if (!this.host.merge) this.host.book.tell({ allowed: true })
    }
    this.host.transaction(() => {
      if (media) {
        this.outbox.take(this.row.id, media)
        for (const m of media) {
          if (m.seq === this.row.media + 1) this.set({ media: m.seq })
          else if (m.seq > this.row.media) void this.pull()
        }
        this.host.changed()
      }
      if (mediaText) {
        // something was missed, or it was too long to be sent around
        if (mediaText.more || mediaText.seq > this.row.texts + 1) return void this.pull()
        this.outbox.takeText(this.row.id, mediaText)
        if (mediaText.seq > this.row.texts) this.set({ texts: mediaText.seq })
      }
    })
  }

  state(): PeerState {
    const { id, name, url, kind, has, synced_at, loaded } = this.row
    return { id, name, url, kind, connected: this.connected, synced: this.synced, rejected: this.rejected, version: this.version, loaded: !!loaded, part: loaded ? 1 : this.part, lastSyncAt: synced_at, ...(has ? { has: new Uint8Array(has) } : {}), ...this.outbox.state(id) }
  }
}

/** What the other servers do not have yet. */
class Outbox {
  private host: PeersHost
  links: Link[] = []
  /** being sent: what is changed now needs a row of its own */
  private busy = new Set<number>()
  private stages = new Map<string, 'sending'>()
  private timer?: ReturnType<typeof setTimeout>
  private wait = 2000
  private stopped = false

  constructor(host: PeersHost) {
    this.host = host
    host.sql.exec(`CREATE TABLE IF NOT EXISTS outbox (n INTEGER PRIMARY KEY AUTOINCREMENT, peer TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', data BLOB, at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, fault TEXT)`)
    host.sql.exec(`CREATE INDEX IF NOT EXISTS outbox_id ON outbox (id)`)
  }
  stop() {
    this.stopped = true
    clearTimeout(this.timer)
  }

  private rows = (where: string, ...args: (string | number)[]) => this.host.sql.exec<Out>(`SELECT * FROM outbox WHERE ${where} ORDER BY n`, ...args).toArray()
  private some = (most: number, where: string, ...args: (string | number)[]) => this.host.sql.exec<Out>(`SELECT * FROM outbox WHERE ${where} ORDER BY n LIMIT ${most}`, ...args).toArray()
  of = (peer: string, kind: Kind) => this.rows('peer = ? AND kind = ?', peer, kind)
  has = (id: string) => this.host.sql.exec('SELECT 1 FROM outbox WHERE id = ? LIMIT 1', id).toArray().length > 0
  private remove = (r: Out) => void this.host.sql.exec('DELETE FROM outbox WHERE n = ?', r.n)

  /** For every other server, or for all `but` one, or `only` one. */
  add(kind: Kind, id: string, data: string | Uint8Array | null = null, detail = '', at = Date.now(), { but, only }: { but?: string; only?: string } = {}) {
    const { sql } = this.host
    // too much for a row: when it is sent, all there is of the text then goes
    if ((kind === 'text' || kind === 'parts') && data && data.length > LONG) data = null
    for (const { row, may } of this.links) {
      // as soon as it may, everything goes there at once
      if (!may || row.id === but || (only && row.id !== only)) continue
      const waiting = this.rows('peer = ? AND id = ?', row.id, id).filter((r) => !this.busy.has(r.n))
      const last = waiting.at(-1), same = waiting.filter((r) => r.kind === kind && r.detail === detail)
      if (kind === 'patch' && last?.kind === 'patch') {
        // typing: only the last of the same fields is sent
        const a = JSON.parse(last.data as string) as MediaPatch, b = JSON.parse(data as string) as MediaPatch
        if (!a.links && !b.links && a.deleted === undefined && b.deleted === undefined && a.by === b.by) {
          sql.exec('UPDATE outbox SET data = ?, at = ? WHERE n = ?', JSON.stringify({ ...b, props: { ...a.props, ...b.props } }), at, last.n)
          continue
        }
      } else if (kind === 'text' && same.length) {
        const r = same.at(-1)!
        const both = r.data && data ? Y.mergeUpdates([new Uint8Array(r.data as ArrayBuffer), data as Uint8Array]) : null
        sql.exec('UPDATE outbox SET data = ? WHERE n = ?', both && both.length <= LONG ? both : null, r.n)
        continue
      } else if (!['create', 'patch', 'text', 'usage'].includes(kind)) same.forEach(this.remove)
      sql.exec('INSERT INTO outbox (peer, kind, id, detail, data, at) VALUES (?, ?, ?, ?, ?, ?)', row.id, kind, id, detail, data, at)
    }
    this.host.changed()
    this.soon()
  }

  // ---------------------------------------------------------------- several servers (`merge`)

  /** An entry is different now: all others hear of it. `gone`: archives that don't have it any more. */
  forward(id: string, but?: string, gone: string[] = []) {
    if (!this.host.merge) return
    for (const { row } of this.links) {
      if (row.id === but) continue
      const before = this.rows(`peer = ? AND id = ? AND kind = 'sync'`, row.id, id).flatMap((r) => (r.data ? (JSON.parse(r.data as string) as string[]) : []))
      const all = [...new Set([...before, ...gone])]
      this.add('sync', id, all.length ? JSON.stringify(all) : null, '', Date.now(), { only: row.id })
    }
  }
  /** Before something that may change these entries; what it gives is called afterwards, and passes on what did. */
  watch(ids: string[], but?: string): () => void {
    const { library } = this.host.book, look = () => ids.map((id) => library.entry(id)), before = look()
    return () => look().forEach((m, i) => {
      const old = before[i]
      if (!m || (m.purged && !old)) return
      const gone = (old?.homes ?? []).filter((h) => !m.homes?.includes(h)), more = (m.homes ?? []).some((h) => !old?.homes?.includes(h))
      if (!old || gone.length || more || contentOf(old) !== contentOf(m) || (m.preview === 'ok' && old.preview !== 'ok')) this.forward(m.id, but, gone)
    })
  }
  /** All there is here is on its way to a server that is new; it only takes what it does not have. */
  everything(peer: string) {
    const { sql } = this.host, now = Date.now()
    const all = (kind: Kind, from: string) => sql.exec(`INSERT INTO outbox (peer, kind, id, detail, data, at) SELECT ?, ?, ${from}`, peer, kind)
    all('sync', `id, '', NULL, ${now} FROM media WHERE purged = 0 ORDER BY seq`)
    all('photo', `id, '', NULL, ${now} FROM photos`)
    all('geo', `key, '', NULL, ${now} FROM geo`)
    const rows = sql.exec<{ thing: string; who: string; views: number; changes: number }>('SELECT thing, who, views, changes FROM usage').toArray().map((r): UsageRow => [r.thing, r.who, r.views, r.changes])
    for (let i = 0; i < rows.length; i += 2000) this.add('counts', crypto.randomUUID(), JSON.stringify(rows.slice(i, i + 2000)), '', now, { only: peer })
    this.host.changed()
    this.soon()
  }
  /** Files that got another ID because the other server knew them already: what names them is changed once, for many. */
  async renames() {
    if (!this.host.merge) return
    const { sql, book } = this.host, all = sql.exec<{ old: string; now: string }>('SELECT old, now FROM renamed').toArray()
    if (!all.length) return
    const ids = new Map(all.map((r) => [r.old, r.now]))
    // a -> b -> c
    for (const [old] of ids) for (let to = ids.get(ids.get(old)!); to && to !== old; to = ids.get(to)) ids.set(old, to)
    const touched = sql.exec<{ id: string }>('SELECT id FROM media WHERE purged = 0 AND EXISTS (SELECT 1 FROM renamed WHERE instr(media.props, renamed.old)) UNION SELECT media AS id FROM media_mentions WHERE thing IN (SELECT old FROM renamed)').toArray().map((r) => r.id)
    const done = this.watch(touched)
    await book.renamed(ids)
    done()
    // a text is no part of the entry
    for (const id of touched) this.forward(id)
    for (const old of ids.keys()) sql.exec('DELETE FROM renamed WHERE old = ?', old)
  }
  private rename = (old: string, now: string) => this.host.merge && this.host.sql.exec('INSERT OR REPLACE INTO renamed (old, now) VALUES (?, ?)', old, now)

  /** How an entry is here after another server said how it is there. */
  private joined(peer: string, m: Media): Media {
    const { library } = this.host.book, link = this.links.find((l) => l.row.id === peer)!, first = link.row.met < 2, /** what is newer here was not said there */ untold = link.row.ok < 2
    const waiting = this.rows('peer = ? AND id = ?', peer, m.id), has = (kind: Kind) => waiting.some((r) => r.kind === kind)
    const there = waiting.reduce((x, r) => (r.kind === 'patch' ? applyPatch(x, JSON.parse(r.data as string) as MediaPatch, r.at) : x), m)
    let own = library.entry(m.id), best = there
    if (first && !own && !m.purged && this.links.every((l) => l === link || !l.row.met)) {
      // the same file under two IDs: theirs stays, with what is known here
      const same = library.sameFile(m)
      if (same) {
        this.host.files.became?.(same.id, m.id)
        this.rename(same.id, m.id)
        this.host.sql.exec('DELETE FROM outbox WHERE id = ?', same.id)
        const links = same.links.filter((l) => !m.links.some((x) => x.thing === l.thing)), copies = withCopy(m, { name: same.name, at: same.createdAt, by: same.createdBy }, uid()) ?? m.props.copies, props = { ...same.props, ...m.props, ...(copies ? { copies } : {}) }
        best = { ...m, props, links: [...m.links, ...links], preview: m.preview === 'ok' ? 'ok' : m.preview, homes: [...new Set([...(m.homes ?? []), ...(same.homes ?? [])])] }
        if (contentOf(best) !== contentOf(m)) best.updatedAt = Math.max(m.updatedAt, same.updatedAt) + 1
        library.forget(same.id)
        return { ...best, ready: m.ready || same.ready, away: m.ready ? m.away : same.away }
      }
    }
    if (own?.purged) own = undefined
    // with several servers one may still say what another one changed since: it is told
    const late = !!own && !first && !untold && this.links.length > 1 && !['create', 'patch', 'sync'].some((k) => has(k as Kind)) && isNewer(own, there)
    if (late) this.add('sync', m.id, null, '', Date.now(), { only: peer })
    if (late) best = own!
    else if (own && (first || untold || has('sync'))) {
      const mine = isNewer(own, there)
      best = mine ? own : there
      if (first) {
        // nothing gets lost that only one of them had
        const other = mine ? there : own, links = other.links.filter((l) => !best.links.some((x) => x.id === l.id))
        if (links.length || (best.deletedAt && !other.deletedAt)) best = { ...best, links: [...best.links, ...links], deletedAt: other.deletedAt && best.deletedAt, updatedAt: Math.max(own.updatedAt, m.updatedAt) + 1 }
        if (!best.deletedAt) delete best.deletedAt
      }
    }
    const lost = has('gone') ? this.host.archive?.id : undefined, homes = [...new Set([...(m.homes ?? []), ...(waiting.length || first || untold ? (own?.homes ?? []) : [])])].filter((h) => h !== lost)
    const only = this.links.length === 1, mine = !!own?.ready && (has('file') || !m.ready || (!only && !own.away))
    return {
      ...best,
      size: best.props.written ? best.size : mine ? own!.size : m.size,
      ready: mine || m.ready,
      away: mine ? own!.away : m.away,
      homes: homes.length ? homes : undefined,
      preview: m.preview === 'ok' || !own ? m.preview : own.preview,
      w: m.w ?? own?.w,
      h: m.h ?? own?.h,
    }
  }
  private takeJoined(peer: string, entries: Media[]) {
    const { library } = this.host.book, { sql } = this.host
    const done = this.watch(entries.map((m) => m.id), peer)
    for (const m of entries) {
      const own = library.entry(m.id)
      if (m.purged) {
        // changed here since, and not in the trash: it goes there again
        if (own && !own.purged && !own.deletedAt && isNewer(own, m) && this.has(m.id)) continue
        sql.exec('DELETE FROM outbox WHERE id = ?', m.id)
        library.take([{ entry: m }])
      } else library.take([{ entry: this.joined(peer, m) }])
    }
    done()
  }

  /** What another server gets of an entry. */
  private async synced(r: Out): Promise<Synced | undefined> {
    const { library } = this.host.book, m = library.entry(r.id)
    if (!m) return undefined
    const gone = r.data ? { gone: JSON.parse(r.data as string) as string[] } : {}
    if (m.purged) return { entry: m, ...gone }
    // a file that is still to come from here, not from an archive
    const entry = { ...m, ready: m.ready && !(await this.sends(m)) }, text = library.texts.of(m.id)
    let exif: string | undefined = library.exif(m.id)
    if (exif === undefined && !m.props.written) for (const l of this.links) exif ??= await l.server.request(`/media/${m.id}/exif`).then((x): Promise<string | undefined> => x.text(), () => undefined)
    return { entry, ...gone, ...(exif && exif !== '[]' ? { exif: JSON.parse(exif) as ExifTag[] } : {}), ...(text?.parts || text?.state ? { text } : {}) }
  }
  /** Whether others get the original from here: all from a cloud, from an archive only a tiny picture that is its own preview. */
  private sends = async (m: Media) => m.ready && !m.props.written && (!this.host.archive || m.preview === 'self') && !!(await this.host.files.blob(m.id))
  private async sendSynced(link: Link, many: Out[]) {
    const list: Synced[] = [], sent: Out[] = []
    let bytes = 0
    for (const r of many) {
      const x = await this.synced(r)
      sent.push(r)
      if (x) list.push(x)
      if ((bytes += JSON.stringify(x?.text ?? '').length) > 2_000_000) break
    }
    const { entries } = list.length ? ((await (await link.server.request('/media/sync', { method: 'POST', body: JSON.stringify({ entries: list }), headers: JSON_TYPE })).json()) as { entries: Media[] }) : { entries: [] }
    sent.forEach(this.remove)
    const only = { only: link.row.id }, { library } = this.host.book
    this.take(link.row.id, entries)
    for (const there of entries) {
      const m = library.entry(there.id)
      if (!m || m.purged || there.purged) continue
      if ((!there.ready || isLost(there)) && (await this.sends(m))) this.add('file', m.id, null, '', Date.now(), only)
      if (m.preview !== 'ok' || ['ok', 'self', 'none'].includes(there.preview)) continue
      for (const px of PREVIEW_SIZES) this.add('preview', m.id, JSON.stringify({ w: m.w, h: m.h }), String(px), Date.now(), only)
      if (m.props.video?.stream) this.add('stream', m.id, null, '', Date.now(), only)
    }
  }
  /** Here, or else from another server: it goes on from one to the next. */
  private async anywhere(id: string, what: string): Promise<Blob | null> {
    const here = await this.host.files.blob(this.host.book.library.keyOf(id, what))
    if (here || !this.host.merge) return here
    let away: unknown
    for (const l of this.links) {
      try {
        return await (await l.server.request(`/media/${id}/${what}`)).blob()
      } catch (err) {
        if (isTemporary(err as SendError)) away = err
      }
    }
    if (away) throw away
    return null
  }

  // ---------------------------------------------------------------- entries that come from another server

  /** the last number heard of an entry over this connection: an answer that was on its way meanwhile may be older */
  private last = new Map<string, number>()
  /** A new connection: that server may have been set back since. */
  forget = () => this.last.clear()
  /** What is still on its way there stays on top. */
  take(peer: string, all: Media[]) {
    const entries = all.filter((m) => m.seq >= (this.last.get(`${peer}/${m.id}`) ?? 0))
    if (!entries.length) return
    for (const m of entries) this.last.set(`${peer}/${m.id}`, m.seq)
    if (this.last.size > 20_000) for (const k of [...this.last.keys()].slice(0, 10_000)) this.last.delete(k)
    if (this.host.merge) return this.takeJoined(peer, entries)
    const waiting = new Set(this.host.sql.exec<{ id: string }>('SELECT DISTINCT id FROM outbox WHERE peer = ? AND id IN (SELECT value FROM json_each(?))', peer, JSON.stringify(entries.map((m) => m.id))).toArray().map((r) => r.id))
    this.host.book.library.take(
      entries.map((entry) => {
        if (!waiting.has(entry.id)) return { entry }
        // deleted for good: nothing of it is to be sent any more
        if (entry.purged) return this.host.sql.exec('DELETE FROM outbox WHERE id = ?', entry.id), { entry }
        const mine = this.rows('peer = ? AND id = ?', peer, entry.id)
        return {
          entry: mine.reduce((m, r) => (r.kind === 'patch' ? applyPatch(m, JSON.parse(r.data as string) as MediaPatch, r.at) : m), entry),
          here: { file: mine.some((r) => r.kind === 'file' || r.kind === 'held'), preview: mine.some((r) => r.kind === 'preview') },
        }
      }),
    )
  }
  takeText(peer: string, t: MediaTextRow) {
    const mine = this.rows('peer = ? AND id = ?', peer, t.media), { texts } = this.host.book.library, before = texts.seqOf(t.media), { merge } = this.host
    const dirty = !!merge && (mine.some((r) => r.kind === 'sync') || this.links.some((l) => l.row.id === peer && (l.row.met < 2 || l.row.ok < 2))), own = dirty ? texts.of(t.media) : undefined
    texts.take(t, { parts: !!own?.parts || mine.some((r) => r.kind === 'parts'), text: dirty || mine.some((r) => r.kind === 'text' || r.kind === 'create') })
    if (merge && texts.seqOf(t.media) !== before) this.forward(t.media, peer)
  }

  // ---------------------------------------------------------------- sending

  soon(ms = 50) {
    if (this.stopped) return
    if (ms === 0) this.wait = 2000
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), ms)
  }
  private running?: Promise<void>
  private once = false
  /** Sends what waits, in order; what does not work is tried again, less and less often. */
  private flush(): Promise<void> {
    if (this.running) {
      this.once = true
      return this.running
    }
    return (this.running = (async () => {
      let all = true
      for (const link of this.links) if (link.connected) all = (await this.small(link)) && all
      if (all) this.wait = 2000
      void this.big()
      if (!all) {
        this.soon(this.wait)
        this.wait = Math.min(this.wait * 2, 120_000)
      }
    })()
      .catch((err) => console.error('outbox', err))
      .finally(() => {
        this.running = undefined
        if (this.once) this.soon()
        this.once = false
      }))
  }

  /** What went wrong with it is written down; true: it may work later. */
  private failed(r: Out, err: unknown): boolean {
    const { status, kind } = err as SendError, later = isTemporary(err as SendError)
    if (!status && !kind) console.error('outbox', r.kind, r.id, err)
    if (!later) this.remove(r)
    else this.host.sql.exec('UPDATE outbox SET tries = tries + 1, fault = ? WHERE n = ?', JSON.stringify({ status, kind }), r.n)
    this.host.changed()
    return later
  }

  /** Everything but files. A problem with one entry doesn't hold up the others. false: not all are sent. */
  private async small(link: Link): Promise<boolean> {
    const held = new Set<string>()
    for (;;) {
      if (this.stopped) return true
      const many = this.next(link, held), r = many[0]
      if (!r) return !held.size
      if (link.outdated && ['held', 'gone'].includes(r.kind)) {
        held.add(r.id)
        continue
      }
      this.busy.add(r.n)
      try {
        if (r.kind === 'sync') {
          await this.sendSynced(link, many)
          this.host.changed()
          continue
        }
        if (many.length > 1) {
          await this.sendMany(link, many)
          this.host.changed()
          continue
        }
        await this.sendSmall(link, r)
        this.remove(r)
        this.host.changed()
      } catch (err) {
        const { status } = err as SendError
        // one of many is the reason: each on its own
        if (many.length > 1 && !isTemporary(err as SendError)) many.forEach((x) => this.alone.add(x.n))
        // what an archive has is said until it was heard
        else if (['held', 'gone'].includes(r.kind) && status && status !== 401) held.add(r.id)
        // there is no entry yet, or none any more
        else if (status === 404 && (r.kind === 'text' || r.kind === 'parts') && this.createAgain(link, r.id)) held.add(r.id)
        else if (this.failed(r, err)) {
          // no connection: it would be the same with all others
          if (!status || status === 401) return false
          held.add(r.id)
        }
      } finally {
        this.busy.delete(r.n)
      }
    }
  }
  /** What goes next; of what an archive says about many files as many as fit in one request. */
  private next({ row: { id: peer }, outdated }: Link, held: Set<string>): Out[] {
    const where = `peer = ? AND kind NOT IN ('preview', 'file', 'stream'${outdated ? `, 'sync', 'counts'` : ''}) AND id NOT IN (SELECT value FROM json_each(?))`, args = [peer, JSON.stringify([...held])]
    const [first] = this.some(1, where, ...args)
    if (first?.kind === 'sync' && !this.alone.has(first.n)) {
      const list = this.some(SYNCED, where, ...args), end = list.findIndex((r) => r.kind !== 'sync' || this.alone.has(r.n))
      return end < 0 ? list : list.slice(0, end)
    }
    if (!first || !this.host.archive || outdated || !['create', 'held', 'gone'].includes(first.kind) || this.alone.has(first.n)) return first ? [first] : []
    const list = this.some(BULK, where, ...args), end = list.findIndex((r) => r.kind !== first.kind || this.alone.has(r.n))
    return end < 0 ? list : list.slice(0, end)
  }
  /** those that were refused among many: once more on their own */
  private alone = new Set<number>()
  private async sendMany({ server, row }: Link, many: Out[]) {
    const say = async <T>(path: string, body: unknown) => (await (await server.request(path, { method: 'POST', body: JSON.stringify(body), headers: JSON_TYPE })).json()) as T
    if (many[0].kind === 'gone') await say('/media/gone', { server: this.host.archive!.id, ids: many.map((r) => r.id) })
    else if (many[0].kind === 'held') this.refusedHere((await say<{ refused: string[] }>('/media/held', { server: this.host.archive!.id, files: many.map(this.heldIn) })).refused)
    else {
      const { entries } = await say<{ entries: (Media | number)[] }>('/media/bulk', many.map((r) => ({ id: r.id, ...(JSON.parse(r.data as string) as MediaCreate) })))
      const taken: Media[] = []
      for (const [i, entry] of entries.entries()) {
        const r = many[i]
        if (typeof entry === 'number') {
          this.alone.add(r.n)
          continue
        }
        this.remove(r)
        if (entry.id !== r.id) await this.becameSame(row.id, r.id, entry)
        taken.push(entry)
      }
      return this.take(row.id, taken)
    }
    many.forEach(this.remove)
  }
  /** the entry can have got another id since */
  private heldIn = (r: Out): Held => ({ ...(JSON.parse(r.data as string) as Held), id: r.id })
  /** That is not the file of the entry there. */
  private refusedHere = (ids: string[]) => ids.length && console.error('held', 'refused', ids.join(' '))

  private async sendSmall({ server, row }: Link, r: Out) {
    const { book, sql } = this.host, at = `/media/${r.id}`
    const send = (path: string, method: string, body: BodyInit, type = 'application/json') => server.request(path, { method, body, headers: { 'content-type': type } })
    switch (r.kind) {
      case 'create':
      case 'patch': {
        const entry = await entryOf(await send(at, r.kind === 'create' ? 'POST' : 'PATCH', r.data as string))
        this.remove(r)
        if (entry.id !== r.id) await this.becameSame(row.id, r.id, entry)
        return this.take(row.id, [entry])
      }
      case 'held':
        return this.refusedHere(((await (await send('/media/held', 'POST', JSON.stringify({ server: this.host.archive!.id, files: [this.heldIn(r)] }))).json()) as { refused: string[] }).refused)
      case 'gone':
        return void (await send('/media/gone', 'POST', JSON.stringify({ server: this.host.archive!.id, ids: [r.id] })))
      case 'text': {
        const all = r.data ? undefined : book.library.texts.of(r.id)?.state, body = r.data ?? (all && fromBase64(all).buffer)
        return void (body && (await send(`${at}/text?by=${encodeURIComponent(r.detail)}`, 'POST', body as ArrayBuffer, 'application/octet-stream')))
      }
      case 'parts': {
        const all = r.data ? undefined : book.library.texts.of(r.id), body = r.data ?? (all?.parts && JSON.stringify({ by: all.by, parts: all.parts }))
        return void (body && (await send(`${at}/text`, 'PUT', body as string)))
      }
      case 'counts':
        return void (await send('/usage', 'POST', JSON.stringify({ most: JSON.parse(r.data as string) as UsageRow[] })))
      case 'usage':
        await send('/usage', 'POST', r.data as string)
        return
      case 'geo': {
        const data = sql.exec<{ data: string }>('SELECT data FROM geo WHERE key = ?', r.id).toArray()[0]?.data
        return void (data && (await send(`/geo/${encodeURIComponent(r.id)}`, 'PUT', data)))
      }
      case 'photo': {
        const res = await book.request(new Request(`https://here/photos/${r.id}`))
        return void (res.ok && (await send(`/photos/${r.id}`, 'PUT', await res.arrayBuffer(), res.headers.get('content-type') ?? 'image/webp')))
      }
    }
  }
  /** That server knows this file already: what was meant for the new entry goes to the known one. */
  private async becameSame(peer: string, id: string, known: Media) {
    const { sql, files, book } = this.host
    // its file never arrived there: this one is sent for it
    if (files.became) files.became(id, known.id)
    else if (known.ready && !isLost(known)) sql.exec(`DELETE FROM outbox WHERE peer = ? AND id = ? AND kind IN ('file', 'preview', 'stream')`, peer, id)
    else {
      const file = await files.blob(id)
      if (file) await files.keep(known.id, file, file.type)
      sql.exec(`DELETE FROM outbox WHERE peer = ? AND id = ? AND kind IN ('preview', 'stream')`, peer, id)
    }
    sql.exec('UPDATE outbox SET id = ? WHERE peer = ? AND id = ?', known.id, peer, id)
    book.library.forget(id)
    if (!this.host.merge) return
    this.rename(id, known.id)
    this.forward(id, peer)
    setTimeout(() => void this.renames().catch((err) => console.error('renames', err)), 500)
  }

  private createdAgain = new Set<string>()
  /** The server has no entry for this (it was refused or got lost): made anew from what is known here, once. */
  private createAgain({ row }: Link, id: string): boolean {
    const m = this.host.book.library.entry(id)
    if (!m || m.purged || this.createdAgain.has(id)) return false
    this.createdAgain.add(id)
    const { props, links, name, mime, size, hash, w, h } = m
    const body: MediaCreate = { by: m.createdBy, at: m.createdAt, name, mime, size, hash, w, h, props, links }
    const before = this.host.sql.exec<{ n: number }>('SELECT MIN(n) AS n FROM outbox').toArray()[0].n - 1
    // before what waits for it
    this.host.sql.exec('INSERT INTO outbox (n, peer, kind, id, data, at) VALUES (?, ?, ?, ?, ?, ?)', before, row.id, 'create', id, JSON.stringify(body), Date.now())
    if (m.deletedAt) this.add('patch', id, JSON.stringify({ by: m.updatedBy, deleted: true } satisfies MediaPatch))
    this.soon()
    return true
  }

  // ---- files

  private lanes?: Promise<void>
  /** What can be sent now: its entry is there, and its previews are all made. */
  private ready({ row }: Link): Out[] {
    if (!this.some(1, `peer = ? AND kind IN ('preview', 'file', 'stream')`, row.id).length) return []
    const rows = this.rows(`peer = ? AND kind IN ('create', 'preview', 'file', 'stream')`, row.id), late = new Set(rows.filter((r) => r.kind === 'create').map((r) => r.id)), previews = new Map<string, number>()
    for (const r of rows) if (r.kind === 'preview') previews.set(r.id, (previews.get(r.id) ?? 0) + 1)
    return rows.filter((r) => isBig(r) && !late.has(r.id) && (r.kind !== 'preview' || previews.get(r.id)! >= PREVIEW_SIZES.length))
  }
  private async big() {
    if (this.lanes) return
    let lost = 0, all = true
    const tried = new Set<string>()
    // all that waits is read once and then handed out, not read again for each file: with thousands of them that took longer than sending
    const lists = new Map<Link, string[]>()
    const next = (link: Link) => {
      // those that never failed first
      if (!lists.get(link)?.length) lists.set(link, [...new Set(this.ready(link).sort((a, b) => a.tries - b.tries).map((r) => r.id))].filter((id) => !tried.has(`${link.row.id} ${id}`)).reverse())
      return lists.get(link)!.pop()
    }
    const lane = async (link: Link) => {
      for (let id = next(link); id && lost < LANES && link.connected && !this.stopped; id = next(link)) {
        tried.add(`${link.row.id} ${id}`)
        this.stages.set(id, 'sending')
        this.host.changed()
        try {
          await this.sendFiles(link, id)
        } catch (err) {
          all = false
          if (!(err as SendError).status) lost++
        } finally {
          this.stages.delete(id)
          this.host.changed()
        }
      }
    }
    const run = Promise.all(this.links.filter((l) => l.connected).flatMap((l) => Array.from({ length: LANES }, () => lane(l)))).then(() => {})
    this.lanes = run
    await run.catch((err) => console.error('files', err))
    this.lanes = undefined
    if (this.stopped || !this.links.some((l) => l.connected && this.ready(l).length)) return
    // something new came meanwhile, or something did not work
    if (all) return this.soon()
    this.soon(this.wait)
    this.wait = Math.min(this.wait * 2, 120_000)
  }

  /** Previews first: others see the picture before the whole file is there. */
  private async sendFiles(link: Link, id: string) {
    const mine = (kind: Kind) => this.rows('peer = ? AND id = ? AND kind = ?', link.row.id, id, kind)
    const step = async (r: Out, f: () => Promise<Media | undefined>) => {
      this.busy.add(r.n)
      try {
        const entry = await f()
        this.remove(r)
        if (entry) this.take(link.row.id, [entry])
        this.host.changed()
      } catch (err) {
        // the entry got lost there
        if ((err as SendError).status === 404 && this.createAgain(link, id)) throw err
        // what was refused is gone; the file goes on without its previews
        if (this.failed(r, err)) throw err
        console.error('refused', r.kind, id, (err as SendError).status)
      } finally {
        this.busy.delete(r.n)
      }
    }
    const previews = mine('preview')
    if (previews.length >= PREVIEW_SIZES.length)
      for (const px of PREVIEW_SIZES) {
        const r = previews.find((x) => x.detail === String(px))
        if (!r) continue
        await step(r, async () => {
          const blob = await this.anywhere(id, r.detail), { w, h } = JSON.parse(r.data as string) as { w: number; h: number }
          if (blob) await link.server.put(`/media/${id}/preview/${px}?w=${w}&h=${h}`, blob, blob.type || 'image/webp')
          return undefined
        })
      }
    // not all could be made: another device does it
    else if (mine('file').length) previews.forEach(this.remove)
    for (const r of mine('file')) await step(r, () => this.sendFile(link, id, r))
    for (const r of mine('stream')) await step(r, () => this.sendStream(link, id))
  }

  private async sendFile({ server, row }: Link, id: string, r: Out): Promise<Media> {
    const { files, stays, progress, book } = this.host, m = book.library.entry(id)
    const file = r.data === null ? await files.blob(id) : new Blob([r.data])
    // the browser lost it, or what was in it
    if (!file || (!file.size && m?.size && r.data === null)) throw failed('unreadable')
    const at = (sent: number) => progress(id, Math.min(0.99, sent / Math.max(1, file.size)))
    let entry: Media
    try {
      if (file.size <= PART_BYTES * 2) entry = (JSON.parse(await server.put(`/media/${id}/file`, file, m?.mime || file.type, at)) as { entry: Media }).entry
      else {
        const state = (await (await server.request(`/media/${id}/parts`)).json()) as { parts: number[]; entry?: Media }
        if (state.entry) entry = state.entry
        else {
          const count = Math.ceil(file.size / PART_BYTES)
          for (let n = 1; n <= count; n++) {
            if (state.parts.includes(n)) continue
            const from = (n - 1) * PART_BYTES
            await server.put(`/media/${id}/parts/${n}`, file.slice(from, from + PART_BYTES), 'application/octet-stream', (sent) => at(from + sent))
          }
          entry = await entryOf(await server.request(`/media/${id}/parts`, { method: 'POST' }))
        }
      }
    } catch (err) {
      // a file that can't be read looks like a lost connection
      if ((err as SendError).kind === 'offline' && this.host.online() && !(await isReadable(file))) throw failed('unreadable')
      throw err
    }
    // the last chance to notice that something got lost on the way
    if (!entry.ready || isLost(entry) || (!entry.props.written && entry.size !== file.size)) throw refused(409)
    progress(id, 1)
    // how many others have it whole now
    const elsewhere = this.links.filter((l) => l.row.id === row.id || !this.rows(`peer = ? AND id = ? AND kind = 'file'`, l.row.id, id).length).map((l) => l.row.kind)
    if (r.data === null && mayDrop(SERVERS.device, elsewhere) && !stays(id)) await files.delete([id])
    return entry
  }
  private async sendStream({ server }: Link, id: string): Promise<Media | undefined> {
    const small = await this.anywhere(id, 'stream')
    if (!small) return undefined
    const run = `of=stream&run=${crypto.randomUUID()}`
    for (let n = 1; (n - 1) * PART_BYTES < small.size; n++) await server.put(`/media/${id}/parts/${n}?${run}`, small.slice((n - 1) * PART_BYTES, n * PART_BYTES), 'application/octet-stream')
    return entryOf(await server.request(`/media/${id}/parts?${run}`, { method: 'POST' }))
  }

  state(peer: string): Pick<PeerState, 'files' | 'changes'> {
    const files: Waiting[] = [], changes = new Map<string, WaitingChange>()
    const list = this.host.sql.exec<Out & { bytes: number }>(`SELECT o.n, o.kind, o.id, o.tries, o.fault, COALESCE(LENGTH(o.data), m.size, 0) AS bytes FROM outbox o LEFT JOIN media m ON m.id = o.id WHERE peer = ? AND kind NOT IN ('geo', 'usage', 'counts') ORDER BY n`, peer).toArray()
    for (const r of list) {
      const fault = r.fault ? (JSON.parse(r.fault) as Fault) : undefined
      if (r.kind === 'file') files.push({ id: r.id, size: r.bytes, stage: this.stages.get(r.id) ?? 'waiting', fault, tries: r.tries })
      else {
        const what = ({ text: 'text', parts: 'found', photo: 'photo', stream: 'stream' } as Partial<Record<Kind, WaitingChange['what']>>)[r.kind] ?? 'entry'
        const known = changes.get(`${what} ${r.id}`)
        changes.set(`${what} ${r.id}`, { id: r.id, what, fault: fault ?? known?.fault })
      }
    }
    return { files, changes: [...changes.values()] }
  }
}

/**
 * An answer that is passed on. `fetch` has already unpacked it (the cloud packs JSON), but its headers still say
 * it is packed: whoever got it that way could not read it.
 */
export function unpacked(res: Response): Response {
  if (!res.headers.has('content-encoding')) return res
  const headers = new Headers(res.headers)
  headers.delete('content-encoding')
  headers.delete('content-length')
  return new Response(res.body, { status: res.status, headers })
}

export class Peers {
  private host: PeersHost
  private links: Link[]
  private outbox: Outbox
  /** `first`: the servers this one knows from the start. */
  constructor(host: PeersHost, first: Peer[]) {
    const { sql } = host
    this.host = host
    sql.exec(`CREATE TABLE IF NOT EXISTS peers (id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, kind TEXT NOT NULL, media INTEGER NOT NULL DEFAULT 0, texts INTEGER NOT NULL DEFAULT 0, geo INTEGER NOT NULL DEFAULT 0, usage INTEGER NOT NULL DEFAULT 0, has BLOB, synced_at INTEGER NOT NULL DEFAULT 0, loaded INTEGER NOT NULL DEFAULT 0)`)
    if (!sql.exec<{ name: string }>('PRAGMA table_info(peers)').toArray().some((c) => c.name === 'met')) {
      // those from before have one address book since the beginning
      sql.exec('ALTER TABLE peers ADD COLUMN met INTEGER NOT NULL DEFAULT 0')
      sql.exec('UPDATE peers SET met = 2')
    }
    if (!sql.exec<{ name: string }>('PRAGMA table_info(peers)').toArray().some((c) => c.name === 'ok')) {
      // those that met before there was a question go on in both directions
      sql.exec('ALTER TABLE peers ADD COLUMN ok INTEGER NOT NULL DEFAULT 0')
      sql.exec('UPDATE peers SET ok = met')
    }
    sql.exec('CREATE TABLE IF NOT EXISTS renamed (old TEXT PRIMARY KEY, now TEXT NOT NULL)')
    for (const p of first) sql.exec('INSERT INTO peers (id, name, url, kind) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, url = excluded.url, kind = excluded.kind', p.id, p.name, p.url, p.kind)
    for (const p of first.filter((x) => x.same)) sql.exec('UPDATE peers SET ok = 1 WHERE id = ? AND ok = 0', p.id)
    this.outbox = new Outbox(host)
    if (host.merge) for (const t of ['peers WHERE id', 'outbox WHERE peer']) sql.exec(`DELETE FROM ${t} NOT IN (SELECT value FROM json_each(?))`, JSON.stringify(first.map((p) => p.id)))
    this.links = this.outbox.links = sql.exec<Row>('SELECT * FROM peers').toArray().map((row) => new Link(row, host, this.outbox)).sort((a, b) => ORDER.indexOf(a.row.kind) - ORDER.indexOf(b.row.kind))
  }
  start() {
    for (const l of this.links) l.start()
  }
  stop() {
    this.outbox.stop()
    for (const l of this.links) l.stop()
  }
  /** Tries again now what waits for its next try. */
  wake() {
    for (const l of this.links) l.wake()
  }
  /** Leaves all of them and comes back. */
  again() {
    for (const l of this.links) l.again()
  }
  /** Asks them what they have of the address book; false: none was reached. */
  probe = async () => (await Promise.all(this.links.map((l) => l.probe()))).some(Boolean)
  /** A device changed the address book. */
  moved() {
    for (const l of this.links) l.moved()
  }
  state = () => this.links.map((l) => l.state())
  /** Something of this file is nowhere else yet. */
  waits = (id: string) => this.outbox.has(id)
  /** Whether what is on another server can be got: everything of it is known here, and there is a connection. */
  main = () => this.all()[0]
  all = () => this.links.map((l) => ({ id: l.row.id, name: l.row.name, url: l.row.url, server: l.server, connected: l.connected, may: l.may, loaded: !!l.row.loaded, part: l.row.loaded ? 1 : l.part, rejected: l.rejected, version: l.version, outdated: l.outdated, frees: l.frees, lastSyncAt: l.row.synced_at, servers: () => l.servers() }))
  /** How much waits for the others. */
  left = () => this.host.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM outbox').toArray()[0].n
  /** An entry changed in the library itself. */
  forward = (id: string, but?: string) => this.outbox.forward(id, but)
  /** A profile picture came from one of them. */
  portrait = (id: string) => this.links.length > 1 && this.outbox.add('photo', id)
  /** An archive says again who it is and how much room it takes. */
  greet = () => this.links.forEach((l) => l.connected && void l.greet())
  /** An archive has these files whole, or doesn't find them any more. */
  has(files: Held[]) {
    const me = this.host.archive!.id, { library } = this.host.book, news = files.filter((f) => !library.entry(f.id)?.homes?.includes(me)), no = new Set(library.homes.held(me, news))
    for (const f of news) if (!no.has(f.id)) this.outbox.add('held', f.id, JSON.stringify(f))
  }
  lost(ids: string[]) {
    this.host.book.library.homes.gone(this.host.archive!.id, ids)
    for (const id of ids) this.outbox.add('gone', id)
  }

  /** From the first that answers. */
  async elsewhere(path: string, init?: RequestInit): Promise<Response> {
    let last: unknown = failed('offline')
    for (const l of this.links) {
      try {
        return unpacked(await l.server.request(path, init))
      } catch (err) {
        last = err
      }
    }
    // a file may be somewhere where nothing else is asked
    if (!init?.method && /^\/media\/[^/]+\/[^/]+$/.test(path))
      for (const { server } of this.host.sources?.() ?? []) {
        const res = await server.request(path).catch(() => null)
        if (res) return unpacked(res)
      }
    throw last
  }

  // ---------------------------------------------------------------- what a device asks

  async request(request: Request): Promise<Response> {
    const url = new URL(request.url), path = url.pathname, { method } = request
    try {
      // who may bring something to the server that is signed in to
      if (path === '/media/allowed') return await (this.host.merge || !this.links.length ? this.host.book.request(request) : this.elsewhere(path, method === 'POST' ? { method, body: await request.text(), headers: JSON_TYPE } : undefined))
      if (path === '/media/allowed/ask') return await this.host.book.request(request)
      // how much room a server takes only it knows; a browser asks for that of the one it is signed in to
      if (path === '/storage' && this.host.merge) return await this.host.book.request(request)
      // what only the others have: daily backups, when API keys were used, how much room they have
      if (/^\/(backups?|api-keys|storage)(\/|$)/.test(path)) return await (this.links.length ? this.elsewhere(path) : this.host.book.request(request))
      if (method === 'GET') return await this.read(request, path, url)
      // a question, not a change: this server knows all entries
      if (path.startsWith('/media/find')) return await this.host.book.request(request)
      // an archive says what it has (homes.ts): this server is its cloud
      if (/^\/media\/(servers|held|gone|free|meet|sync|bulk)$/.test(path) || (path === '/media/previews' && method === 'PUT')) return await this.fromServer(request, path)
      if (path === '/media/previews') return await this.previews(Number(url.searchParams.get('size')), (await request.json()) as string[], url.searchParams.has('fetch'))
      return await this.write(request, path, url)
    } catch (err) {
      if (!(err as SendError).status && !(err as SendError).kind) throw err
      return answerOf(err)
    }
  }

  private fetching = new Map<string, Promise<void>>()
  /** `?keep=0`: only to look through it once, so it is not stored. `?fetch=1`: only so that it is here. */
  private async read(request: Request, path: string, url: URL): Promise<Response> {
    const { book, files } = this.host, here = () => book.request(new Request(new URL(path + url.search, url), { headers: request.headers }))
    const only = url.searchParams.has('fetch'), [, id, what] = /^\/media\/([^/]+)\/([^/]+)$/.exec(path) ?? []
    const photo = /^\/photos\/([^/]+)$/.exec(path)?.[1], m = id ? book.library.entry(id) : undefined
    // its versions: this server only knows those since it is here
    if (what === 'history') return this.elsewhere(path).catch(() => here())
    if (what === 'exif') {
      if (book.library.exif(id) === undefined) book.library.keepExif(id, await (await this.elsewhere(path)).text())
      return here()
    }
    if (what === 'text' || what === 'parts' || (!photo && (!what || m?.props.written))) return here()
    if (only && what && (await files.blob(book.library.keyOf(id, what)))) return new Response(null, { status: 204 })
    const res = await here()
    if (res.status !== 404) return res
    const away = (err: unknown) => {
      throw m?.away && what === 'original' ? failed('away') : err
    }
    if (url.searchParams.get('keep') === '0') return this.elsewhere(path).catch(away)
    let too: Blob | undefined
    const get = async () => {
      const blob = await (await this.elsewhere(path)).blob()
      if (photo) await book.request(new Request(new URL(path, url), { method: 'PUT', body: blob, headers: { 'content-type': blob.type } })).then((r) => r.ok || (too = blob))
      else if (blob.size > KEEP_FILE && !only) too = blob
      else await files.keep(book.library.keyOf(id, what), blob, blob.type)
    }
    let p = this.fetching.get(path)
    if (!p) this.fetching.set(path, (p = get().finally(() => this.fetching.delete(path))))
    await p.catch(away)
    if (only) return new Response(null, { status: 204 })
    return too ? new Response(too, { headers: { 'content-type': too.type } }) : here()
  }

  /** Previews of many pictures: those that are missing here come from the others in one go. */
  private async previews(size: number, ids: string[], only: boolean): Promise<Response> {
    const { book, files } = this.host, found: Packed[] = [], missing: string[] = [], keyOf = (id: string) => book.library.keyOf(id, String(size))
    if (!(AT_ONCE_OF[size as PreviewSize] > 0) || !Array.isArray(ids)) return new Response('Bad list', { status: 400 })
    for (const id of ids) {
      const blob = await files.blob(keyOf(id))
      if (blob) found.push({ id, type: blob.type, data: new Uint8Array(await blob.arrayBuffer()) })
      else missing.push(id)
    }
    let bytes = 0, kind = ''
    if (missing.length)
      try {
        for (const p of unpack(await (await this.elsewhere(`/media/previews?size=${size}`, { method: 'POST', body: JSON.stringify(missing), headers: JSON_TYPE })).arrayBuffer())) {
          await files.put(keyOf(p.id), p.data, p.type)
          bytes += p.data.byteLength
          found.push(p)
        }
      } catch (err) {
        if (only || (!(err as SendError).status && !(err as SendError).kind)) throw err
        // at least those that are here
        kind = (err as SendError).kind ?? 'offline'
      }
    return only ? json({ bytes }) : new Response(pack(found), { headers: { 'content-type': 'application/octet-stream', ...(kind ? { 'x-kind': kind } : {}) } })
  }

  /** Another server says what it has. All others hear of it, too. */
  private async fromServer(request: Request, path: string): Promise<Response> {
    const { book, merge } = this.host, here = () => book.request(request)
    if (!merge || /servers$|meet$/.test(path)) return here()
    const copy = request.clone()
    let ids: string[], texts = new Map<string, number>()
    if (path === '/media/previews') ids = unpack(await copy.arrayBuffer()).map((p) => p.id.split('/')[0])
    else {
      const said = (await copy.json()) as { ids?: string[]; files?: { id: string }[]; entries?: Synced[] } | { id: string }[]
      ids = Array.isArray(said) ? said.map((x) => x.id) : [...(said.ids ?? []), ...(said.files ?? []).map((f) => f.id), ...(said.entries ?? []).map((x) => x.entry.id)]
      if (path === '/media/sync') texts = new Map(ids.map((id) => [id, book.library.texts.seqOf(id)]))
    }
    const done = this.outbox.watch([...new Set(ids)]), res = await here()
    done()
    for (const [id, seq] of texts) if (book.library.texts.seqOf(id) !== seq) this.outbox.forward(id)
    return res
  }

  /** Stored here; the others get it when they can be reached. */
  private async write(request: Request, path: string, url: URL): Promise<Response> {
    const { book } = this.host, { outbox } = this, { method } = request, q = url.searchParams
    const [, id, what, n] = /^\/media\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(path) ?? []
    // what is sent on as it came
    const text = /json/.test(request.headers.get('content-type') ?? '') && !what?.match(/file|parts|preview/) ? await request.clone().text() : ''
    const m = id ? book.library.entry(id) : undefined
    const plain = what === 'file' && m && isPlain(m) && m.size <= MAX_WRITTEN ? new Uint8Array(await request.clone().arrayBuffer()) : null
    const update = what === 'text' && method === 'POST' ? new Uint8Array(await request.clone().arrayBuffer()) : null
    const res = await book.request(request)
    if (!res.ok) return res
    // it was here already
    if (m?.ready && !isLost(m) && (what === 'file' || (what === 'parts' && q.get('of') !== 'stream'))) return res
    if (id && !what) {
      const entry = await entryOf(res.clone())
      if (method === 'PATCH') outbox.add('patch', id, text)
      else if (entry.id === id) outbox.add('create', id, text)
      else {
        // the same file is here already: only what is in it is new
        const { by, links } = JSON.parse(text) as MediaCreate
        outbox.add('patch', entry.id, JSON.stringify({ by, links: (links ?? []).filter((l) => entry.links.some((x) => x.id === l.id)), deleted: false } satisfies MediaPatch))
      }
    } else if (this.host.archive && !plain && (what === 'file' || (what === 'parts' && !n && method === 'POST' && q.get('of') !== 'stream'))) {
      const { hash, size } = await entryOf(res.clone())
      this.has([{ id, hash, size }])
    } else if (what === 'file' || (what === 'parts' && !n && method === 'POST' && q.get('of') !== 'stream')) outbox.add('file', id, plain && plain.byteLength <= MAX_WRITTEN ? plain : null)
    else if (what === 'parts' && !n && method === 'POST') outbox.add('stream', id)
    else if (what === 'preview') outbox.add('preview', id, JSON.stringify({ w: Number(q.get('w')), h: Number(q.get('h')) }), n)
    else if (update) outbox.add('text', id, update, (q.get('by') ?? '').slice(0, 60))
    else if (what === 'text') outbox.add('parts', id, text)
    else if (path === '/usage') {
      const { id: batch } = JSON.parse(text) as { id?: string }, { rows } = batch ? { rows: [] } : ((await res.clone().json()) as { rows: UsageRow[] })
      if (batch) outbox.add('usage', batch, text)
      else if (rows.length) outbox.add('counts', crypto.randomUUID(), JSON.stringify(rows))
    }
    else if (path.startsWith('/photos/')) outbox.add('photo', path.slice(8))
    else if (path.startsWith('/geo/')) outbox.add('geo', decodeURIComponent(path.slice(5)))
    return res
  }
}

