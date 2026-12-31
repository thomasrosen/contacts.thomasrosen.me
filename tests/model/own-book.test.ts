import * as decoding from 'lib0/decoding'
import { said } from './book'
import * as encoding from 'lib0/encoding'
import * as syncProtocol from 'y-protocols/sync'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import { runMigrations } from '@/model/migrations'
import { addProp, createThing, displayName, getThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { AddressBook } from '@/server/book'
import { type Client, type ClientState } from '@/server/bookHost'
import { Door, serve } from '@/server/http'
import { passwordOf } from '@/server/password'
import { memory, tokenAt } from './library'

/*
 * The whole server on this computer, without anything of Cloudflare: sync, sign-in, contacts for the
 * iPhone and backups with Node's own SQLite. This is what a start script for another machine does.
 */

const PASSWORD = 'geheim'

async function server(kept = memory()) {
  const clients = new Set<Client>(), wake = { at: null as number | null }
  const book = new AddressBook({
    name: 'test',
    sql: kept.sql,
    leads: true,
    transaction: (f) => f(),
    databaseBytes: () => 0,
    limits: { database: 1, files: 2 },
    files: kept.store,
    cut: async () => new Uint8Array(),
    tryKey: async (key) => (key.endsWith('gut') ? '' : 'wrong'),
    clients: () => clients,
    later: () => {},
    wakeAt: { get: async () => wake.at, set: async (at) => void (wake.at = at) },
    ipOf: () => '127.0.0.1',
    password: passwordOf(PASSWORD),
    davPassword: passwordOf(PASSWORD),
  })
  await book.start()
  const door = new Door()
  const ask = (path: string, init?: RequestInit) => serve(new Request(`https://haus.test${path}`, said(init)), { door, toBook: (r) => book.request(r), later: () => {}, ai: { files: kept.store } })
  /** A device that connects, as the browser does (y-protocols). */
  const connect = (doc = new Y.Doc()) => {
    const sent: (string | Uint8Array)[] = []
    const say = (e: encoding.Encoder) => book.message(client, encoding.toUint8Array(e))
    const client: Client = {
      state: null as ClientState | null,
      setState(s) {
        this.state = s
      },
      send: (data) => {
        sent.push(data)
        if (typeof data === 'string') return
        const d = decoding.createDecoder(data)
        if (decoding.readVarUint(d) !== 0) return
        const e = encoding.createEncoder()
        encoding.writeVarUint(e, 0)
        syncProtocol.readSyncMessage(d, e, doc, 'server')
        if (encoding.length(e) > 1) say(e)
      },
    }
    clients.add(client)
    book.connected(client)
    const e = encoding.createEncoder()
    encoding.writeVarUint(e, 0)
    syncProtocol.writeSyncStep1(e, doc)
    say(e)
    doc.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin === 'server') return
      const m = encoding.createEncoder()
      encoding.writeVarUint(m, 0)
      syncProtocol.writeUpdate(m, u)
      say(m)
    })
    return { doc, sent, leave: () => (clients.delete(client), book.disconnected(client)) }
  }
  return { book, ask, connect, wake, kept }
}
const anna = (doc: Y.Doc) => {
  const id = createThing(doc, 'test', KIND.person, [{ key: 'givenName', value: 'Anna' }, { key: 'familyName', value: 'Muster' }])
  addProp(doc, 'test', getThing(doc, id)!, 'email', { label: 'Privat', value: 'anna@example.com' })
  return id
}

