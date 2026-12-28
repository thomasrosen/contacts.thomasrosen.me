import { AddressBook, type Client } from '../server/book'
import type { MediaHost } from '../server/media'
import { openDatabase } from './sqlite'
import { opfsFiles } from './files'

/*
 * The start script for the browser: the same server as in the cloud (src/server/book.ts), in a
 * worker of the page, with SQLite and a private folder. Nothing outside of this browser reaches it,
 * so it asks for no password.
 *
 * Not used by the app yet: that still keeps its data in IndexedDB (sync.ts, mediaStore.ts).
 *
 * The page sends { start: name } once, then { ask: n, path, method, headers, body } for a request
 * and { connect } with a port for a connection like the one to the cloud (Yjs over y-protocols).
 */

export type ToServer = { start: string } | { ask: number; path: string; method?: string; headers?: Record<string, string>; body?: ArrayBuffer | string } | { connect: MessagePort }
export type FromServer = { ready: true } | { failed: string } | { answer: number; status: number; headers: Record<string, string>; body: ArrayBuffer }

const scope = self as unknown as { postMessage(m: FromServer, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent<ToServer>) => void) | null }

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

const clients = new Set<Client>()
async function start(name: string) {
  const db = await openDatabase(name)
  // when it wants to be woken: at the next start if the browser was closed then
  db.sql.exec('CREATE TABLE IF NOT EXISTS wake (id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER NOT NULL)')
  const wakeAt = () => db.sql.exec<{ at: number }>('SELECT at FROM wake').toArray()[0]?.at ?? null
  let timer: ReturnType<typeof setTimeout> | undefined
  const book = new AddressBook({
    name,
    leads: false,
    sql: db.sql,
    transaction: db.transaction,
    databaseBytes: db.bytes,
    limits: { database: Infinity, files: Infinity },
    files: opfsFiles(db.sql),
    cut,
    clients: () => clients,
    later: (work) => void work.catch((err) => console.error('server', err)),
    wakeAt: {
      get: async () => wakeAt(),
      set: async (at) => {
        db.sql.exec('INSERT INTO wake (id, at) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET at = excluded.at', at)
        clearTimeout(timer)
        timer = setTimeout(() => void book.daily(), Math.max(0, at - Date.now()))
      },
    },
    ipOf: () => '',
  })
  await book.start()
  const due = wakeAt()
  if (due) timer ??= setTimeout(() => void book.daily(), Math.max(10_000, due - Date.now()))
  return book
}

/** Only one worker may have the database; the next one waits until the page with it is closed. */
const mine = (name: string) => new Promise<void>((ready) => void navigator.locks.request(`server ${name}`, () => (ready(), new Promise(() => {}))))

let book: Promise<AddressBook> | undefined
scope.onmessage = async ({ data }) => {
  if ('start' in data) {
    book ??= mine(data.start).then(() => start(data.start))
    return book.then(() => scope.postMessage({ ready: true }), (err) => scope.postMessage({ failed: String(err) }))
  }
  const server = await book
  if (!server) return
  if ('connect' in data) {
    const port = data.connect
    const client: Client = {
      state: null,
      setState(s) {
        client.state = s
      },
      send: (m) => port.postMessage(m),
    }
    clients.add(client)
    // 'bye': a port does not tell when the other side is gone
    port.onmessage = (e: MessageEvent<string | Uint8Array>) => {
      if (e.data !== 'bye') return server.message(client, e.data)
      clients.delete(client)
      server.disconnected(client)
    }
    server.connected(client)
    return
  }
  const { ask, path, method, headers, body } = data, sent = body === undefined ? undefined : new Blob([body])
  const res = await server.request(new Request(new URL(path, 'https://browser.invalid'), { method, headers: { ...headers, ...(sent && { 'x-length': String(sent.size) }) }, body: sent })).catch((err) => (console.error('server', err), new Response(String(err), { status: 500 })))
  const out = await res.arrayBuffer()
  scope.postMessage({ answer: ask, status: res.status, headers: Object.fromEntries(res.headers), body: out }, [out])
}
