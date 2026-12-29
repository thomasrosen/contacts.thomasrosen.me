import { AddressBook } from '../server/book'
import type { Client } from '../server/bookHost'
import type { ServerKind } from '../server/kinds'
import type { MediaHost } from '../server/media'
import { Peers } from '../server/peers'
import type { Line, Transport } from '../server/peerTypes'
import { isLost } from '../model/media'
import { nearby } from '../model/servers'
import { Access } from '../model/session'
import { browserSessions } from '../model/sessionStore'
import { stopStalled, atMost, putBody, request as send, type SendError } from '../model/transfer'
import { deviceFiles, memoryDisk, opfsDisk, streamOf, wipeDisk } from './files'
import { Room } from './keep'
import { CHANNEL, channelOf, lockOf, PROTOCOL, type Ask, type DeviceStorage, type FromServer, type FromWorker, type Other, type ServerState, type Serving, type ToServer, type ToWorker, type Way } from './messages'
import { openDatabase } from './sqlite'
import { compare, SAYS, SAYS_IN_URL, versionAt } from '../version'

/*
 * The start script for the browser: the same server as in the cloud (src/server/book.ts), in a
 * worker of the page, with SQLite and a private folder. The app only asks this one. It brings itself
 * up to date with the others in its list (src/server/peers.ts), so far the cloud.
 *
 * Nothing outside of this browser reaches it, so it asks for no password. There is one for all tabs
 * (page.ts): a shared worker for all of them would be the obvious choice, but browsers let only a
 * worker that belongs to one page open files so that SQLite can use them.
 */

const scope = self as unknown as { postMessage(m: FromWorker): void; onmessage: ((e: MessageEvent<ToWorker>) => void) | null; name: string }

/** Cuts a square out of a picture, as the cloud does with worker/cut.ts. */
const cut: MediaHost['cut'] = async (picture, square, turn) => {
  const bitmap = await createImageBitmap(new Blob([picture as Uint8Array<ArrayBuffer>])), { x, y, side } = square(bitmap.width, bitmap.height), px = Math.max(1, Math.round(Math.min(512, side)))
  const canvas = new OffscreenCanvas(px, px), ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, px, px)
  ctx.translate(px / 2, px / 2)
  ctx.rotate((turn * Math.PI) / 180)
  ctx.drawImage(bitmap, x, y, side, side, -px / 2, -px / 2, px, px)
  bitmap.close()
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.76 })).arrayBuffer())
}

/** when somebody signed in, as the page last said it, and whether it is still about to get a session */
let since = '', pending = false
/** those that are only asked for files */
let others: Other[] = []

const FIND_AGAIN = 30_000
/** One other server: where it is at the moment, and the session there (src/model/session.ts). */
class Reached {
  url: string
  readonly access: Access
  private name: string
  private more: (id: string) => Promise<string[]>
  private looked = 0
  /** `name`: the address it was signed in at; `more`: others it may have by now. */
  constructor(name: string, more: (id: string) => Promise<string[]>) {
    this.name = this.url = name
    this.more = more
    this.access = new Access(browserSessions, name, () => this.url, nearby)
  }
  /** A server that started again can have another port, or another address at home. Its id says that it is the same one. */
  async find(): Promise<boolean> {
    if (Date.now() - this.looked < FIND_AGAIN || !navigator.onLine) return false
    this.looked = Date.now()
    const id = (await this.access.server())?.id
    for (const url of id ? [this.name, ...(await this.more(id))] : []) {
      if (url === this.url) continue
      const res = await fetch(`${url}/api/who`, { ...nearby(url), signal: AbortSignal.timeout(4000) }).catch(() => null)
      if (((await res?.json().catch(() => undefined)) as { id?: string } | undefined)?.id !== id) continue
      this.url = url
      return true
    }
    return false
  }
  private header = async (): Promise<Record<string, string>> => {
    const token = await this.access.token()
    return { ...SAYS, ...(token ? { 'x-access-key': token } : {}) }
  }
  /** With a new token if the old one is not taken any more, and at another address if it is not there. */
  async do<T>(f: (headers: Record<string, string>) => Promise<T>): Promise<T> {
    try {
      return await f(await this.header())
    } catch (err) {
      const { status, kind } = err as SendError
      if (status === 401) this.access.forget()
      else if (kind !== 'offline' || !(await this.find())) throw err
      return f(await this.header())
    }
  }
  /** false: signed out there, or never signed in; undefined: not reached. */
  async welcome(): Promise<boolean | undefined> {
    try {
      if (!(await this.access.token())) return pending ? undefined : false
      await this.do((headers) => send(`${this.url}/api/check`, { ...nearby(this.url), headers }))
      return true
    } catch (err) {
      return (err as SendError).status === 401 ? false : undefined
    }
  }
}

