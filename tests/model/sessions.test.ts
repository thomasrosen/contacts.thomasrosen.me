import { execFileSync } from 'node:child_process'
import { said } from './book'
import { X509Certificate } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, get } from 'node:https'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { VERSION } from '@/version'
import { addressesOf as addressesHere, certificateOf, localName, selfSigned } from '@/archive/certificate'
import { DEFAULTS, readConfig, writeConfig } from '@/archive/config'
import { fileSessions } from '@/archive/sessions'
import { openDoor } from '@/archive/web'
import type { Archive } from '@/archive/archive'
import { Access, signIn, type Kept, type SessionStore } from '@/model/session'
import { addressesOf, addressOf } from '@/model/servers'
import { AddressBook } from '@/server/book'
import { type Client } from '@/server/bookHost'
import { Door, serve } from '@/server/http'
import { openWithout } from '@/server/openWithout'
import { firstOf } from '@/server/accounts'
import { Guesses, hashPassword, netOf, passwordOf } from '@/server/password'
import { memory, tokenAt } from './library'

/* Signing in: src/server/sessions.ts, src/model/session.ts. */

const PASSWORD = 'geheim', URL_ = 'https://haus.test', DAY = 86_400_000
const memoryStore = () => {
  const all = new Map<string, Kept>()
  return { all, open: true, get: async (u: string) => all.get(u), set: async (u: string, k: Kept | undefined) => void (k ? all.set(u, k) : all.delete(u)), alone: <T,>(_: string, f: () => Promise<T>) => f() } satisfies SessionStore & { all: Map<string, Kept> }
}
async function server(kept = memory(), password = PASSWORD) {
  const clients = new Set<Client>()
  const book = new AddressBook({ name: 'test', sql: kept.sql, leads: true, kind: 'relay', transaction: (f) => f(), databaseBytes: () => 0, limits: { database: 1, files: 1 }, files: kept.store, cut: async () => new Uint8Array(), clients: () => clients, later: () => {}, wakeAt: { get: async () => 1, set: async () => {} }, ipOf: (r) => r.headers.get('cf-connecting-ip') ?? '', password: passwordOf(password), davPassword: passwordOf(password) })
  await book.start()
  const net = { lose: false }
  const ask = (path: string, init?: RequestInit, door = new Door()) => serve(new Request(URL_ + path, said(init)), { door, toBook: (r) => book.request(r), later: () => {}, ai: { files: kept.store } })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const res = await ask(url.slice(URL_.length), init)
    if (net.lose) throw new TypeError('lost')
    return res
  })
  const may = async (token: string | undefined) => (await ask('/api/check', { headers: { 'x-access-key': token ?? '' } })).status
  return { kept, book, clients, ask, may, net }
}
const enter = (store: SessionStore, password = PASSWORD) => signIn(store, URL_, password, { name: 'Test', kind: 'device' })
const over = (a: Access) => a.token().then(() => 'in', (e: { status?: number; kind?: string }) => e.status ?? e.kind)

let root = ''
beforeEach(() => void (root = mkdtempSync(join(tmpdir(), 'sitzung-'))))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