describe('the whole server without Cloudflare', () => {
  let s: Awaited<ReturnType<typeof server>>
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    s = await server()
  })
  afterEach(() => vi.useRealTimers())

  it('brings devices together, also one that comes later, and keeps everything over a restart', async () => {
    const one = s.connect(), two = s.connect()
    await runMigrations(one.doc)
    const id = anna(one.doc)
    expect(displayName(getThing(two.doc, id))).toBe('Anna Muster')
    vi.advanceTimersByTime(60_000) // pending changes are put together
    const again = await server(s.kept)
    expect(displayName(getThing(again.connect().doc, id))).toBe('Anna Muster')
  })

  it('lets nobody in without the password', async () => {
    const paths = ['/parties/address-book/test/backup', '/parties/address-book/test/media?since=0', '/api/check', '/api/ai/status', '/api/geo/search?q=x']
    for (const path of paths) {
      expect((await s.ask(path)).status, path).toBe(401)
      expect((await s.ask(path, { headers: { 'x-access-key': 'falsch' } })).status, path).toBe(401)
    }
    // the password opens a session; shown as a key it is worth nothing
    for (const init of [{ headers: { 'x-access-key': PASSWORD } }, undefined]) expect((await s.ask(`/api/check${init ? '' : `?key=${PASSWORD}`}`, init)).status).toBe(401)
    expect((await s.ask('/api/check', { headers: { 'x-access-key': String(await tokenAt(s.ask, PASSWORD)) } })).status).toBe(204)
    expect((await s.ask('/mcp', { method: 'POST', headers: { authorization: 'Bearer falsch' } })).status).toBe(401)
  })

  it('gives the contacts to an iPhone that signs in, and takes its changes', async () => {
    const { doc } = s.connect(), id = anna(doc)
    const dav = (password: string, method = 'GET', body?: string) => s.ask(`/dav/books/kontakte/${id}.vcf`, { method, body, headers: { authorization: `Basic ${btoa(`anna@example.com:${password}`)}` } })
    expect((await dav('falsch')).status).toBe(401)
    const card = await dav(PASSWORD), text = await card.text()
    expect(text).toContain('Anna')
    expect((await dav(PASSWORD, 'PUT', text.replaceAll('Anna', 'Annabell'))).status).toBe(204)
    expect(displayName(getThing(doc, id))).toBe('Annabell Muster')
  })

  it('makes a backup every day and says when it wants to be woken', async () => {
    const { doc } = s.connect(), id = anna(doc)
    expect(s.wake.at).toBeGreaterThan(Date.now())
    await s.book.daily()
    const key = { headers: { 'x-access-key': String(await tokenAt(s.ask, PASSWORD)) } }
    const [{ id: n }] = (await (await s.ask('/parties/address-book/test/backups', key)).json()) as { id: number }[]
    const copy = new Y.Doc()
    Y.applyUpdate(copy, new Uint8Array(await (await s.ask(`/parties/address-book/test/backups/${n}`, key)).arrayBuffer()))
    expect(displayName(getThing(copy, id))).toBe('Anna Muster')
  })

  it('keeps a key for Claude that nobody gets back, only here and in no backup', async () => {
    const key = `sk-ant-${'x'.repeat(30)}gut`, token = String(await tokenAt(s.ask, PASSWORD))
    const say = (next?: unknown, at = s, access = token) => at.ask('/api/ai/key', { headers: { 'x-access-key': access }, ...(next === undefined ? {} : { method: 'POST', body: JSON.stringify({ key: next }) }) })
    expect((await say(undefined, s, 'falsch')).status).toBe(401)
    expect((await say(key, s, 'falsch')).status).toBe(401)
    expect(await (await say()).json()).toEqual({ set: false, may: true })
    for (const wrong of ['gut', `sk-ant-${'x'.repeat(30)}`]) expect((await say(wrong)).status).toBe(422)
    expect(s.book.claudeKey()).toBe(undefined)
    expect(await (await say(` ${key} `)).json()).toEqual({ set: true, may: true, end: 'xgut' })
    // also after a restart
    const again = await server(s.kept)
    expect(again.book.claudeKey()).toBe(key)
    const { doc, sent } = s.connect()
    anna(doc)
    await s.book.daily()
    const own = { headers: { 'x-access-key': token } }
    const [{ id }] = (await (await s.ask('/parties/address-book/test/backups', own)).json()) as { id: number }[]
    for (const path of ['backup', `backups/${id}`]) expect(await (await s.ask(`/parties/address-book/test/${path}`, own)).text()).not.toContain('sk-ant-')
    expect(sent.map((m) => (typeof m === 'string' ? m : new TextDecoder().decode(m))).join()).not.toContain('sk-ant-')
    expect(await (await say('')).json()).toEqual({ set: false, may: true })
  })
})