/** Whether it is there and takes the session, and its version. */
async function about(to: Reached) {
  const there = await atMost(8000, to.welcome(), undefined)
  return { there, url: to.url, version: await atMost(4000, versionAt(to.url, nearby(to.url)), undefined) }
}

/** How a server like the one in the cloud is reached. `path`: up to the name of the address book. */
const reach = (to: Reached, path: string): Transport => ({
  request: (at, init) => to.do((headers) => send(to.url + path + at, { ...init, ...nearby(to.url), headers: { ...(init?.headers as Record<string, string>), ...headers } })),
  put: (at, body, type, onProgress) => to.do((headers) => putBody(to.url + path + at, body, type, onProgress, headers)),
  open(on): Line {
    let ws: WebSocket | undefined, over = false
    const start = async () => {
      // first: with another version there may be no token
      const version = await versionAt(to.url, nearby(to.url))
      if (over) return
      if (version) on.version?.(version)
      if (version && compare(version) !== 'fits') return on.close()
      const token = await to.access.token()
      if (over) return
      // the browser gives no way to say it in a header
      ws = new WebSocket(`${(to.url || location.origin).replace(/^http/, 'ws')}${path}?${SAYS_IN_URL}&key=${encodeURIComponent(token ?? '')}`)
      ws.binaryType = 'arraybuffer'
      ws.onopen = on.open
      ws.onmessage = ({ data }) => on.message(typeof data === 'string' ? data : new Uint8Array(data as ArrayBuffer))
      ws.onclose = ws.onerror = on.close
    }
    start().catch(async (err: SendError) => {
      if (err.kind === 'offline') await to.find()
      if (!over) on.close()
    })
    return {
      send: (data) => ws?.readyState === WebSocket.OPEN && ws.send(data as Uint8Array<ArrayBuffer>),
      close: () => {
        over = true
        if (!ws) return
        ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null
        ws.close()
      },
    }
  },
  welcome: () => to.welcome(),
})

const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } })
const nothing = (status = 204) => new Response(null, { status })