test('Das Passwort öffnet eine Sitzung, danach reicht ihr Token; gespeichert ist es nirgends', async () => {
  const s = await server(), store = memoryStore()
  expect(await enter(store, 'falsch')).toBe('wrong')
  expect(store.all.size).toBe(0)
  const opened = await enter(store)
  expect(opened).toMatchObject({ server: { kind: 'relay' } })
  const token = await new Access(store, URL_).token()
  expect(await s.may(token)).toBe(204)
  expect(await s.may(`${token}x`)).toBe(401)
  expect(await s.may('')).toBe(401)
  // nothing in the database that says the password
  for (const { name } of s.kept.sql.exec<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table'`).toArray()) expect(JSON.stringify(s.kept.sql.exec(`SELECT * FROM "${name}"`).toArray())).not.toContain(PASSWORD)
})

test('Mit jedem neuen Token wechseln die Schlüssel; eine Kopie der alten beendet die Sitzung', async () => {
  const s = await server(), store = memoryStore()
  await enter(store)
  const thief = memoryStore()
  thief.all.set(URL_, store.all.get(URL_)!)
  const mine = new Access(store, URL_)
  const first = await mine.token()
  mine.forget()
  expect(await s.may(await mine.token())).toBe(204)
  // two steps behind: worth nothing
  expect(await over(new Access(thief, URL_))).toBe(401)
  mine.forget()
  expect(await over(mine)).toBe('in')
  // one step behind: somebody has a copy, and it ends for both
  thief.all.set(URL_, store.all.get(URL_)!)
  mine.forget()
  await mine.token()
  expect(await over(new Access(thief, URL_))).toBe(401)
  mine.forget()
  expect(await over(mine)).toBe(401)
  expect(await s.may(first)).toBe(401)
  expect(store.all.size).toBe(0)
})

test('Ging die Antwort verloren, geht es mit denselben Schlüsseln weiter', async () => {
  const s = await server(), store = memoryStore()
  await enter(store)
  s.net.lose = true
  expect(await over(new Access(store, URL_))).toBe('offline')
  s.net.lose = false
  // also after the app was closed
  const again = new Access(store, URL_)
  expect(await s.may(await again.token())).toBe(204)
  again.forget()
  expect(await s.may(await again.token())).toBe(204)
})

test('4 Wochen nach dem letzten Mal ist die Sitzung zu Ende, bei Benutzung nie', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const s = await server(), store = memoryStore()
  await enter(store)
  const a = new Access(store, URL_)
  for (let i = 0; i < 3; i++) {
    vi.setSystemTime(Date.now() + 27 * DAY)
    expect(await s.may(await a.token())).toBe(204)
  }
  const token = await a.token()
  vi.setSystemTime(Date.now() + 2 * 3_600_000)
  expect(await s.may(token)).toBe(401)
  vi.setSystemTime(Date.now() + 28 * DAY)
  expect(await over(a)).toBe(401)
})

test('Eine falsch gestellte Uhr hindert niemanden', async () => {
  const s = await server(), store = memoryStore(), real = Date.now
  await enter(store)
  const a = new Access(store, URL_), ask = s.ask
  // only the one who asks is an hour ahead
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const now = Date.now
    Date.now = real
    try {
      return await ask(url.slice(URL_.length), init)
    } finally {
      Date.now = now
    }
  })
  Date.now = () => real() + 3_600_000
  try {
    expect(await a.token()).toBeTruthy()
  } finally {
    Date.now = real
  }
})

test('Ein neues Passwort beendet alle Sitzungen, ein Neustart keine', async () => {
  const s = await server(), store = memoryStore()
  await enter(store)
  await server(s.kept)
  expect(await over(new Access(store, URL_))).toBe('in')
  await server(s.kept, 'anders')
  expect(await over(new Access(store, URL_))).toBe(401)
})

test('Abmelden von einem anderen Gerät aus: Token, Schlüssel und offene Verbindungen gelten nicht mehr', async () => {
  const s = await server(), mine = memoryStore(), other = memoryStore()
  await enter(mine)
  const { session } = (await enter(other)) as { session: string }
  const a = new Access(mine, URL_), b = new Access(other, URL_), headers = { 'x-access-key': (await a.token())! }, token = await b.token()
  let closed = false
  const client: Client = { state: null, setState: (x) => void (client.state = x), send: () => {}, close: () => void (closed = true) }
  s.clients.add(client)
  s.book.connected(client, token)
  await vi.waitFor(() => expect(client.state?.session).toBe(session))
  const list = (await (await s.ask('/api/sessions', { headers })).json()) as { id: string; own?: boolean }[]
  expect(list.map((x) => !!x.own).sort()).toEqual([false, true])
  expect(JSON.stringify(list)).not.toMatch(/key|prev/)
  expect((await s.ask('/api/session/end', { method: 'POST', body: JSON.stringify({ id: session }), headers })).status).toBe(204)
  expect(closed).toBe(true)
  expect(await s.may(token)).toBe(401)
  b.forget()
  expect(await over(b)).toBe(401)
  expect(await s.may(await a.token())).toBe(204)
  // nobody lists or ends anything from outside
  for (const [path, method] of [['/api/sessions', 'GET'], ['/api/session/end', 'POST'], ['/api/session/server', 'GET']]) expect((await s.ask(path, { method, ...(method === 'POST' ? { body: '{}' } : {}) })).status).toBe(401)
})

