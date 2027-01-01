import { AT_ONCE_OF, isLost, type MediaCreate, type MediaPatch, type PreviewSize } from '../model/media'
import { isPlain, MAX_WRITTEN } from '../model/writtenText'
import { failed, type SendError } from '../model/transfer'
import type { Held } from './homes'
import type { ServerKind } from './kinds'
import type { Synced } from './media'
import { pack, unpack, type Packed } from './pack'
import type { UsageRow } from './usage'
import { JSON_TYPE, json, entryOf, answerOf, type Row, type PeersHost, type Peer } from './peerTypes'
import { Link } from './peerLink'
import { Outbox } from './outbox'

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
/** bigger originals that were only looked at are not kept */
const KEEP_FILE = 50_000_000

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
    // what the account sees of the library there, to notice when that changes
    if (!sql.exec<{ name: string }>('PRAGMA table_info(peers)').toArray().some((c) => c.name === 'sees')) sql.exec('ALTER TABLE peers ADD COLUMN sees TEXT')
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
    const no = await this.host.book.refuses(request)
    if (no) return no
    try {
      // who may bring something to the server that is signed in to
      if (path === '/media/allowed') return await (this.host.merge || !this.links.length ? this.host.book.request(request) : this.elsewhere(path, method === 'POST' ? { method, body: await request.text(), headers: JSON_TYPE } : undefined))
      if (path === '/media/allowed/ask') return await this.host.book.request(request)
      // how much room a server takes only it knows; a browser asks for that of the one it is signed in to
      if (path === '/storage' && this.host.merge) return await this.host.book.request(request)
      // what only the others have: daily backups, when API keys were used, how much room they have
      if (/^\/(backups?|api-keys|storage)(\/|$)/.test(path)) return await (this.links.length ? this.elsewhere(path) : this.host.book.request(request))
      // what an account does not see is not fetched for it from the others either
      const seeing = await this.host.book.seeing(request), one = /^\/media\/([^/]+)\/[^/]+/.exec(path)?.[1]
      if (seeing && one && !['find', 'allowed', 'previews'].includes(one) && !seeing(one)) return new Response('Not found', { status: 404 })
      if (method === 'GET') return await this.read(request, path, url)
      // a question, not a change: this server knows all entries
      if (path.startsWith('/media/find') || path === '/media/hidden') return await this.host.book.request(request)
      // an archive says what it has (homes.ts): this server is its cloud
      if (/^\/media\/(servers|held|gone|free|meet|sync|bulk)$/.test(path) || (path === '/media/previews' && method === 'PUT')) return await this.fromServer(request, path)
      if (path === '/media/previews') return await this.previews(Number(url.searchParams.get('size')), ((await request.json()) as string[]).filter((id) => !seeing || seeing(id)), url.searchParams.has('fetch'))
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
    // what is sent on as it came, whether or not it was said that it is JSON: without it the others would get nothing, again and again
    const text = (id && !what) || (what === 'text' && method !== 'POST') || path === '/usage' ? await request.clone().text() : ''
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
