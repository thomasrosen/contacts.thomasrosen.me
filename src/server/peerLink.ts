import * as decoding from 'lib0/decoding'
import type { Media, MediaTextRow } from '../model/media'
import type { SendError } from '../model/sendError'
import { decodeUpdates } from '../model/updates'
import { MAIN } from '../model/areas/scope'
import type { Client } from './bookHost'
import type { ServerInfo } from './homes'
import type { Outbox } from './outbox'
import { JSON_TYPE, json, SINCE, type Row, type Transport, type PeersHost, type Line, type What, type PeerState } from './peerTypes'
import type { UsageRow } from './usage'

/** nothing heard for so long: asked for a sign, and given up a little later */
const QUIET = 25_000, DEAD = 45_000
/** map data and counters are not said over the connection */
const AGAIN = 10 * 60_000
/** what a server has is asked so long after the last change */
const PROBE_AFTER = 4000
const LIVE = '__YPS:'
const QUERY_AWARENESS = new Uint8Array([3])

/** What a server says over the open connection that is no change of the address book. `hidden`: entries of the library the account sees no more. */
type Live = { media?: Media[]; hidden?: string[]; mediaText?: MediaTextRow; allowed?: boolean; refused?: string[]; areas?: boolean }

/** The connection with one other server. */
export class Link {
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
    if (typeof data === 'string') return void (data.startsWith(LIVE) && this.live(JSON.parse(data.slice(LIVE.length)) as Live))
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
    const page = (await (await this.server.request(`${path}?since=${since}`)).json()) as { until: number; more: boolean; entries?: unknown[]; texts?: MediaTextRow[]; rows?: UsageRow[]; hidden?: string[]; sees?: string[] | null }
    if (what === 'media') await this.seesNow(page.sees)
    transaction(() => {
      if (what === 'media') this.outbox.hide(page.hidden ?? [])
      if (what === 'media') this.outbox.take(this.row.id, page.entries as Media[])
      else if (what === 'texts') for (const t of page.texts!) this.outbox.takeText(this.row.id, t)
      else if (what === 'geo') {
        const news = book.takeGeo(page.entries as { key: string; at?: number }[])
        if (this.host.merge) for (const key of news) this.outbox.add('geo', key, null, '', Date.now(), { but: this.row.id })
      } else if (this.host.merge) {
        // counted here and not known there yet
        const waiting = this.outbox.of(this.row.id, 'usage').map((r) => JSON.parse(r.data as string) as { who: string; views: Record<string, number> })
        const news = book.joinUsage(page.rows!.map(([thing, who, views, changes, at]) => [thing, who, views + waiting.reduce((n, b) => n + (b.who === who ? (b.views[thing] ?? 0) : 0), 0), changes, at]))
        if (news.length) this.outbox.add('counts', crypto.randomUUID(), JSON.stringify(news), '', Date.now(), { but: this.row.id })
      } else book.takeUsage(page.rows!, this.outbox.of(this.row.id, 'usage').map((r) => JSON.parse(r.data as string) as { who: string; views: Record<string, number> }))
      // it may have said something newer meanwhile
      this.set({ [what]: Math.max(this.row[what], page.until) })
    })
    return page.more
  }
  /**
   * The areas the account sees of the library there are others than the last time: what lies in those that were
   * added is fetched, texts too, and what it does not see any more goes from here. Only what that server says
   * it has and hides: what is only here stays.
   */
  private async seesNow(sees: string[] | null | undefined) {
    // an older server does not say
    if (sees === undefined) return
    const now = JSON.stringify(sees && [...sees].sort()), { library } = this.host.book
    if (now === this.row.sees) return
    // before it said so, a device had what lies in the first area, or nothing
    const was = this.row.sees ? (JSON.parse(this.row.sees) as string[] | null) : this.row.media ? [MAIN] : []
    if (sees === null) {
      // everything from now on: from the beginning
      if (was !== null && this.row.media) this.set({ media: 0, texts: 0 })
    } else {
      const outside = library.outside(sees)
      for (let i = 0; i < outside.length; i += 500) {
        const { hidden } = (await (await this.server.request('/media/hidden', { method: 'POST', body: JSON.stringify(outside.slice(i, i + 500)), headers: JSON_TYPE })).json()) as { hidden: string[] }
        this.host.transaction(() => this.outbox.hide(hidden))
      }
      const more = was === null ? [] : sees.filter((a) => !was.includes(a))
      if (more.length && this.row.media)
        for (const what of ['media', 'texts'] as const) {
          for (let since = 0; ; ) {
            const page = (await (await this.server.request(`${{ media: '/media', texts: '/media/texts' }[what]}?since=${since}&only=${more.join(',')}`)).json()) as { until: number; more: boolean; entries?: Media[]; texts?: MediaTextRow[] }
            this.host.transaction(() => {
              if (page.entries) this.outbox.take(this.row.id, page.entries)
              for (const t of page.texts ?? []) this.outbox.takeText(this.row.id, t)
            })
            if (!page.more) break
            since = page.until
          }
        }
    }
    this.set({ sees: now })
    this.host.changed()
  }
  private live({ media, hidden, mediaText, allowed, refused, areas }: Live) {
    // the server there did not take something: whoever looks at this one hears of it
    if (refused) this.host.book.tell({ refused }, true)
    // who may see what changed there: it is asked again what is missing here, of the library too
    if (areas && this.client) this.host.book.connected(this.client)
    if (areas) void this.pull()
    if (hidden?.length) this.host.transaction(() => this.outbox.hide(hidden))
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
