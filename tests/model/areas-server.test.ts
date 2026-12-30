import { afterEach, expect, test, vi } from 'vitest'
import { said } from './book'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as Y from 'yjs'
import { createArea, ensureOwnArea, setMember } from '@/model/areas/list'
import { viewAs } from '@/model/areas/rights'
import { intoArea } from '@/model/areas/route'
import { MAIN } from '@/model/areas/scope'
import { addProp, createThing, displayName, getThing, isDeleted, propsOf, removeProp } from '@/model/ops'
import { getRoots, KIND } from '@/model/schema'
import { Access, signIn, signUp, type Kept, type SessionStore } from '@/model/session'
import { AddressBook } from '@/server/book'
import type { Client } from '@/server/bookHost'
import { Door, serve } from '@/server/http'
import { passwordOf } from '@/server/password'
import { Scopes } from '@/server/scopes'
import { decodeUpdates } from '@/model/updates'
import { memory } from './library'

/* A whole server with areas, and several people at it. They are invented (tests/invented.json). */

const URL_ = 'https://haus.test', SHARED = 'gemeinsam', WORD = 'ein eigenes Wort'
type Host = ConstructorParameters<typeof AddressBook>[0]
const servers = new Map<string, (path: string, init?: RequestInit) => Promise<Response>>()
afterEach(() => {
  servers.clear()
  vi.unstubAllGlobals()
})

async function server(kept = memory(), more: Partial<Host> = {}) {
  const clients = new Set<Client>()
  const book = new AddressBook({ name: 'test', sql: kept.sql, leads: true, kind: 'relay', transaction: (f) => f(), databaseBytes: () => 0, limits: { database: 1, files: 1 }, files: kept.store, cut: async () => new Uint8Array(), clients: () => clients, later: () => {}, wakeAt: { get: async () => 1, set: async () => {} }, ipOf: () => '', password: passwordOf(SHARED), ...more })
  await book.start()
  const door = new Door()
  const ask = (path: string, init?: RequestInit) => serve(new Request(URL_ + path, said(init)), { door, toBook: (r) => book.request(r), later: () => {}, ai: { files: kept.store } })
  servers.set(URL_, ask)
  vi.stubGlobal('fetch', (at: string, init?: RequestInit) => servers.get(URL_)!(at.slice(URL_.length), init))
  return { kept, book, ask, clients }
}
type Server = Awaited<ReturnType<typeof server>>

/** Somebody signed in, with a device that keeps the same as the server. */
function person(s: Server, user: string, admin = false) {
  const all = new Map<string, Kept>(), kept: SessionStore = { open: true, get: async (u) => all.get(u), set: async (u, k) => void (k ? all.set(u, k) : all.delete(u)), alone: (_, f) => f() }
  const access = new Access(kept, URL_)
  const token = async () => (await access.token().catch(() => '')) ?? ''
  const call = async (path: string, body?: object) => s.ask(path, { headers: { 'x-access-key': await token() }, ...(body && { method: 'POST', body: JSON.stringify(body) }) })
  const message = (sub: number, data: Uint8Array) => {
    const e = encoding.createEncoder()
    encoding.writeVarUint(e, 0)
    encoding.writeVarUint(e, sub)
    encoding.writeVarUint8Array(e, data)
    return encoding.toUint8Array(e)
  }
  /** A device: a document, and the connection that keeps it the same as the server's. */
  const device = async () => {
    const doc = new Y.Doc(), told: { refused?: string[]; areas?: boolean }[] = []
    viewAs(doc, { user, admin })
    let closed = false
    const client: Client = {
      state: null,
      setState: (st) => void (client.state = st),
      close: () => void (closed = true),
      send: (m) => {
        if (typeof m === 'string') {
          const said = JSON.parse(m.slice('__YPS:'.length)) as (typeof told)[number]
          told.push(said)
          // who may see what changed: asked again for what is missing
          if (said.areas) s.book.message(client, message(0, Y.encodeStateVector(doc)))
          return
        }
        const d = decoding.createDecoder(m)
        if (decoding.readVarUint(d) !== 0) return
        const sub = decoding.readVarUint(d), data = decoding.readVarUint8Array(d)
        if (sub === 0) s.book.message(client, message(1, Y.encodeStateAsUpdate(doc, data)))
        else Y.applyUpdate(doc, data, client)
      },
    }
    doc.on('update', (u: Uint8Array, origin: unknown) => origin !== client && s.book.message(client, message(2, u)))
    s.clients.add(client)
    s.book.connected(client, await token())
    s.book.message(client, message(0, Y.encodeStateVector(doc)))
    await settled()
    return { doc, told, client, isClosed: () => closed, /** the people and organisations it sees */
      names: () => [...getRoots(doc).things].filter(([, t]) => !isDeleted(t) && [KIND.person, KIND.org].includes(t.get('kind') as never)).map(([, t]) => displayName(t)).sort() }
  }
  return { user, call, token, device, enter: (mail: string, password: string) => signIn(kept, URL_, password, { name: 'Test', kind: 'device', mail }), first: () => signIn(kept, URL_, SHARED, { name: 'Test', kind: 'device' }), open: (invite: string, mail: string) => signUp(kept, URL_, invite, mail, WORD, 'Test') }
}
/** Everything that is under way has arrived. */
const settled = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