test('Wer rät, muss warten; ein Gerät mit altem Passwort sperrt niemanden aus', async () => {
  const s = await server(), from = (ip: string, password: string) => tokenAt(s.ask, password, { 'cf-connecting-ip': ip }).then((t) => (typeof t === 'string' ? 200 : t))
  for (let i = 0; i < 30; i++) expect(await from('1.1.1.1', 'altes')).toBe(401)
  expect(await from('1.1.1.1', PASSWORD)).toBe(200)
  for (let i = 0; i < 9; i++) expect(await from('1.1.1.1', `geraten ${i}`)).toBe(401)
  expect(await from('1.1.1.1', PASSWORD)).toBe(429)
  expect(await from('2.2.2.2', PASSWORD)).toBe(200)
})

test('Das Passwort gilt nur beim Anmelden: als Schlüssel in Adresse oder Kopfzeile öffnet es nichts, und wird dort auch nicht gezählt', async () => {
  const s = await server()
  for (const path of ['/api/check', '/parties/address-book/test/backup', '/api/sessions']) {
    expect((await s.ask(`${path}?key=${PASSWORD}`)).status, path).toBe(401)
    expect((await s.ask(path, { headers: { 'x-access-key': PASSWORD } })).status, path).toBe(401)
  }
  // nobody is locked out by keys that are no tokens
  for (let i = 0; i < 30; i++) expect(await s.may(`geraten ${i}`)).toBe(401)
  const token = await tokenAt(s.ask, PASSWORD)
  expect(typeof token).toBe('string')
  expect(await s.may(String(token))).toBe(204)
  expect((await s.ask(`/parties/address-book/test/backups?key=${String(token)}`)).status).toBe(200)
})

test('Viele Adressen helfen beim Raten nicht: IPv6 zählt je Anschluss, und alle zusammen haben eine Grenze', async () => {
  // one connection at home has 2^64 addresses of its own
  expect(netOf('2a02:8109:1a3f:7c00:1c2d:3e4f:5a6b:7c8d')).toBe(netOf('2a02:8109:1a3f:7c00::1'))
  expect(netOf('2a02:8109:1a3f:7c00::1')).not.toBe(netOf('2a02:8109:1a3f:7c01::1'))
  expect([netOf('::1'), netOf('2001:db8::5'), netOf('2001:DB8:0:0:8::5'), netOf('fe80::1%en0')]).toEqual(['0:0:0:0::/64', '2001:db8:0:0::/64', '2001:db8:0:0::/64', 'fe80:0:0:0::/64'])
  expect([netOf('203.0.113.7'), netOf('::ffff:203.0.113.7'), netOf('')]).toEqual(['203.0.113.7', '203.0.113.7', ''])
  const s = await server(), from = (ip: string, password: string) => tokenAt(s.ask, password, { 'cf-connecting-ip': ip }).then((t) => (typeof t === 'string' ? 200 : t))
  for (let i = 0; i < 10; i++) expect(await from(`2a02:8109:1a3f:7c00::${i + 1}`, `geraten ${i}`)).toBe(401)
  expect(await from('2a02:8109:1a3f:7c00::ffff', PASSWORD)).toBe(429)
  expect(await from('2a02:8109:1a3f:7c01::1', PASSWORD)).toBe(200)

  // every guess from somewhere else: after 100 only those get in with the password that had it right before
  vi.useFakeTimers({ toFake: ['Date'] })
  const g = new Guesses()
  g.passed('app 9.9.9.9')
  for (let i = 0; i < 99; i++) await g.failed(`app 10.0.${i >> 8}.${i & 255}`, `geraten ${i}`)
  // the same wrong one again is no guess, wherever it comes from
  await g.failed('app 10.0.0.0', 'geraten 0')
  expect(g.blocked('app 7.7.7.7')).toBe(false)
  await g.failed('app 10.9.9.9', 'noch eins')
  expect([g.blocked('app 7.7.7.7'), g.blocked('iphone 7.7.7.7'), g.blocked('app 9.9.9.9')]).toEqual([true, true, false])
  vi.setSystemTime(Date.now() + 10 * 60_000 + 1)
  expect(g.blocked('app 7.7.7.7')).toBe(false)
  await g.failed('app 10.9.9.9', 'neue Runde')
  expect(g.blocked('app 7.7.7.7')).toBe(false)
})

