import { createHash } from 'node:crypto'
import { afterEach, expect, test, vi } from 'vitest'
import { said } from './book'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as Y from 'yjs'
import { areaInfo, createArea, ensureOwnArea, setMember } from '@/model/areas/list'
import { toAreas } from '@/model/areas/move'
import { areaName } from '@/model/areaNames'
import { viewAs } from '@/model/areas/rights'
import { intoArea } from '@/model/areas/route'
import { MAIN, membersOf, ownAreaId } from '@/model/areas/scope'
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
import { deviceOf } from './peers'
import { Peers } from '@/server/peers'
import type { Transport } from '@/server/peerTypes'
import { refused } from '@/model/transfer'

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
    let closed = false, loaded = () => {}
    // the server first finds out who it is, which takes as long as it takes: until it said that this was all
    const all = new Promise<void>((done) => (loaded = done))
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
        if (sub === 1) loaded()
      },
    }
    doc.on('update', (u: Uint8Array, origin: unknown) => origin !== client && s.book.message(client, message(2, u)))
    s.clients.add(client)
    s.book.connected(client, await token())
    s.book.message(client, message(0, Y.encodeStateVector(doc)))
    await Promise.race([all, new Promise((r) => setTimeout(r, 2000))])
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

test('at the first start with this version everything moves into one area, once, and the old stays beside', async () => {
  const { s, kept, old, ada } = await moved()
  const count = (table: string) => kept.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`).toArray()[0].n
  expect(count('chunks')).toBe(1)
  expect(new Uint8Array(kept.sql.exec<{ data: ArrayBuffer }>('SELECT data FROM chunks').toArray()[0].data)).toEqual(old)
  expect(count('backups')).toBeGreaterThanOrEqual(1)
  expect(kept.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'format'`).toArray()[0].value).toBe('2')
  const scopes = () => kept.sql.exec<{ scope: string }>('SELECT DISTINCT scope FROM parts UNION SELECT DISTINCT scope FROM waiting').toArray().map((r) => r.scope).sort()
  expect(scopes()).toEqual(['*', MAIN, membersOf(MAIN)])
  const mine = await ada.device()
  expect(mine.names()).toEqual(['Ada Stern', 'Clara Becker', 'Max Beispiel', 'Stadtchor'])
  // it is the super admin's own area now
  expect(areaInfo(mine.doc, MAIN)).toMatchObject({ owner: 'ada', members: [{ person: 'ada', right: 'moderate' }] })
  expect(areaName(mine.doc, areaInfo(mine.doc, MAIN), 'ada')).toBe('Ada')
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