/** An address book as 1.x stored it. */
function before() {
  const doc = new Y.Doc(), things = doc.getMap<Y.Map<unknown>>('things')
  const one = (id: string, kind: string, name: Record<string, string>, by: string) => {
    const t = new Y.Map<unknown>(), props = new Y.Map<unknown>()
    things.set(id, t)
    t.set('kind', kind)
    t.set('props', props)
    for (const [key, value] of Object.entries(name)) props.set(`${id}-${key}`, new Y.Map<unknown>([['key', key], ['value', value], ['order', 1], ['createdBy', by]]))
  }
  doc.transact(() => {
    one('ada', KIND.person, { givenName: 'Ada', familyName: 'Stern' }, 'ada')
    one('max', KIND.person, { givenName: 'Max', familyName: 'Beispiel' }, 'ada')
    one('clara', KIND.person, { givenName: 'Clara', familyName: 'Becker' }, 'max')
    one('stadtchor', KIND.org, { name: 'Stadtchor' }, 'ada')
    doc.getMap('meta').set('schemaVersion', 13)
  })
  return doc
}

/** A server that ran 1.x, with Ada as super admin and accounts for Max and Clara, started anew with this version. */
async function moved() {
  const kept = memory(), first = await server(kept)
  const ada = person(first, 'ada', true)
  await ada.first()
  expect((await ada.call('/api/accounts/first', { person: 'ada', name: 'Ada Stern', mail: 'ada@example.org', password: WORD })).status).toBe(200)
  const invite = async (who: string, name: string) => ((await (await ada.call('/api/accounts/invite', { person: who, name })).json()) as { token: string }).token
  const invites = { max: await invite('max', 'Max Beispiel'), clara: await invite('clara', 'Clara Becker') }
  first.book.close()
  // as 1.x left it
  kept.sql.exec(`DELETE FROM meta WHERE key IN ('format', 'sv2', 'schemaChecked')`)
  for (const table of ['parts', 'waiting', 'known_clients', 'kept', 'gone']) kept.sql.exec(`DELETE FROM ${table}`)
  const old = Y.encodeStateAsUpdate(before())
  kept.sql.exec('INSERT INTO chunks (data, size) VALUES (?, ?)', old, old.byteLength)
  const s = await server(kept)
  const again = person(s, 'ada', true)
  expect(await again.enter('ada@example.org', WORD)).not.toBe('wrong')
  const max = person(s, 'max'), clara = person(s, 'clara')
  await max.open(invites.max, 'max@example.org')
  await clara.open(invites.clara, 'clara@example.org')
  return { s, kept, old, ada: again, max, clara }
}

