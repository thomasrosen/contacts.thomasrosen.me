import { afterEach, expect, test, vi } from 'vitest'
import { said } from './book'
import { Access, signIn, signUp, type Kept, type Opened, type SessionStore } from '@/model/session'
import type { Account, Accounts, Invited, LastSeen } from '@/model/account'
import { addProp, createThing, getThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { AddressBook } from '@/server/book'
import { Door, serve } from '@/server/http'
import { hashPassword, passwordOf } from '@/server/password'
import { INVITED } from '@/server/accounts'
import { memory } from './library'
import * as encoding from 'lib0/encoding'
import * as syncProtocol from 'y-protocols/sync'
import * as Y from 'yjs'

/* Accounts of their own: src/server/accounts.ts. The people are invented. */

const SHARED = 'gemeinsam', URL_ = 'https://haus.test', MINE = 'mein eigenes Wort', YOURS = 'dein eigenes Wort'
const store = () => {
  const all = new Map<string, Kept>()
  return { all, open: true, get: async (u: string) => all.get(u), set: async (u: string, k: Kept | undefined) => void (k ? all.set(u, k) : all.delete(u)), alone: <T,>(_: string, f: () => Promise<T>) => f() } satisfies SessionStore & { all: Map<string, Kept> }
}
type Host = ConstructorParameters<typeof AddressBook>[0]
async function server({ kept = memory(), shared = SHARED, url = URL_, ...more }: { kept?: ReturnType<typeof memory>; shared?: string; url?: string } & Partial<Host> = {}) {
  const book = new AddressBook({ name: 'test', sql: kept.sql, leads: true, kind: 'relay', transaction: (f) => f(), databaseBytes: () => 0, limits: { database: 1, files: 1 }, files: kept.store, cut: async () => new Uint8Array(), clients: () => [], later: () => {}, wakeAt: { get: async () => 1, set: async () => {} }, ipOf: (r) => r.headers.get('cf-connecting-ip') ?? '', password: passwordOf(shared), davPassword: passwordOf(shared), ...more })
  await book.start()
  // one door for all requests, as in a server: what it remembers must not outlive a session
  const door = new Door()
  const ask = (path: string, init?: RequestInit) => serve(new Request(url + path, said(init)), { door, toBook: (r) => book.request(r), later: () => {}, ai: { files: kept.store } })
  servers.set(url, ask)
  vi.stubGlobal('fetch', (at: string, init?: RequestInit) => ([...servers].find(([u]) => at.startsWith(u)) ?? [])[1]!(at.slice(url.length), init))
  return { kept, book, ask, url }
}
/** all of them as long as a test runs, by address */
const servers = new Map<string, (path: string, init?: RequestInit) => Promise<Response>>()
type Server = Awaited<ReturnType<typeof server>>
/** Somebody's browser. */
function browser(s: Server) {
  const kept = store(), access = new Access(kept, s.url)
  const call = async (path: string, body?: object) => s.ask(path, { headers: { 'x-access-key': (await access.token().catch(() => '')) ?? '' }, ...(body && { method: 'POST', body: JSON.stringify(body) }) })
  return {
    access,
    call,
    enter: (password: string, mail?: string) => signIn(kept, s.url, password, { name: 'Test', kind: 'device', mail }),
    open: (token: string, mail: string, password: string) => signUp(kept, s.url, token, mail, password, 'Test'),
    list: async () => (await (await call('/api/accounts')).json()) as Accounts,
    invite: async (person: string, name: string) => ((await (await call('/api/accounts/invite', { person, name })).json()) as { token: string }).token,
    in: async () => (await call('/api/check')).status === 204,
  }
}
/** As a device sends it. */
function bring(s: Server, doc: Y.Doc) {
  const update = encoding.createEncoder()
  encoding.writeVarUint(update, 0)
  syncProtocol.writeUpdate(update, Y.encodeStateAsUpdate(doc))
  s.book.message({ state: null, setState() {}, send() {}, close() {} }, encoding.toUint8Array(update))
}
/** Mira is the super admin. */
async function withMira(s: Server) {
  const mira = browser(s)
  await mira.enter(SHARED)
  expect((await mira.call('/api/accounts/first', { person: 'mira', name: 'Mira Sommer', mail: 'Mira@example.org', password: MINE })).status).toBe(200)
  return mira
}
afterEach(() => {
  servers.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('Das erste Konto legt an, wer mit dem Passwort zum Einrichten da ist, und danach öffnet es nichts mehr', async () => {
  const s = await server(), ben = browser(s)
  await ben.enter(SHARED)
  expect(await ben.list()).toMatchObject({ admin: false, first: true, todo: 'first' })
  const mira = await withMira(s)
  expect(await mira.list()).toEqual({ own: 'mira', admin: true, first: false, accounts: [{ person: 'mira', name: 'Mira Sommer', mail: 'mira@example.org', admin: true, ready: true, changed: expect.any(Number) }] })
  // whoever else was in with it is out at once, and it lets nobody in again
  expect(await ben.in()).toBe(false)
  expect(await browser(s).enter(SHARED)).toBe('wrong')
  for (const what of ['first', 'claim', 'invite', 'remove', 'password']) expect((await ben.call(`/api/accounts/${what}`, { person: 'ben', name: 'Ben', mail: 'ben@example.org', old: MINE, password: YOURS })).status, what).toBe(401)
  // somewhere else with her own password
  const phone = browser(s)
  expect(await phone.enter(MINE, 'mira@example.org')).toMatchObject({ person: 'mira' })
  expect(await phone.enter(SHARED, 'mira@example.org')).toBe('wrong')
  expect(await phone.enter(MINE, 'ben@example.org')).toBe('wrong')
  // a password of somebody is not the shared one
  expect(await phone.enter(MINE)).toBe('wrong')
})

test('Ein Einladungslink gilt einmal: Wer ihn öffnet, wählt ein Passwort und ist angemeldet', async () => {
  const s = await server(), mira = await withMira(s), token = await mira.invite('ben', 'Ben Falk')
  const look = (t: string) => s.ask('/api/invite', { method: 'POST', body: JSON.stringify({ token: t }) })
  expect(await ((await look(token)).json() as Promise<Invited>)).toEqual({ name: 'Ben Falk' })
  expect((await look(`${token.slice(0, -2)}AA`)).status).toBe(401)
  const ben = browser(s)
  // without the link he is nobody, and before it is used there is no way in
  expect(await ben.enter('', 'ben@example.org')).toBe('wrong')
  expect(await ben.open(token, 'ben@example.org', 'kurz')).toEqual({ why: 'password' })
  expect(await ben.open(token, 'kein Mail', YOURS)).toEqual({ why: 'mail' })
  expect(await ben.open(token, 'mira@example.org', YOURS)).toEqual({ why: 'taken' })
  // both at once: only one of them
  const other = browser(s), both = await Promise.all([ben.open(token, 'ben@example.org', YOURS), other.open(token, 'ben@example.org', 'etwas ganz anderes')])
  expect(both.map((x) => (typeof x === 'string' ? x : 'in')).sort()).toEqual(['in', 'wrong'])
  expect((await look(token)).status).toBe(401)
  const [won] = both.filter((x) => typeof x !== 'string') as Opened[]
  expect(won.person).toBe('ben')
  // an ordinary account changes no others
  const his = both[0] === won ? ben : other
  expect(await his.list()).toMatchObject({ own: 'ben', admin: false, first: false })
  for (const what of ['invite', 'remove']) expect((await his.call(`/api/accounts/${what}`, { person: 'mira', name: 'x' })).status).toBe(403)
  // no list tells a password or a link
  expect(JSON.stringify(await mira.list())).not.toMatch(/pbkdf2|invite"/)
})

test('Nach einer Woche ist ein Link nichts mehr wert, und ein neuer ersetzt den alten', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const s = await server(), mira = await withMira(s), old = await mira.invite('ben', 'Ben'), token = await mira.invite('ben', 'Ben')
  expect(await browser(s).open(old, 'ben@example.org', YOURS)).toBe('wrong')
  vi.setSystemTime(Date.now() + INVITED + 1000)
  expect(await browser(s).open(token, 'ben@example.org', YOURS)).toBe('wrong')
})

test('Vergessen: Ein neuer Link gibt ein neues Passwort und beendet alle Sitzungen; bis dahin gilt das alte', async () => {
  const s = await server(), mira = await withMira(s), ben = browser(s), thief = browser(s)
  await ben.open(await mira.invite('ben', 'Ben'), 'ben@example.org', YOURS)
  await thief.enter(YOURS, 'ben@example.org')
  const token = await mira.invite('ben', 'Ben')
  expect(await thief.in()).toBe(true)
  expect(await ben.open(token, 'ben@example.org', 'noch ein anderes')).toMatchObject({ person: 'ben' })
  expect([await thief.in(), await ben.in(), await mira.in()]).toEqual([false, true, true])
  expect(await browser(s).enter(YOURS, 'ben@example.org')).toBe('wrong')
})

test('Eigenes Passwort ändern geht nur mit dem alten und meldet die anderen Geräte ab', async () => {
  const s = await server(), mira = await withMira(s), phone = browser(s)
  await phone.enter(MINE, 'mira@example.org')
  expect(await (await mira.call('/api/accounts/password', { old: 'falsch', password: YOURS })).json()).toEqual({ why: 'wrong' })
  expect((await mira.call('/api/accounts/password', { old: MINE, password: YOURS })).status).toBe(204)
  expect([await mira.in(), await phone.in()]).toEqual([true, false])
  expect(await phone.enter(YOURS, 'mira@example.org')).toMatchObject({ person: 'mira' })
})

test('Zugang wegnehmen gilt sofort; der letzte Super-Admin bleibt', async () => {
  const s = await server(), mira = await withMira(s), ben = browser(s)
  await ben.open(await mira.invite('ben', 'Ben'), 'ben@example.org', YOURS)
  expect(await ben.in()).toBe(true)
  const left = (await (await mira.call('/api/accounts/remove', { person: 'ben' })).json()) as { accounts: Account[] }
  expect(left.accounts.map((a) => a.person)).toEqual(['mira'])
  expect(await ben.in()).toBe(false)
  expect(await ben.enter(YOURS, 'ben@example.org')).toBe('wrong')
  expect(await (await mira.call('/api/accounts/remove', { person: 'mira' })).json()).toEqual({ why: 'last' })
})

test('Es gilt jede E-Mail-Adresse auf der eigenen Karte, aber nur mit dem eigenen Passwort', async () => {
  const s = await server(), doc = new Y.Doc()
  createThing(doc, 'mira', KIND.person, [{ key: 'givenName', value: 'Mira' }], 'mira')
  addProp(doc, 'mira', getThing(doc, 'mira')!, 'email', { value: 'Zweite@example.org' })
  bring(s, doc)
  await withMira(s)
  const phone = browser(s)
  expect(await phone.enter(MINE, 'zweite@example.org')).toMatchObject({ person: 'mira' })
  expect(await phone.enter(YOURS, 'zweite@example.org')).toBe('wrong')
})

test('Mit dem ersten Konto ist abgemeldet, wer mit dem gemeinsamen Passwort da war; Server von vorher gehören dem Super-Admin', async () => {
  const s = await server(), ben = browser(s), disk = store()
  await ben.enter(SHARED)
  await signIn(disk, URL_, SHARED, { name: 'Archiv', kind: 'archive' })
  const mira = await withMira(s)
  expect([await mira.in(), await ben.in()]).toEqual([true, false])
  const sessions = (await (await mira.call('/api/sessions')).json()) as { kind: string; person?: string }[]
  expect(sessions.map((x) => [x.kind, x.person]).sort()).toEqual([['archive', 'mira'], ['device', 'mira']])
  // also one that was in before an update that brought this: nothing of it is left after the next start
  s.kept.sql.exec(`INSERT INTO sessions (id, name, kind, key, at, used) VALUES ('alt', 'Alt', 'device', 'x', ?, ?)`, Date.now(), Date.now())
  await server({ kept: s.kept })
  expect(s.kept.sql.exec(`SELECT id FROM sessions WHERE id = 'alt'`).toArray()).toEqual([])
})

test('Ein neues Passwort zum Einrichten meldet ab, wer mit dem alten kam', async () => {
  const s = await server(), ben = browser(s)
  await ben.enter(SHARED)
  await server({ kept: s.kept, shared: 'ein neues' })
  ben.access.forget()
  await expect(ben.access.token()).rejects.toMatchObject({ status: 401 })
})

test('Eingerichtet mit E-Mail-Adresse und Passwort: Gilt einmal, und noch einmal gesetzt hilft es, wenn das Passwort vergessen ist', async () => {
  const first = { mail: 'mira@example.org', password: await hashPassword(MINE) }, s = await server({ shared: '', first }), mira = browser(s)
  expect(await browser(s).enter(MINE)).toBe('wrong')
  expect(await mira.enter(YOURS, 'mira@example.org')).toBe('wrong')
  expect(await mira.enter(MINE, 'Mira@example.org')).toMatchObject({ session: expect.any(String) })
  // only who that is was not known yet
  expect(await mira.list()).toMatchObject({ first: true, given: true, todo: 'first' })
  expect(await (await mira.call('/api/accounts/first', { person: 'mira', name: 'Mira Sommer' })).json()).toMatchObject({ own: 'mira', admin: true, accounts: [{ person: 'mira', mail: 'mira@example.org' }] })
  expect((await mira.list()).given).toBeUndefined()
  expect((await mira.call('/api/accounts/password', { old: MINE, password: YOURS })).status).toBe(204)
  // the same text stays set at the server: it opens nothing any more
  const again = await server({ kept: s.kept, shared: '', first }), phone = browser(again)
  expect(await phone.enter(MINE, 'mira@example.org')).toBe('wrong')
  const forgot = await server({ kept: s.kept, shared: '', first: { ...first, password: await hashPassword('ganz neu gewählt') } })
  expect(await browser(forgot).enter('ganz neu gewählt', 'mira@example.org')).toMatchObject({ person: 'mira' })
  expect(await browser(forgot).enter(YOURS, 'mira@example.org')).toBe('wrong')
  expect((await mira.call('/api/check')).status).not.toBe(500)
})

test('Ohne Konto und Passwort kommt unter einem echten Namen niemand hinein, zum Entwickeln auf dem eigenen Computer jeder', async () => {
  const s = await server({ shared: '' })
  expect(await browser(s).enter('')).toBe('wrong')
  expect((await s.ask('/api/check')).status).toBe(401)
  const local = await server({ shared: '', url: 'http://localhost:4747' })
  expect((await local.ask('/api/check')).status).toBe(204)
  const dev = browser(local)
  expect(await dev.enter('')).toMatchObject({ session: expect.any(String) })
  expect((await dev.list()).todo).toBeUndefined()
  // an own server never
  const closed = await server({ shared: '', url: 'http://localhost:4748', closed: true })
  expect((await closed.ask('/api/check')).status).toBe(401)
})

test('Die App auf dem Computer des Servers braucht kein Konto und kann andere einladen', async () => {
  const s = await server({ shared: '', closed: true, ticket: (given) => given === 'die Karte' }), here = browser(s)
  await here.enter('die Karte')
  expect(await here.list()).toEqual({ admin: false, first: true, accounts: [] })
  // nobody can say that of themselves
  await s.ask('/api/session', { method: 'POST', body: JSON.stringify({ kind: 'here', password: 'x' }) }).then((r) => expect(r.status).toBe(401))
  expect(await (await here.call('/api/accounts/first', { person: 'mira', name: 'Mira', mail: 'mira@example.org', password: MINE })).json()).toMatchObject({ admin: true })
  const again = browser(s), ben = browser(s)
  await again.enter('die Karte')
  expect(await again.list()).toMatchObject({ admin: true })
  expect(await ben.open(await again.invite('ben', 'Ben'), 'ben@example.org', YOURS)).toMatchObject({ person: 'ben' })
})

test('iPhone: Jede Person mit ihrem Konto; das Passwort zum Einrichten gilt nur, bis es ein Konto gibt', async () => {
  const s = await server(), doc = new Y.Doc()
  for (const id of ['mira', 'ben']) {
    createThing(doc, id, KIND.person, [{ key: 'givenName', value: id }], id)
    addProp(doc, id, getThing(doc, id)!, 'email', { value: `${id}@example.org` })
  }
  bring(s, doc)
  const dav = async (mail: string, password: string) => (await s.ask('/dav/principal/', { method: 'PROPFIND', headers: { authorization: `Basic ${btoa(`${mail}:${password}`)}` } })).status
  expect([await dav('mira@example.org', SHARED), await dav('ben@example.org', SHARED), await dav('mira@example.org', MINE)]).toEqual([207, 207, 401])
  await withMira(s)
  expect([await dav('mira@example.org', MINE), await dav('mira@example.org', SHARED), await dav('ben@example.org', MINE), await dav('ben@example.org', SHARED)]).toEqual([207, 401, 401, 401])
})

test('Raten: Nach 10 falschen muss man warten, bei Passwörtern und bei Links; ohne Anmeldung sieht niemand die Konten', async () => {
  const s = await server()
  await withMira(s)
  for (const [path, method] of [['/api/accounts', 'GET'], ['/api/accounts/first', 'POST'], ['/api/accounts/invite', 'POST'], ['/api/accounts/remove', 'POST'], ['/api/accounts/password', 'POST']]) expect((await s.ask(path, { method, ...(method === 'POST' && { body: '{}' }) })).status, path).toBe(401)
  const guess = browser(s)
  for (let i = 0; i < 10; i++) expect(await guess.enter(`geraten ${i}`, 'mira@example.org')).toBe('wrong')
  expect(await guess.enter(MINE, 'mira@example.org')).toBe('often')
  const from = { 'cf-connecting-ip': '2.2.2.2' }, look = (token: string) => s.ask('/api/invite', { method: 'POST', headers: from, body: JSON.stringify({ token }) })
  for (let i = 0; i < 10; i++) expect((await look(`falsch${i}`)).status).toBe(401)
  expect((await look('noch einer')).status).toBe(429)
})

test('Wer angemeldet ist, sieht von allen mit Konto nur die ID und wann sie zuletzt da waren', async () => {
  const s = await server(), mira = await withMira(s), ben = browser(s)
  const online = async (by = ben) => (await (await by.call('/api/online')).json()) as LastSeen[]
  const link = await mira.invite('ben', 'Ben')
  expect((await s.ask('/api/online')).status).toBe(401)
  // whoever did not choose a password yet has no account
  expect(await online(mira)).toEqual([{ person: 'mira', at: expect.any(Number) }])
  await ben.open(link, 'ben@example.org', YOURS)
  expect(await online()).toEqual([{ person: 'mira', at: expect.any(Number) }, { person: 'ben', at: expect.any(Number) }])
  // the app is closed: it was there until now
  const later = Date.now() + 600_000, session = s.kept.sql.exec<{ id: string }>(`SELECT id FROM sessions WHERE person = 'mira'`).toArray()[0].id
  vi.useFakeTimers({ now: later, toFake: ['Date'] })
  s.book.disconnected({ state: { session }, setState() {}, send() {}, close() {} })
  expect(await online()).toMatchObject([{ person: 'mira', at: later }, { person: 'ben' }])
  await mira.call('/api/session/end', {})
  expect((await online())[0]).toEqual({ person: 'mira' })
})

test('Die Konten der Cloud gelten auch auf einem eigenen Server, auch wenn sie gerade nicht da ist', async () => {
  const cloud = await server(), mira = await withMira(cloud), ben = browser(cloud)
  await ben.open(await mira.invite('ben', 'Ben'), 'ben@example.org', YOURS)
  let there = true
  const leader = async (path: string, body?: object) => (there ? { name: 'Cloud', res: await mira.call(path, body) } : undefined)
  const home = await server({ url: 'https://heim.test', leads: false, closed: true, shared: 'altes eigenes', leader }), before = browser(home), his = browser(home)
  // as long as nothing was heard the one of its own from before counts
  await before.enter('altes eigenes')
  expect(await before.in()).toBe(true)
  await home.book.follow()
  expect(await browser(home).enter('altes eigenes')).toBe('wrong')
  expect(await his.enter(MINE, 'ben@example.org')).toBe('wrong')
  expect(await his.enter(YOURS, 'ben@example.org')).toMatchObject({ person: 'ben' })
  // they are looked after there, not here
  expect(await his.list()).toMatchObject({ own: 'ben', admin: false, from: 'Cloud', accounts: [{ person: 'mira' }, { person: 'ben' }] })
  expect((await his.call('/api/accounts/invite', { person: 'x', name: 'x' })).status).toBe(403)
  there = false
  expect(await browser(home).enter(YOURS, 'ben@example.org')).toMatchObject({ person: 'ben' })
  expect(await browser(home).enter(MINE, 'mira@example.org')).toBe('wrong')
  there = true
  // another password there: he has to sign in here again
  await ben.call('/api/accounts/password', { old: YOURS, password: 'ganz neu gewählt' })
  await home.book.follow()
  expect(await his.in()).toBe(false)
  expect(await his.enter(YOURS, 'ben@example.org')).toBe('wrong')
  expect(await his.enter('ganz neu gewählt', 'ben@example.org')).toMatchObject({ person: 'ben' })
  // and with the account gone there it is gone here
  await mira.call('/api/accounts/remove', { person: 'ben' })
  await home.book.follow()
  expect(await his.in()).toBe(false)
  expect(await his.enter('ganz neu gewählt', 'ben@example.org')).toBe('wrong')
})