test('the cloud and an archive each move what they have by themselves and end with the very same; a device begins empty', async () => {
  const old = Y.encodeStateAsUpdate(before())
  const start = async (more: Partial<Host>) => {
    const kept = memory(), copies: string[] = []
    kept.sql.exec('CREATE TABLE chunks (seq INTEGER PRIMARY KEY AUTOINCREMENT, data BLOB NOT NULL, size INTEGER NOT NULL)')
    kept.sql.exec('INSERT INTO chunks (data, size) VALUES (?, ?)', old, old.byteLength)
    const s = await server(kept, { ...more, aside: (why) => void copies.push(why) })
    await settled()
    const doc = new Y.Doc()
    for (const table of ['parts', 'waiting']) for (const row of kept.sql.exec<{ data: ArrayBuffer }>(`SELECT data FROM ${table} ORDER BY seq`)) Y.applyUpdate(doc, new Uint8Array(row.data))
    const state = new Map([...Y.decodeStateVector(Y.encodeStateVector(doc))].sort((a, b) => a[0] - b[0]))
    s.book.close()
    return { doc, state, copies, format: kept.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'format'`).toArray()[0].value, chunks: kept.sql.exec<{ data: ArrayBuffer }>('SELECT data FROM chunks').toArray() }
  }
  const cloud = await start({ leads: true, kind: 'relay' }), archive = await start({ leads: false, kind: 'archive' }), device = await start({ leads: false, kind: 'device' })
  // what was moved has ids of its own kind; the cloud, which leads, brought the old data up to date after that, under ids it made up
  const moved = (state: Map<number, number>) => new Map([...state].filter(([client]) => client >= 2 ** 32))
  expect(archive.state.size).toBeGreaterThan(5)
  expect(moved(archive.state)).toEqual(archive.state)
  expect(moved(cloud.state)).toEqual(archive.state)
  expect(areaInfo(archive.doc, MAIN).at).toBe(areaInfo(cloud.doc, MAIN).at)
  expect([...getRoots(archive.doc).things.keys()].sort()).toEqual(['ada', 'clara', 'max', 'stadtchor'])
  // they meet: the archive has nothing the cloud lacks
  expect(Y.diffUpdate(Y.encodeStateAsUpdate(archive.doc), Y.encodeStateVector(cloud.doc)).byteLength).toBeLessThanOrEqual(2)
  // an archive copied its whole database before; and everywhere the old is still as it was
  expect([cloud.copies, archive.copies, device.copies]).toEqual([['vor-den-bereichen'], ['vor-den-bereichen'], []])
  for (const s of [cloud, archive, device]) {
    expect(s.format).toBe('2')
    expect(s.chunks.map((r) => new Uint8Array(r.data))).toEqual([old])
  }
  expect(device.state.size).toBe(0)
})

test('an archive that moved another state brings it along: the cloud takes it from the super admin, and what was changed last stays', async () => {
  const { s, kept, ada, max } = await moved()
  // the archive had been changed while it could not reach the cloud: a new name, a new entry, somebody new
  const T = 1790000000000, was = before(), things = was.getMap<Y.Map<unknown>>('things')
  was.transact(() => {
    const clara = things.get('clara')!, props = clara.get('props') as Y.Map<Y.Map<unknown>>
    props.get('clara-familyName')!.set('value', 'Stern')
    props.get('clara-familyName')!.set('updatedAt', T)
    props.set('clara-nick', new Y.Map<unknown>([['key', 'nickname'], ['value', 'Clärchen'], ['order', 2], ['createdAt', T], ['createdBy', 'ada']]))
    clara.set('updatedAt', T)
    const t = new Y.Map<unknown>()
    things.set('selma', t)
    t.set('kind', KIND.person)
    t.set('createdAt', T)
    t.set('props', new Y.Map([['selma-givenName', new Y.Map<unknown>([['key', 'givenName'], ['value', 'Selma'], ['order', 1], ['createdAt', T], ['createdBy', 'ada']])]]))
  })
  const archive = toAreas(was, ['ada'])
  // it is signed in as the super admin: what it has reaches the cloud as her changes
  const hers = await ada.device(), his = await max.device()
  Y.applyUpdate(hers.doc, Y.encodeStateAsUpdate(archive))
  await settled()
  expect(hers.told.filter((t) => t.refused)).toEqual([])
  s.book.close()
  const next = await server(kept), there = person(next, 'ada', true)
  await there.enter('ada@example.org', WORD)
  const anew = await there.device()
  expect(anew.names()).toEqual(['Ada Stern', 'Clara Stern', 'Max Beispiel', 'Selma', 'Stadtchor'])
  expect(propsOf(getThing(anew.doc, 'clara')).map(([, p]) => p.get('value')).sort()).toEqual(['Clara', 'Clärchen', 'Stern'])
  expect(anew.doc.store.pendingStructs).toBeNull()
  // and who is not in the area still gets none of it
  expect(his.names()).toEqual([])
  expect(JSON.stringify(his.doc.toJSON())).not.toMatch(/Stern|Selma|Clärchen/)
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
  expect(his.told).toContainEqual({ refused: [MAIN] })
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
  // the answer comes when the server gets to it, which takes longer while many tests run
  await expect.poll(() => displayName(getThing(copy, 'ada')!)).toBe('Ada Stern')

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

test('backups: only who may see everything. Profile pictures, map data and counts: who has the first area. The library: everybody what lies in their areas', async () => {
  const { ada, max } = await moved()
  const at = '/parties/address-book/test'
  expect((await ada.call(`${at}/backup`)).status).toBe(200)
  expect((await ada.call(`${at}/backups`)).status).toBe(200)
  for (const path of ['/backup', '/backups', '/backups/1', '/storage', '/photos/abc', '/media/meet', '/media/allowed']) expect((await max.call(at + path)).status, path).toBe(403)
  // what his devices ask for to keep up is answered, with nothing in it
  for (const path of ['/geo', '/usage']) expect(await (await max.call(`${at}${path}?since=0`)).json(), path).toEqual({ until: 0, more: false, entries: [], rows: [] })
  expect(await (await max.call(`${at}/media?since=0`)).json()).toEqual({ until: 0, more: false, entries: [], sees: ['own-max'] })
  expect(await (await max.call(`${at}/media/texts?since=0`)).json()).toEqual({ until: 0, more: false, texts: [] })
  expect((await max.call(`${at}/media/00000000-0000-4000-8000-000000000001/exif`)).status).toBe(404)
  // when API keys were used: everybody only their own
  expect(await (await max.call(`${at}/api-keys`)).json()).toEqual({})
  expect((await ada.call(`${at}/media`)).status).toBe(200)
  const hers = await ada.device()
  setMember(hers.doc, MAIN, 'max', 'read')
  await settled()
  expect(((await (await max.call(`${at}/media`)).json()) as { sees: string[] }).sees).toEqual([MAIN, 'own-max'])
  expect((await max.call(`${at}/geo`)).status).toBe(200)
  expect((await max.call(`${at}/backup`)).status).toBe(403)
  // nobody: not even the shells
  const nobody = person((await moved()).s, 'niemand')
  expect((await nobody.call(`${at}/media`)).status).toBe(401)
})


test('photos and files lie in areas: everybody gets and changes only what is in theirs', async () => {
  const { s, ada, max, clara } = await moved()
  const at = '/parties/address-book/test', HASH = (n: number) => String(n).padStart(64, '0')
  type Entry = { id: string; seq: number; createdBy: string; props: { areas?: string[]; title?: string }; deletedAt?: number }
  type Page = { entries: Entry[]; until: number; more: boolean; hidden?: string[]; sees: string[] | null }
  const ask = async (who: typeof ada, path: string, method = 'GET', body?: unknown) => s.ask(at + path, { method, headers: { 'x-access-key': await who.token(), 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const file = (n: number, areas?: string[], more: object = {}) => ({ by: 'somebody else', at: n, name: `${n}.jpg`, mime: 'image/jpeg', size: 3, hash: HASH(n), props: areas ? { areas } : {}, links: [], ...more })
  const list = async (who: typeof ada, q = 'since=0') => (await (await ask(who, `/media?${q}`)).json()) as Page
  const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const id = { inmain: uuid(1), infamily: uuid(2), words: uuid(3), nowhere: uuid(4), more: uuid(5), hismine: uuid(6), samefile: uuid(7), nothere: uuid(8) }
  const called = (list: { id: string }[] | string[]) => list.map((m) => Object.entries(id).find(([, v]) => v === (typeof m === 'string' ? m : m.id))?.[0] ?? '?').sort()
  const ids = async (who: typeof ada) => called((await list(who)).entries)

  const hers = await ada.device(), his = await max.device()
  const family = createArea(hers.doc, 'ada', { name: 'Familie' }), own = ensureOwnArea(his.doc, 'max')!
  await settled()
  expect((await ask(ada, `/media/${id.inmain}`, 'POST', file(1))).status).toBe(200)
  expect((await ask(ada, `/media/${id.infamily}`, 'POST', file(2, [family]))).status).toBe(200)
  // a text only for the first area
  expect((await ask(ada, `/media/${id.words}`, 'POST', file(3, undefined, { name: 'Notiz.md', mime: 'text/markdown', size: 0, text: 'nur für das Adressbuch' }))).status).toBe(200)
  // no area that is none
  expect((await ask(ada, `/media/${id.nowhere}`, 'POST', file(4, ['not an area']))).status).toBe(403)

  // who is in no area of them sees nothing: no entry, no file, no text, no number
  expect(await ids(max)).toEqual([])
  for (const path of [`/media/${id.inmain}/exif`, `/media/${id.inmain}/original`, `/media/${id.infamily}/64`, `/media/${id.words}/text`, `/media/${id.words}/history`]) expect((await ask(max, path)).status, path).toBe(404)
  // who may see the text also gets what it said before
  expect(await (await ask(ada, `/media/${id.words}/history`)).json()).toEqual({ versions: [] })
  expect(((await (await ask(max, '/media/texts?since=0')).json()) as { texts: unknown[] }).texts).toEqual([])
  expect(await (await ask(max, '/media/many')).json()).toMatchObject({ entries: 0 })
  expect(((await (await ask(max, '/media/find', 'POST', {})).json()) as Page).entries).toEqual([])
  expect((await ask(max, `/media/${id.inmain}`, 'PATCH', { by: 'max', props: { title: 'meins' } })).status).toBe(404)
  // and can't take the place of what they don't see
  expect((await ask(max, `/media/${id.inmain}`, 'POST', file(9))).status).toBe(409)

  // only to read: it is there, with what belongs to it, and stays as it is
  setMember(hers.doc, family, 'max', 'read')
  await settled()
  expect(await ids(max)).toEqual(['infamily'])
  expect([...(await list(max)).sees!].sort()).toEqual([family, own].sort())
  expect((await ask(max, `/media/${id.infamily}/exif`)).status).toBe(200)
  expect((await ask(max, `/media/${id.inmain}/exif`)).status).toBe(404)
  expect((await ask(max, `/media/${id.infamily}`, 'PATCH', { by: 'max', props: { title: 'meins' } })).status).toBe(403)
  expect((await ask(max, `/media/${id.infamily}`, 'PATCH', { by: 'max', deleted: true })).status).toBe(403)
  expect((await ask(max, `/media/${id.more}`, 'POST', file(5, [family]))).status).toBe(403)
  // what a device finds by itself everybody may say who sees it
  expect((await ask(max, `/media/${id.infamily}`, 'PATCH', { by: '', props: { facesBy: 3 } })).status).toBe(200)

  // something new without an area goes where they may write: their own. Who it is from says the account
  const mine = ((await (await ask(max, `/media/${id.hismine}`, 'POST', file(6))).json()) as { entry: Entry }).entry
  expect(mine.props.areas).toEqual([own])
  expect(mine.createdBy).toBe('max')
  expect(await ids(clara)).toEqual([])
  expect(await ids(ada)).toEqual(['hismine', 'infamily', 'inmain', 'words'])
  // the same file as one they don't see is one of their own, not the other
  expect(((await (await ask(max, `/media/${id.samefile}`, 'POST', file(1))).json()) as { entry: Entry }).entry.id).toBe(id.samefile)

  // with the right to write: into a further area, and out again what is one's own; not what others added
  setMember(hers.doc, family, 'max', 'write')
  setMember(hers.doc, family, 'clara', 'read')
  await settled()
  expect((await ask(max, `/media/${id.hismine}`, 'PATCH', { by: 'max', areas: { add: [MAIN] } })).status).toBe(403)
  expect((await ask(max, `/media/${id.hismine}`, 'PATCH', { by: 'max', areas: { add: [family] } })).status).toBe(200)
  expect(await ids(clara)).toEqual(['hismine', 'infamily'])
  expect((await ask(max, `/media/${id.infamily}`, 'PATCH', { by: 'max', props: { title: 'Familie am See' } })).status).toBe(200)
  expect((await ask(max, `/media/${id.infamily}`, 'PATCH', { by: 'max', areas: { out: [family] } })).status).toBe(403)
  expect((await ask(max, `/media/${id.infamily}`, 'PATCH', { by: 'max', deleted: true })).status).toBe(403)
  // the areas are never changed with the other props
  expect((await ask(max, `/media/${id.infamily}`, 'PATCH', { by: 'max', props: { areas: [own] } })).status).toBe(200)
  expect((await list(ada)).entries.find((m) => m.id === id.infamily)!.props.areas).toEqual([family])
  // what lies in an area only once can't go out of it into nowhere
  expect((await ask(max, `/media/${id.samefile}`, 'PATCH', { by: 'max', areas: { out: [own] } })).status).toBe(400)
  expect((await list(max)).entries.find((m) => m.id === id.samefile)!.props.areas).toEqual([own])

  // out of an area: whoever saw it only there is told, on the open connection and when asking later, only its id
  const before = (await list(clara)).until, hers2 = await clara.device()
  expect((await ask(max, `/media/${id.hismine}`, 'PATCH', { by: 'max', areas: { out: [family] } })).status).toBe(200)
  await settled()
  expect(hers2.told.filter((t) => 'media' in t || 'hidden' in t)).toEqual([{ media: [], hidden: [id.hismine] }])
  const later = await list(clara, `since=${before}`)
  expect(later.hidden).toEqual([id.hismine])
  expect(later.entries).toEqual([])
  expect(await ids(clara)).toEqual(['infamily'])
  expect(await (await ask(clara, '/media/hidden', 'POST', [id.hismine, id.infamily, id.nothere])).json()).toEqual({ hidden: [id.hismine] })
  // who sees everything is told nothing of that
  expect((await list(ada, `since=${before}`)).hidden).toBeUndefined()

  // an area that somebody sees since a moment ago: only what lies in it is asked for
  setMember(hers.doc, MAIN, 'clara', 'read')
  await settled()
  expect(hers2.told.some((t) => t.areas)).toBe(true)
  const gained = await list(clara, `since=0&only=${MAIN}`)
  expect(called(gained.entries)).toEqual(['inmain', 'words'])
  expect(((await (await ask(clara, `/media/texts?since=0&only=${MAIN}`)).json()) as { texts: { media: string }[] }).texts.map((t) => t.media)).toEqual([id.words])
  expect(called(((await (await ask(clara, '/media/find', 'POST', {})).json()) as Page).entries)).toEqual(['infamily', 'inmain'])
  expect(await (await ask(clara, '/media/many')).json()).toMatchObject({ entries: 3 })

  // the trash: only who moderates all its areas, or whose own it is
  expect((await ask(max, `/media/${id.hismine}`, 'PATCH', { by: 'max', deleted: true })).status).toBe(200)
  setMember(hers.doc, family, 'max', 'moderate')
  await settled()
  expect((await ask(max, `/media/${id.infamily}`, 'PATCH', { by: 'max', deleted: true })).status).toBe(200)
  expect((await list(ada)).entries.find((m) => m.id === id.infamily)!.deletedAt).toBeGreaterThan(0)

  // A file can come before the news that its area was made. Whoever would be the first in an area may put it
  // there: into their own area, which they see from the start, and into a new one. Nobody into the own area of others
  const hersOwn = ownAreaId('clara')!, early = uuid(20), fresh = 'a-new-area-of-max'
  expect((await list(clara)).sees).toContain(hersOwn)
  expect((await ask(max, `/media/${uuid(21)}`, 'POST', file(21, [hersOwn]))).status).toBe(403)
  expect((await ask(clara, `/media/${early}`, 'POST', file(20, [hersOwn]))).status).toBe(200)
  expect((await list(clara)).entries.map((m) => m.id)).toContain(early)
  expect((await list(max)).entries.map((m) => m.id)).not.toContain(early)
  expect((await ask(max, `/media/${id.samefile}`, 'PATCH', { by: 'max', areas: { add: [fresh] } })).status).toBe(200)
  // once somebody else is in it, it is theirs to say
  createArea(hers.doc, 'ada', { name: 'Neu' }, fresh)
  await settled()
  expect((await ask(max, `/media/${id.samefile}`, 'PATCH', { by: 'max', areas: { add: [fresh] } })).status).toBe(403)
})

/** The server in the browser of somebody who is signed in, as in src/browser/server.worker.ts: it keeps what the account gets from the other one. */
async function ownServer(s: Server, who: ReturnType<typeof person>) {
  const kept = memory(), clients = new Set<Client>()
  const book = new AddressBook({ name: 'test', sql: kept.sql, leads: false, transaction: (f) => f(), databaseBytes: () => 0, limits: { database: 1, files: 1 }, files: kept.store, cut: async () => new Uint8Array(), clients: () => clients, later: () => {}, wakeAt: { get: async () => 1, set: async () => {} }, ipOf: () => '' })
  await book.start()
  const request = async (path: string, init?: RequestInit) => {
    const res = await s.ask(`/parties/address-book/test${path}`, { ...init, headers: { ...Object.fromEntries(new Headers(init?.headers)), 'x-access-key': await who.token() } })
    if (!res.ok) throw refused(res.status)
    return res
  }
  const way: Transport = {
    request,
    put: async (path, body, type) => (await request(path, { method: 'PUT', body: await body.arrayBuffer(), headers: { 'content-type': type, 'content-length': String(body.size) } })).text(),
    open(on) {
      const client: Client = { state: null, setState: (st) => void (client.state = st), send: (m) => queueMicrotask(() => s.clients.has(client) && on.message(m)) }
      void who.token().then((token) => {
        s.clients.add(client)
        on.open()
        s.book.connected(client, token)
      })
      return { send: (m) => queueMicrotask(() => s.clients.has(client) && s.book.message(client, m)), close: () => s.clients.delete(client) && s.book.disconnected(client) }
    },
    welcome: async () => true,
  }
  const peers = new Peers({ sql: kept.sql, transaction: (f) => f(), book, files: deviceOf(kept), clients, transport: () => way, online: () => true, changed: () => {}, progress: () => {}, stays: () => false }, [{ id: 'cloud', name: 'Cloud', url: '', kind: 'relay' }])
  peers.start()
  stop.push(() => peers.stop())
  const ask = (path: string, init?: RequestInit) => peers.request(new Request(`https://here${path}`, said(init)))
  return { kept, peers, ask, has: async () => ((await (await ask('/media?since=0')).json()) as { entries: { id: string; props: { areas?: string[] }; createdBy: string }[] }).entries.map((m) => m.id).sort() }
}
const stop: (() => void)[] = []
afterEach(() => stop.splice(0).forEach((f) => f()))

test('a browser of somebody who sees a part of the library keeps that part: what is hidden goes from it and from nowhere else, what is shared later comes', async () => {
  const { s, ada, max } = await moved()
  const at = '/parties/address-book/test', A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b', C = '00000000-0000-4000-8000-00000000000c'
  const asAda = async (path: string, method: string, body: unknown) => s.ask(at + path, { method, headers: { 'x-access-key': await ada.token(), 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) })
  const file = (n: number, areas?: string[]) => ({ by: 'ada', at: n, name: `${n}.bin`, mime: 'application/octet-stream', size: 5, hash: n === 2 ? createHash('sha256').update('hallo').digest('hex') : String(n).padStart(64, '0'), props: areas ? { areas } : {}, links: [] })
  const hers = await ada.device()
  const family = createArea(hers.doc, 'ada', { name: 'Familie' })
  setMember(hers.doc, family, 'max', 'write')
  await settled()
  await asAda(`/media/${A}`, 'POST', file(1))
  await asAda(`/media/${B}`, 'POST', file(2, [family]))
  await s.ask(`${at}/media/${B}/file`, { method: 'PUT', body: 'hallo', headers: { 'x-access-key': await ada.token(), 'content-length': '5' } })

  const b = await ownServer(s, max)
  const until = (f: () => unknown) => expect.poll(f, { timeout: 4000, interval: 10 })
  await until(() => b.peers.state()[0]).toMatchObject({ loaded: true, synced: true })
  await until(b.has).toEqual([B])
  expect(await (await b.ask(`/media/${B}/original`)).text()).toBe('hallo')
  expect([...b.kept.files.keys()]).toEqual([B])

  // out of the area he sees: it goes from his browser with its file; the server and who still sees it keep everything
  expect((await asAda(`/media/${B}`, 'PATCH', { by: 'ada', areas: { add: [MAIN], out: [family] } })).status).toBe(200)
  await until(b.has).toEqual([])
  expect(b.kept.files.has(B)).toBe(false)
  const theirs = async () => ((await (await ada.call(`${at}/media?since=0`)).json()) as { entries: { id: string; purged?: boolean; ready: boolean }[] }).entries
  expect((await theirs()).map((m) => [m.id, m.ready, !!m.purged])).toEqual([[A, false, false], [B, true, false]])
  expect(s.kept.files.has(B)).toBe(true)

  // an area he may see from now on: what lies in it comes, also what is older than all he has
  setMember(hers.doc, MAIN, 'max', 'read')
  await until(b.has).toEqual([A, B])

  // what he adds in his browser lies where he said, and is his
  const mine = ensureOwnArea((await max.device()).doc, 'max')!
  await settled()
  expect((await b.ask(`/media/${C}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...file(3, [mine]), by: 'max' }) })).status).toBe(200)
  await until(async () => (await theirs()).map((m) => m.id)).toEqual([A, B, C])
  expect(((await (await ada.call(`${at}/media?since=0`)).json()) as { entries: { id: string; createdBy: string; props: { areas?: string[] } }[] }).entries.find((m) => m.id === C)).toMatchObject({ createdBy: 'max', props: { areas: [mine] } })

  // not in the area any more: what lay only there goes from his browser, what is his own stays, and the server has all of it
  setMember(hers.doc, MAIN, 'max', undefined)
  await until(b.has).toEqual([C])
  expect((await theirs()).map((m) => [m.id, !!m.purged])).toEqual([[A, false], [B, false], [C, false]])
})