test('at the first start with this version everything moves into the first area, once, and the old stays beside', async () => {
  const { s, kept, old, ada } = await moved()
  const count = (table: string) => kept.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`).toArray()[0].n
  expect(count('chunks')).toBe(1)
  expect(new Uint8Array(kept.sql.exec<{ data: ArrayBuffer }>('SELECT data FROM chunks').toArray()[0].data)).toEqual(old)
  expect(count('backups')).toBeGreaterThanOrEqual(1)
  expect(kept.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'format'`).toArray()[0].value).toBe('2')
  const scopes = () => kept.sql.exec<{ scope: string }>('SELECT DISTINCT scope FROM parts UNION SELECT DISTINCT scope FROM waiting').toArray().map((r) => r.scope).sort()
  expect(scopes()).toEqual(['*', 'main', 'main!'])
  const mine = await ada.device()
  expect(mine.names()).toEqual(['Ada Stern', 'Clara Becker', 'Max Beispiel', 'Stadtchor'])
  // the copy from before can be had by who may see everything, and is the address book as it was
  const backups = (await (await ada.call('/parties/address-book/test/backups')).json()) as { id: number }[], kinds: string[][] = []
  for (const { id } of backups) {
    const copy = new Y.Doc()
    for (const u of decodeUpdates(new Uint8Array(await (await ada.call(`/parties/address-book/test/backups/${id}`)).arrayBuffer()))) Y.applyUpdate(copy, u)
    kinds.push(Object.keys(copy.getMap('things').toJSON()).sort())
  }
  expect(kinds).toContainEqual(['ada', 'clara', 'max', 'stadtchor'])

  // a second start moves nothing again
  await settled()
  const size = () => kept.sql.exec<{ n: number }>('SELECT (SELECT COALESCE(SUM(LENGTH(data)), 0) FROM parts) + (SELECT COALESCE(SUM(LENGTH(data)), 0) FROM waiting) AS n').toArray()[0].n, sizeBefore = size()
  s.book.close()
  const next = await server(kept)
  expect(size()).toBe(sizeBefore)
  const there = person(next, 'ada', true)
  await there.enter('ada@example.org', WORD)
  expect((await there.device()).names()).toEqual(['Ada Stern', 'Clara Becker', 'Max Beispiel', 'Stadtchor'])
})

test('who has no right in an area gets the shells and nothing in them; with a right, what is in it, at once', async () => {
  const { ada, max, clara } = await moved()
  const hers = await ada.device(), his = await max.device(), third = await clara.device()
  expect(his.names()).toEqual([])
  expect(getRoots(his.doc).things.size).toBe(getRoots(hers.doc).things.size)
  expect([...getRoots(his.doc).things.values()].filter((t) => !isDeleted(t))).toEqual([])
  expect(JSON.stringify(his.doc.toJSON())).not.toMatch(/Stern|Becker|Stadtchor/)
  expect(getThing(his.doc, 'ada')!.get('kind')).toBe(KIND.person)

  // Ada lets Max read: his device has it without connecting anew
  setMember(hers.doc, MAIN, 'max', 'read')
  await settled()
  expect(his.told).toContainEqual({ areas: true })
  expect(his.names()).toEqual(['Ada Stern', 'Clara Becker', 'Max Beispiel', 'Stadtchor'])
  expect(third.names()).toEqual([])

  // what he writes as a reader is not taken, and he is told
  addProp(his.doc, 'max', getThing(his.doc, 'ada')!, 'note', { value: 'von Max' })
  await settled()
  expect(his.told).toContainEqual({ refused: ['main'] })
  expect(propsOf(getThing(hers.doc, 'ada')).some(([, p]) => p.get('value') === 'von Max')).toBe(false)

  // with the right to write, from a device that begins anew
  setMember(hers.doc, MAIN, 'max', 'write')
  await settled()
  const anew = await max.device()
  addProp(anew.doc, 'max', getThing(anew.doc, 'ada')!, 'note', { value: 'jetzt von Max' })
  await settled()
  expect(anew.told.filter((t) => t.refused)).toEqual([])
  expect(propsOf(getThing(hers.doc, 'ada')).some(([, p]) => p.get('value') === 'jetzt von Max')).toBe(true)
  expect(JSON.stringify(third.doc.toJSON())).not.toMatch(/von Max/)

  // taken away again: nothing new arrives
  setMember(hers.doc, MAIN, 'max', undefined)
  await settled()
  addProp(hers.doc, 'ada', getThing(hers.doc, 'ada')!, 'note', { value: 'nur noch für Ada' })
  await settled()
  expect(JSON.stringify(anew.doc.toJSON())).not.toMatch(/nur noch/)
  expect(JSON.stringify((await max.device()).doc.toJSON())).not.toMatch(/Stern/)
})

