import { bytesOf } from '../src/server/size'
import { getServerByName, routePartykitRequest, Server, type Connection, type ConnectionContext } from 'partyserver'
import { tryKey, type WorkersAi } from '../src/server/ai'
import { ROOM } from '../src/model/room'
import { AddressBook as Book } from '../src/server/book'
import { type Client } from '../src/server/bookHost'
import { firstOf } from '../src/server/accounts'
import { Door, IP, serve } from '../src/server/http'
import { passwordOf } from '../src/server/password'
import { shownBy } from '../src/server/sessions'
import { cut } from './cut'
import { r2Files } from './files'
import { fingerprint, movedIn, moveIn, plan, readBatch, type MoveCursor, type MoveSource } from './move'

/*
 * The start script for Cloudflare: gives the server (src/server/book.ts and http.ts), which is the
 * same everywhere, its database, its files, its connections and its clock.
 */

interface Env {
  AddressBook: DurableObjectNamespace<AddressBook>
  /** E-mail address and password of the super admin, as `npm run account` writes them. Good once: set anew it gives back the way in. */
  FIRST_ACCOUNT?: string
  /** Before there were accounts: the shared password. Opens nothing once there is one, and can go then. */
  ACCESS_KEY?: string
  /** Before there were accounts: the password for iPhones; falls back to ACCESS_KEY. */
  CARDDAV_PASSWORD?: string
  /** Photos and files of the library, see src/server/media.ts. */
  MEDIA: R2Bucket
  /** Reads sentences, pictures and sound, see src/server/ai.ts. Not there in local development. */
  AI?: Ai
  /** Optional: a key for Claude, if none was put in in the app. */
  ANTHROPIC_API_KEY?: string
  /** Optional: how much everything together may take, like "50 GB" (wrangler.jsonc). Shown in the app, which warns when it is full. */
  MAX_STORAGE?: string
}

/**
 * The address books are stored and run in the EU only. Before 2026-12-25 they were in an object
 * without a fixed region; it is still there, unchanged, as the old version (see move.ts).
 */
const REGION = 'eu'

/** Options for partyserver. Local development has no regions, everything is in one place there. */
function region(env: Env): { jurisdiction?: typeof REGION } {
  try {
    env.AddressBook.jurisdiction(REGION)
    return { jurisdiction: REGION }
  } catch (err) {
    if (String(err).includes('not implemented in workerd')) return {}
    throw err
  }
}

/** One Durable Object per address book ("room"). */
export class AddressBook extends Server<Env> {
  static options = { hibernate: true }

  private book!: Book
  /** this is the old version: its data was moved, nothing may change here anymore */
  private closed = false

  /** the region this object is bound to */
  protected region(): string | undefined {
    return this.ctx.id.jurisdiction
  }

  /** The old version: only read from now on, by the new one. Open connections are sent there. */
  moveStart(to: string) {
    const { kv, sql } = this.ctx.storage
    const closedAt = kv.get<number>('closedAt') ?? Date.now()
    const all = { ...plan(sql), closedAt }
    this.closed = true
    kv.put('movedTo', to)
    kv.put('closedAt', closedAt)
    this.book?.close()
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.close(1012, 'moved')
      } catch {
        /* closed already */
      }
    }
    return Promise.resolve(all)
  }
  moveBatch(tables: string[], cursor: MoveCursor) {
    return Promise.resolve(readBatch(this.ctx.storage.sql, tables, cursor))
  }
  moveFingerprint(tables: string[]) {
    return Promise.resolve(fingerprint(this.ctx.storage.sql, tables))
  }

  async onStart() {
    const { storage } = this.ctx
    if (storage.kv.get('movedTo')) {
      this.closed = true
      return
    }
    if (this.region() === REGION && this.name === ROOM) {
      const old = this.env.AddressBook.get(this.env.AddressBook.idFromName(ROOM))
      await moveIn(storage, old as unknown as MoveSource, REGION)
    }
    const book = new Book({
      name: this.name,
      sql: storage.sql,
      leads: true,
      kind: 'relay',
      transaction: (f) => storage.transactionSync(f),
      saved: () => storage.sync(),
      databaseBytes: () => storage.sql.databaseSize,
      // what is free: a Durable Object, and R2
      limits: { database: 1_000_000_000, files: 10_000_000_000 },
      most: bytesOf(this.env.MAX_STORAGE),
      files: r2Files(this.env.MEDIA),
      cut,
      tryKey,
      clients: () => this.getConnections() as Iterable<Client>,
      later: (work) => this.ctx.waitUntil(work),
      wakeAt: { get: () => storage.getAlarm(), set: (at) => storage.setAlarm(at) },
      ipOf: (request) => request.headers.get(IP) ?? '',
      first: firstOf(this.env.FIRST_ACCOUNT),
      password: passwordOf(this.env.ACCESS_KEY),
      davPassword: passwordOf(this.env.CARDDAV_PASSWORD || this.env.ACCESS_KEY),
    })
    this.book = book
    await book.start()
  }

  onConnect(conn: Connection, { request }: ConnectionContext) {
    if (this.closed) return conn.close(1012, 'moved')
    this.book.connected(conn as unknown as Client, shownBy(request))
  }
  onMessage(conn: Connection, message: string | ArrayBuffer | ArrayBufferView) {
    if (!this.closed) this.book.message(conn as unknown as Client, message)
  }
  onClose(conn: Connection) {
    if (!this.closed) this.book.disconnected(conn as unknown as Client)
  }
  async onAlarm() {
    if (!this.closed) await this.book.daily()
  }

  /** For the requests to Claude, which are not answered in here (src/server/ai.ts). Only this Worker can call it. */
  claudeKey() {
    return Promise.resolve(this.book?.claudeKey())
  }

  async onRequest(request: Request) {
    if (this.closed) return new Response('Moved', { status: 503, headers: { 'retry-after': '5' } })
    const res = await this.book.request(request)
    const headers = new Headers(res.headers)
    headers.set('x-data-region', `${this.region() ?? 'none'}${movedIn(this.ctx.storage)?.rows ? ' moved' : ''}`)
    return new Response(res.body, { status: res.status, headers })
  }
}

const door = new Door()
export default {
  fetch: (request, env, ctx) => {
    return serve(request, {
      door,
      toBook: async (req) => {
        if (!new URL(req.url).pathname.startsWith('/parties/')) return (await getServerByName(env.AddressBook, ROOM, region(env))).fetch(req)
        return (await routePartykitRequest(req, env, region(env))) ?? new Response('Not found', { status: 404 })
      },
      later: (work) => ctx.waitUntil(work),
      answers: { match: (key) => caches.default.match(key), put: (key, res) => caches.default.put(key, res) },
      ai: { AI: env.AI as WorkersAi | undefined, ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY, claudeKey: async () => (await getServerByName(env.AddressBook, ROOM, region(env))).claudeKey(), files: r2Files(env.MEDIA) },
    })
  },
} satisfies ExportedHandler<Env>