async function start(name: string, main: { url: string; name: string; kind: ServerKind }) {
  const at = `/parties/address-book/${name}`, reached = new Map<string, Reached>()
  /** By the address it was signed in at, '' for where the app comes from. */
  const to = (url: string) => {
    let r = reached.get(url)
    if (!r) reached.set(url, (r = new Reached(url, async (id) => {
        // an archive says it to the server that is signed in to
        if (url !== main.url) await peers.main()?.servers().catch(() => {})
        return book.library.homes.servers().find((s) => s.id === id)?.at ?? []
      })))
    return r
  }
  const db = await openDatabase(name), { sql } = db, spare = memoryDisk(), clients = new Set<Client>()
  const files = deviceFiles(sql, db.temporary ? spare : opfsDisk(spare), () => room.soon())
  const room: Room = new Room(sql, files, (id) => peers.waits(id))
  const book = new AddressBook({
    name,
    leads: false,
    kind: 'device',
    sql,
    transaction: db.transaction,
    databaseBytes: db.bytes,
    limits: { database: Infinity, files: Infinity },
    files,
    cut,
    clients: () => clients,
    later: (work) => void work.catch((err) => console.error('server', err)),
    // backups and the trash are for the servers that are always there
    wakeAt: { get: async () => Infinity, set: async () => {} },
    ipOf: () => '',
  })
  let telling: ReturnType<typeof setTimeout> | undefined, pause = 60
  const peers = new Peers(
    {
      sql,
      transaction: db.transaction,
      book,
      files,
      clients,
      transport: () => reach(to(main.url), at),
      sources: () => others.map((o) => ({ id: o.id ?? o.url, name: o.name, server: reach(to(o.url), at) })),
      online: () => navigator.onLine,
      changed: () => void (stopped || (telling ??= setTimeout(tellState, pause))),
      progress: (id, part) => tell({ progress: [id, part] }),
      stays: room.laid,
    },
    // "cloud": whichever it is, there is one, and a new one only after signing out
    [{ id: 'cloud', name: main.name, url: `${main.url || location.origin}${at}`, kind: main.kind }],
  )
  const state = (): ServerState => ({ peers: peers.state(), temporary: db.temporary || spare.size() > 0, since, own: book.is().id, main: to(main.url).access.now?.server.id })
  const tellState = () => {
    clearTimeout(telling)
    telling = undefined
    if (stopped) return
    const from = performance.now()
    tell({ state: state() })
    // with thousands of files on their way it takes long to put together: then it is said less often
    pause = Math.min(2000, Math.max(60, (performance.now() - from) * 20))
  }
  await book.start()
  await finish()
  peers.start()

  /** Files that were stored when the app was closed before their entry knew of it. */
  async function finish() {
    for (const { key } of files.all()) {
      if (key.includes('/')) continue
      const m = book.library.entry(key), file = m && (!m.ready || isLost(m)) ? await files.blob(key) : null
      if (!m) await files.delete([key])
      else if (file) await request({ ask: 0, path: `/media/${key}/file`, method: 'PUT', body: file }).catch((err) => console.error('finish', key, err))
    }
  }

  /** What only concerns this browser. Not part of the API of a server. */
  const device = async (path: string, method: string, body: () => Promise<Blob>): Promise<Response> => {
    const read = async <T>() => JSON.parse(await (await body()).text()) as T
    // pictures the page made out of others: turned, or as this browser can show them
    const made = /^\/device\/(made\/[^/]+\/.+)$/.exec(path)?.[1]
    if (made && method === 'PUT') {
      const file = await body()
      await files.keep(made, file, file.type)
      return nothing()
    }
    if (made) {
      const file = await files.blob(made)
      return file ? new Response(file, { headers: { 'content-type': file.type } }) : nothing(404)
    }
    // a whole file, but only if it is here; put here before there is an entry for it
    const [, id, what] = /^\/device\/file\/([^/]+)\/(.+)$/.exec(path) ?? []
    if (id && method === 'PUT') {
      const file = await body()
      await files.keep(id, file, file.type)
      return nothing()
    }
    if (id && method === 'DELETE') {
      if (!book.library.entry(id)) await files.delete([id])
      return nothing()
    }
    if (id) {
      const file = await files.blob(book.library.keyOf(id, what))
      return file ? new Response(file, { headers: { 'content-type': file.type } }) : nothing(404)
    }
    switch (path) {
      case '/device/ping':
        return nothing()
      // what the other servers have of the address book
      case '/device/probe':
        return json(await peers.probe())
      case '/device/wake':
        // fails if the browser took the files away while the page was asleep
        sql.exec('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', 'woken', String(Date.now()))
        stopStalled()
        peers.wake()
        return nothing()
      case '/device/again':
        peers.again()
        return nothing()
      case '/device/missing': {
        const { size, ids } = await read<{ size: number; ids: string[] }>()
        return json(ids.filter((id) => !files.sizeOf(`preview/${size}/${id}`)))
      }
      case '/device/laid':
        room.setLaid(await read<string[]>())
        return nothing()
      case '/device/limit':
        await room.setLimit(await read<number | null>())
        return nothing()
      case '/device/empty':
        await room.empty()
        return nothing()
      case '/device/storage': {
        const sum = (q: string) => sql.exec<{ n: number }>(q).toArray()[0].n
        return json({
          document: sum('SELECT (SELECT COALESCE(SUM(size), 0) FROM chunks) + (SELECT COALESCE(SUM(LENGTH(data)), 0) FROM pending) AS n'),
          files: files.all().reduce((n, f) => n + f.size, 0) + sum('SELECT COALESCE(SUM(size), 0) AS n FROM photos'),
          removable: room.removableBytes(),
          entries: sum('SELECT (SELECT COALESCE(SUM(LENGTH(props) + LENGTH(name) + 150), 0) FROM media) + (SELECT COALESCE(SUM(LENGTH(data)), 0) FROM media_exif) + (SELECT COUNT(*) * 80 FROM media_links) AS n'),
          texts: sum('SELECT (SELECT COALESCE(SUM(COALESCE(LENGTH(data), 0) + COALESCE(LENGTH(state), 0)), 0) FROM media_text) + (SELECT COALESCE(SUM(LENGTH(text)), 0) FROM media_text_history) + (SELECT COALESCE(SUM(LENGTH(data)), 0) FROM media_text_more) AS n'),
          geo: sum('SELECT COALESCE(SUM(size), 0) AS n FROM geo'),
        } satisfies DeviceStorage)
      }
      // what the page needs for asking one of them itself
      case '/device/way': {
        const { url, fresh } = await read<{ url: string; fresh?: boolean }>(), r = to(url)
        if (fresh) r.access.forget()
        const token = await r.access.token(20 * 60_000).catch(async (err: SendError) => (err.kind === 'offline' && (await r.find()) ? r.access.token() : undefined)).catch(() => undefined)
        return token ? json({ url: r.url, token, until: r.access.now!.until } satisfies Way) : nothing(404)
      }
      // which of those that are only asked for files are there, by their address
      case '/device/sources':
        await atMost(5000, peers.main()?.servers().catch(() => {}) ?? Promise.resolve(), undefined)
        return json(Object.fromEntries(await Promise.all(others.map(async (o) => [o.url, await about(to(o.url))]))))
      case '/device/leave': {
        const { url } = await read<{ url: string }>()
        await to(url).access.end()
        reached.delete(url)
        return nothing()
      }
      // the address book is loaded again, or everything goes with whoever signs out
      case '/device/wipe':
        stopped = true
        peers.stop()
        room.stop()
        book.close()
        await db.wipe()
        await wipeDisk()
        return nothing()
    }
    return nothing(404)
  }

  async function request({ path, method = 'GET', headers, body }: Ask): Promise<Response> {
    const at = new URL(path, 'https://browser.invalid')
    // the file that was put here before (`/device/file/`)
    const stored = method === 'PUT' && at.searchParams.has('here') ? await files.blob(/^\/media\/([^/]+)\/file$/.exec(at.pathname)?.[1] ?? '') : undefined
    if (stored === null) return nothing(410)
    const sent = stored ?? (body === undefined ? undefined : body instanceof Blob ? body : new Blob([body]))
    if (at.pathname.startsWith('/device/')) return device(at.pathname, method, async () => sent ?? new Blob())
    const asked = new Request(at, { method, headers: { ...headers, ...(sent && { 'x-length': String(sent.size) }) }, body: sent })
    // whole, not put together again piece by piece; and Firefox has no `body` at all
    if (sent) Object.defineProperty(asked, 'body', { value: streamOf(sent) })
    if (at.pathname === '/usage' && sent) {
      const { views } = JSON.parse(await sent.text()) as { views?: Record<string, number> }
      for (const id of Object.keys(views ?? {})) if (book.library.entry(id)) room.opened(id)
    }
    return peers.request(asked)
  }

  return {
    book,
    peers,
    clients,
    state,
    request,
    /** Somebody signed in again. */
    renewed() {
      for (const r of reached.values()) r.access.forget()
      peers.again()
    },
    stop() {
      peers.stop()
      room.stop()
      clearTimeout(telling)
      book.close()
      db.close()
    },
  }
}