test('Ohne Passwort ist ein Server nur auf dem eigenen Computer offen', () => {
  for (const host of ['localhost', 'app.localhost', '127.0.0.1', '192.168.1.20', '[::1]', 'mac.local']) expect(openWithout(host)).toBe(true)
  for (const host of ['contacts.thomasrosen.me', 'localhost.example.org', 'local', 'example.localhost.de', '127.0.0.1.example.org']) expect(openWithout(host)).toBe(false)
})

test('Das Passwort kann als Prüfsumme hinterlegt sein', async () => {
  const stored = await hashPassword(PASSWORD), p = passwordOf(stored)!
  expect(stored).not.toContain(PASSWORD)
  for (const [given, ok] of [['falsch', false], [stored, false], [PASSWORD, true], ['falsch', false], [PASSWORD, true], ['', false]] as const) expect(await p.is(given)).toBe(ok)
  expect(passwordOf('')).toBeUndefined()
  // as `npm run account` makes it
  const word = `${PASSWORD} und noch mehr`, first = firstOf(execFileSync('node', ['scripts/account.mjs'], { input: `Mira@example.org\n${word}\n`, encoding: 'utf8' }))!
  expect(first.mail).toBe('mira@example.org')
  expect(await passwordOf(first.password)!.is(word)).toBe(true)
  // never one that stands there as it is
  expect(firstOf('mira@example.org ein langes Wort')).toBeUndefined()
})

/** What others on this computer may do with a file. Windows has no such numbers: there the folder it lies in (%APPDATA%) is only for its owner. */
const othersMay = (file: string) => (process.platform === 'win32' ? 0 : statSync(file).mode & 0o77)

test('Das Archiv: eigenes Zertifikat, über das Netzwerk nur mit HTTPS, die Sitzung in einer Datei nur für einen selbst', async () => {
  const s = await server(), file = join(root, 'archiv.yaml'), port = 4900 + (Number(process.env.VITEST_POOL_ID ?? 0) % 50)
  const config = { ...DEFAULTS, id: 'x', folder: root, password: '', port }
  writeConfig(file, config)
  expect(readFileSync(file, 'utf8')).not.toMatch(/password: \S*geheim/)
  expect(readConfig(file)!.cloud.password).toBeUndefined()
  const secure = certificateOf(file, config)!
  expect(certificateOf(file, config)).toEqual(secure)
  expect(othersMay(join(root, 'archiv.key.pem'))).toBe(0)
  // it can't vouch for anything else
  expect(execFileSync('openssl', ['x509', '-noout', '-text', '-in', join(root, 'archiv.cert.pem')], { encoding: 'utf8' })).toMatch(/CA:FALSE/)
  const door = openDoor(config, { book: s.book, clients: s.clients, peers: { request: (r: Request) => s.book.request(r), moved() {} } as unknown as Archive['peers'] }, secure)
  await door.listen()
  try {
    const who = await new Promise<string>((done, no) => get(`https://localhost:${port}/api/who`, { ca: secure.cert }, (r) => r.on('data', (d) => done(String(d)))).on('error', no))
    expect(JSON.parse(who)).toEqual({ id: s.book.is().id, version: VERSION, leads: true })
    const plain = await new Promise<string>((done, no) => connect(port, 'localhost', function (this: import('node:net').Socket) { this.write(`GET /api/check HTTP/1.1\r\nhost: x\r\nx-contacts-version: ${VERSION}\r\n\r\n`) }).on('data', (d) => done(String(d))).on('error', no))
    expect(plain).toMatch(/^HTTP\/1\.1 401/)
  } finally {
    door.close()
  }
  expect(addressesHere({ port, network: false }, true)).toEqual([`https://localhost:${port}`, `http://localhost:${port}`])
  expect(addressesHere({ port, network: true }, true).filter((a) => !a.includes('localhost')).every((a) => a.startsWith('https://'))).toBe(true)
  expect(addressesHere({ port, network: true }, false)).toEqual([`http://localhost:${port}`])

  const store = fileSessions(join(root, 'archiv.session.json'))
  await enter(store)
  expect(othersMay(join(root, 'archiv.session.json'))).toBe(0)
  expect(readFileSync(join(root, 'archiv.session.json'), 'utf8')).not.toContain(PASSWORD)
  const before = readFileSync(join(root, 'archiv.session.json'), 'utf8')
  // a program that starts again finds it, and it is another one after that
  expect(await s.may(await new Access(fileSessions(join(root, 'archiv.session.json')), URL_).token())).toBe(204)
  expect(readFileSync(join(root, 'archiv.session.json'), 'utf8')).not.toBe(before)
})