test('an area of one own: only its people get it, and the super admin', async () => {
  const { ada, max, clara } = await moved()
  const hers = await ada.device(), his = await max.device(), third = await clara.device()
  const own = ensureOwnArea(his.doc, 'max')!
  intoArea(his.doc, own, () => createThing(his.doc, 'max', KIND.person, [{ key: 'givenName', value: 'Selma' }], 'selma'))
  const choir = createArea(his.doc, 'max', { name: 'Chorfreunde' })
  intoArea(his.doc, choir, () => createThing(his.doc, 'max', KIND.person, [{ key: 'givenName', value: 'Erika' }], 'erika'))
  await settled()
  expect(his.told.filter((t) => t.refused)).toEqual([])
  expect(hers.names()).toContain('Selma')
  expect(third.names()).toEqual([])
  expect(JSON.stringify(third.doc.toJSON())).not.toMatch(/Selma|Erika|Chorfreunde/)
  expect(getThing(third.doc, 'selma')).toBeTruthy()

  setMember(his.doc, choir, 'clara', 'write')
  await settled()
  expect(third.names()).toEqual(['Erika'])
  expect(JSON.stringify(third.doc.toJSON())).toMatch(/Chorfreunde/)
  addProp(third.doc, 'clara', getThing(third.doc, 'erika')!, 'familyName', { value: 'Muster' })
  await settled()
  expect(his.names()).toEqual(['Erika Muster', 'Selma'])
})

test('what a server sends another comes with the objects first, so that the other knows whose entries they are', async () => {
  const { s, kept, ada, max } = await moved()
  const hers = await ada.device()
  setMember(hers.doc, MAIN, 'max', 'write')
  await settled()
  // as after a lot was stored: the objects lie behind what is in them
  for (const table of ['parts', 'waiting']) kept.sql.exec(`UPDATE ${table} SET seq = seq + 100000 WHERE scope = '*'`)

  // a server that has nothing yet asks for everything, and keeps what it gets as it comes
  const copy = new Y.Doc(), other = new Scopes(memory().sql, (client) => Y.getState(copy.store, client))
  const client: Client = {
    state: null,
    setState: (st) => void (client.state = st),
    close: () => {},
    send: (m) => {
      if (typeof m === 'string') return
      const d = decoding.createDecoder(m)
      if (decoding.readVarUint(d) !== 0 || decoding.readVarUint(d) === 0) return
      const update = decoding.readVarUint8Array(d)
      other.sort(update)
      Y.applyUpdate(copy, update)
    },
  }
  s.clients.add(client)
  s.book.connected(client, await ada.token())
  const e = encoding.createEncoder()
  encoding.writeVarUint(e, 0)
  encoding.writeVarUint(e, 0)
  encoding.writeVarUint8Array(e, Y.encodeStateVector(copy))
  s.book.message(client, encoding.toUint8Array(e))
  await settled()
  expect(displayName(getThing(copy, 'ada')!)).toBe('Ada Stern')

  // there, too, Max can't take out what Ada entered
  const his = await max.device(), made: Uint8Array[] = []
  his.doc.on('update', (u: Uint8Array) => made.push(u))
  viewAs(his.doc, { user: 'max', admin: true }) // a device that does not ask before it writes
  removeProp(his.doc, 'max', getThing(his.doc, 'ada')!, 'ada-givenName')
  viewAs(his.doc, { user: 'max' })
  expect(other.sort(Y.mergeUpdates(made), { person: 'max', admin: false }).refused).toEqual([MAIN])
  await settled()
  expect(his.told.at(-1)).toEqual({ refused: [MAIN] })
})

test('backups and the library: only who may see everything, or has the first area', async () => {
  const { ada, max } = await moved()
  const at = '/parties/address-book/test'
  expect((await ada.call(`${at}/backup`)).status).toBe(200)
  expect((await ada.call(`${at}/backups`)).status).toBe(200)
  for (const path of ['/backup', '/backups', '/backups/1', '/storage', '/photos/abc', '/media/abc', '/media/texts/abc']) expect((await max.call(at + path)).status, path).toBe(403)
  // what his devices ask for to keep up is answered, with nothing in it
  for (const path of ['/media', '/media/texts', '/geo', '/usage']) expect(await (await max.call(`${at}${path}?since=0`)).json(), path).toEqual({ until: 0, more: false, entries: [], texts: [], rows: [] })
  expect((await ada.call(`${at}/media`)).status).toBe(200)
  const hers = await ada.device()
  setMember(hers.doc, MAIN, 'max', 'read')
  await settled()
  expect((await max.call(`${at}/media`)).status).toBe(200)
  expect((await max.call(`${at}/backup`)).status).toBe(403)
  // nobody: not even the shells
  const nobody = person((await moved()).s, 'niemand')
  expect((await nobody.call(`${at}/media`)).status).toBe(401)
})