// ---------------------------------------------------------------- the tabs

type Server = Awaited<ReturnType<typeof start>>
type Tab = { id: string; client: Client; tell: (m: FromServer) => void }
const tabs = new Map<string, Tab>()
let server: Server | undefined, starting: Promise<Server | undefined> | undefined
let stopped = false
/** the tab this worker belongs to */
let own = ''
const channel = new BroadcastChannel(CHANNEL)
const tell = (m: FromServer) => tabs.forEach((t) => t.tell(m))

function join(id: string): Tab {
  const known = tabs.get(id)
  if (known) return known
  const line = id === own ? undefined : new BroadcastChannel(channelOf(id))
  const post = (m: FromServer) => (line ? line.postMessage(m) : scope.postMessage(m))
  const client: Client = { state: null, setState: (s) => void (client.state = s), send: (data) => post({ sync: data }) }
  const tab: Tab = { id, client, tell: post }
  tabs.set(id, tab)
  // got as soon as the tab is closed: nothing else says so
  if (line)
    void navigator.locks.request(lockOf(id), () => {
      tabs.delete(id)
      line.close()
      if (server?.clients.delete(client)) server.book.disconnected(client)
    })
  return tab
}

async function hear(m: ToServer) {
  if (stopped) return
  const tab = join(m.from)
  if ('hello' in m) {
    // a newer version of the app is open elsewhere: this one makes room
    if (m.hello > PROTOCOL) return stop()
    if (!server) tab.tell({ ready: false })
    const s = await starting
    if (!s || stopped) return
    others = m.others ?? []
    pending = !!m.pending
    if (m.since !== since) {
      // the first time it is just what there is
      if (since) s.renewed()
      since = m.since
    }
    tab.tell({ state: s.state() })
    tab.tell({ ready: true })
    if (s.clients.has(tab.client)) s.book.disconnected(tab.client)
    s.clients.add(tab.client)
    return s.book.connected(tab.client)
  }
  const s = await starting
  if (!s || stopped) return
  if ('sync' in m) {
    s.book.message(tab.client, m.sync)
    if (m.n !== undefined) tab.tell({ got: m.n })
    // a change, not only what it has or who is there
    if (m.sync[0] === 0 && m.sync[1] > 0) s.peers.moved()
    return
  }
  const res = await s.request(m).catch((err) => (console.error('server', m.method ?? 'GET', m.path, err), new Response(String(err), { status: 500 })))
  if (stopped && !m.path.startsWith('/device/')) return
  const headers = Object.fromEntries(res.headers), body = await res.blob()
  // small ones are quicker as they are
  tab.tell({ answer: m.ask, status: res.status, headers, body: body.size > 1_000_000 ? body : await body.arrayBuffer() })
}

function stop() {
  if (stopped) return
  stopped = true
  try {
    server?.stop()
  } catch (err) {
    console.error('stop', err)
  }
  scope.postMessage({ stopped: true })
}

channel.onmessage = ({ data }: MessageEvent<ToServer | Serving>) => void ('from' in data && hear(data))
scope.onmessage = ({ data }) => {
  if ('start' in data) {
    own = scope.name
    starting = start(data.start.name, data.start.main).then(
      (s) => (server = s),
      (err) => (console.error('start', err), scope.postMessage({ failed: String(err) }), undefined),
    )
    // the others say hello to this one now
    channel.postMessage({ serving: true } satisfies Serving)
    return
  }
  // an iPhone stops a tab that is not to be seen, and with it this server
  if ('hidden' in data) return tabs.size > 1 ? stop() : undefined
  if ('stop' in data) return stop()
  void hear(data)
}
self.addEventListener('online', () => server?.peers.wake())