test('Windows hat kein openssl: Dasselbe Zertifikat entsteht auch ohne', async () => {
  const name = localName(), from = new Date(), own = selfSigned(name, from), cert = new X509Certificate(own.cert)
  // signed with its own key, for this computer and nothing else
  expect(cert.verify(cert.publicKey)).toBe(true)
  expect(cert.ca).toBe(false)
  expect([cert.checkHost('localhost'), cert.checkHost(name), cert.checkIP('127.0.0.1'), cert.checkIP('::1'), cert.checkHost('example.com')]).toEqual(['localhost', name, '127.0.0.1', '::1', undefined])
  expect(Math.round((Date.parse(cert.validTo) - Date.parse(cert.validFrom)) / 86_400_000)).toBe(800)
  expect(Math.abs(Date.parse(cert.validFrom) - from.getTime())).toBeLessThan(1000)
  expect(new X509Certificate(selfSigned(name).cert).serialNumber).not.toBe(cert.serialNumber)
  // in 2050 the year is written with four digits
  expect(new X509Certificate(selfSigned(name, new Date('2049-06-01T00:00:00Z')).cert).validTo).toMatch(/ 2051 GMT$/)

  // openssl reads the same in it as in the one it makes itself
  const file = join(root, 'archiv.yaml'), mine = join(root, 'ohne.cert.pem')
  certificateOf(file, { ...DEFAULTS, id: 'x', folder: root, password: '' })
  writeFileSync(mine, own.cert)
  const textOf = (path: string) => execFileSync('openssl', ['x509', '-noout', '-text', '-in', path], { encoding: 'utf8' }).replaceAll('\r', ''), texts = [textOf(mine), textOf(join(root, 'archiv.cert.pem'))]
  const read = (text: string) => text.slice(text.indexOf('X509v3 extensions')).replace(/Signature (Algorithm|Value)[^]*$/, '').replace(/(\s|^)([0-9A-F]{2}:){19}[0-9A-F]{2}(?=\s)/g, ' key')
  expect(read(texts[0])).toBe(read(texts[1]))
  for (const what of ['Issuer', 'Subject', 'Signature Algorithm', 'Public Key Algorithm', 'ASN1 OID']) {
    const line = (text: string) => text.split('\n').find((l) => l.trim().startsWith(`${what}:`))?.replace(/\s+/g, ' ')
    expect(line(texts[0])).toBe(line(texts[1]))
    expect(line(texts[0])).toBeTruthy()
  }
  expect(execFileSync('openssl', ['verify', '-x509_strict', '-CAfile', mine, mine], { encoding: 'utf8' })).toMatch(/OK/)

  // and a server with it is believed by whoever knows the certificate, under each of its names
  const server = createServer(own, (_, res) => res.end('da')).listen(0)
  try {
    const port = (server.address() as import('node:net').AddressInfo).port
    const ask = (host: string, ca?: string) => new Promise<string>((done) => get({ host: '127.0.0.1', port, servername: host, headers: { host }, ca }, (r) => r.on('data', (d) => done(String(d)))).on('error', (err: NodeJS.ErrnoException) => done(err.code ?? 'error')))
    expect(await ask('localhost', own.cert)).toBe('da')
    expect(await ask(name, own.cert)).toBe('da')
    expect(await ask('example.com', own.cert)).toBe('ERR_TLS_CERT_ALTNAME_INVALID')
    expect(await ask('localhost')).toBe('DEPTH_ZERO_SELF_SIGNED_CERT')
  } finally {
    server.close()
  }
})

test('Adressen: ohne HTTPS nur dieser Computer', () => {
  expect(addressOf('localhost:4748')).toBe('https://localhost:4748')
  expect(addressOf('http://localhost:4748')).toBe('http://localhost:4748')
  expect(addressOf('http://192.168.1.20:4748')).toBeUndefined()
  expect(addressOf('http://localhost.boese.example')).toBeUndefined()
  expect(addressOf('macbook.local:4748/')).toBe('https://macbook.local:4748')
  expect(addressesOf('https://localhost:4748')).toEqual(['https://localhost:4748', 'http://localhost:4748'])
  expect(addressesOf('https://macbook.local:4748')).toEqual(['https://macbook.local:4748'])
})
