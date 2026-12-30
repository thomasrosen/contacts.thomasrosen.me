import { SAYS_IN_URL } from '@/version'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join, parse, sep } from 'node:path'
import * as encoding from 'lib0/encoding'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as Y from 'yjs'
import { openArchive, type Archive, type Status } from '@/archive/archive'
import { asksToSort, claim, DEFAULTS, hashed, isPassword, isTooMuch, readMark, stateOf, writeMark, type Config } from '@/archive/config'
import { cloudUrl, fileSessions } from '@/archive/sessions'
import { openDoor } from '@/archive/web'
import { dropPatch, spare } from '@/model/copies'
import type { Media } from '@/model/media'
import { Access, signIn } from '@/model/session'
import { ROOM } from '@/model/room'
import { AddressBook } from '@/server/book'
import { type Client } from '@/server/bookHost'
import type { ServerInfo, Used } from '@/server/homes'
import { passwordOf } from '@/server/password'
import { USUAL } from '@/api/permissions'
import { addProp } from '@/model/ops'
import { ME, newBook, person, thing } from './book'
import { memory, tokenAt } from './library'

/*
 * An archive and a cloud, both on this computer: the cloud is the same server in memory, reached over
 * HTTP as the real one, the archive has a folder of its own. Never the real cloud, only made-up files.
 */

const PASSWORD = 'geheim', PORT = 4800 + (Number(process.env.VITEST_POOL_ID ?? 0) % 50)
vi.setConfig({ testTimeout: 30_000 })
let root = '', end: (() => unknown)[] = []
beforeEach(() => void (root = mkdtempSync(join(tmpdir(), 'archiv-'))))
afterEach(async () => {
  for (const f of end.reverse()) await f()
  end = []
  rmSync(root, { recursive: true, force: true })
})

async function cloud() {
  const kept = memory(), clients = new Set<Client>()
  const book = new AddressBook({ name: 'test', sql: kept.sql, leads: true, kind: 'relay', transaction: (f) => f(), databaseBytes: () => 0, limits: { database: 1, files: 1 }, files: kept.store, cut: async () => new Uint8Array(), clients: () => clients, later: () => {}, wakeAt: { get: async () => 1, set: async () => {} }, ipOf: () => '', password: passwordOf(PASSWORD) })
  await book.start()
  const log: string[] = []
  const request = async (r: Request) => (log.push(`${r.method} ${new URL(r.url).pathname}`), book.request(r))
  const door = openDoor({ ...DEFAULTS, id: 'cloud', folder: '', port: PORT, password: hashed(PASSWORD) }, { book, clients, peers: { request, moved() {} } as unknown as Archive['peers'] })
  await door.listen()
  end.push(door.close)
  const ask = async (path: string, init?: RequestInit) => book.request(new Request(`https://x${path}`, init))
  const put = async (id: string, name: string, data: string, more: object = {}) => {
    await ask(`/media/${id}`, { method: 'POST', body: JSON.stringify({ by: 'anna', at: Date.UTC(2025, 2, 4), name, mime: 'application/octet-stream', size: data.length, hash: createHash('sha256').update(data).digest('hex'), props: {}, links: [], ...more }) })
    await ask(`/media/${id}/file`, { method: 'PUT', body: data, headers: { 'content-length': String(data.length) } })
  }
  const all = async () => ((await (await ask('/media?since=0')).json()) as { entries: Media[] }).entries
  return { book, kept, ask, put, all, log, one: async (name: string) => (await all()).find((m) => m.name === name) }
}
type Cloud = Awaited<ReturnType<typeof cloud>>

const disk = () => join(root, 'disk')
/** Long enough ago that nobody is still writing it. */
function file(path: string, data: string) {
  const at = join(disk(), path)
  mkdirSync(dirname(at), { recursive: true })
  writeFileSync(at, data)
  const then = Date.now() / 1000 - 100
  utimesSync(at, then, then)
}
/** Everything in the folder but what belongs to the server. */
const lying = () => (readdirSync(disk(), { recursive: true, withFileTypes: true }) as { name: string; parentPath: string; isFile(): boolean }[]).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(disk().length + 1).split(sep).join('/')).filter((p) => !p.startsWith('.contacts')).sort()

async function archive(more: Partial<Config> = {}) {
  mkdirSync(disk(), { recursive: true })
  const config: Config = { ...DEFAULTS, id: claim(disk()), folder: disk(), password: '', cloud: { url: `http://localhost:${PORT}`, deleteOriginals: false }, ...more }
  const now = { status: undefined as Status | undefined }, sessions = fileSessions(join(root, 'archiv.session.json'))
  if (config.database === 'cloud' && !(await sessions.get(cloudUrl(config)))) expect(await signIn(sessions, cloudUrl(config), PASSWORD, { name: 'Test', kind: 'archive' })).toMatchObject({ server: { kind: 'relay' } })
  const a = await openArchive(config, (url) => new Access(sessions, url), (s) => (now.status = s))
  end.push(() => a.stop())
  return { ...a, config, scan: () => (a.folder.soon(0), a.folder.scan()) }
}
const deleting = { cloud: { url: `http://localhost:${PORT}`, deleteOriginals: true } }
const until = (f: () => unknown, timeout = 12_000) => expect.poll(f, { timeout, interval: 50 })
const settled = (a: Awaited<ReturnType<typeof archive>>) =>
  until(() => {
    const s = a.status()
    return s.known && s.cloud?.loaded !== false && !s.reading.left && !s.waiting && !s.loading.left
  }).toBe(true)
const homes = async (c: Cloud, name: string) => {
  const m = await c.one(name)
  return m && [m.ready, !!m.away, m.homes?.length ?? 0]
}

/** Where something without a date of its own goes that is added now. */
const month = () => ((m) => `${m.slice(0, 4)}/${m}`)(new Date().toISOString().slice(0, 7))

test('Was im Ordner liegt, bekommt einen Eintrag; das Original geht nie in die Cloud', async () => {
  const c = await cloud()
  file('eins.bin', 'eins')
  file('Urlaub/Tag 1/zwei.bin', 'zwei')
  file('Kopie/noch mal eins.bin', 'eins')
  file('brief.txt', 'Lieber Ben')
  file('.DS_Store', 'x')
  file('Bilder.photoslibrary/drin.bin', 'y')
  const a = await archive()
  await settled(a)
  expect((await c.all()).map((m) => m.name).sort()).toEqual(['brief.txt', 'eins.bin', 'zwei.bin'].sort().map((n) => (n === 'eins.bin' ? expect.stringMatching(/eins\.bin$/) : n)))
  expect(await homes(c, 'zwei.bin')).toEqual([true, true, 1])
  expect((await c.one('brief.txt'))!.props.written).toBe(true)
  // sorted without anybody having to ask for it, what is not read stays, and no original was sent
  await until(lying).toEqual(['.DS_Store', ...['brief.txt', 'eins.bin', 'noch mal eins.bin', 'zwei.bin'].map((n) => `${month()}/${n}`), 'Bilder.photoslibrary/drin.bin'])
  expect([...c.kept.files.keys()]).toEqual([])
  // the archive itself gives it
  const { id } = (await c.one('zwei.bin'))!
  expect(await (await a.peers.request(new Request(`https://x/media/${id}/original`))).text()).toBe('zwei')
})

test('Was im Ordner auftaucht, kommt nur in den eigenen Bereich, solange nichts anderes eingestellt ist', async () => {
  const c = await cloud()
  file('eins.bin', 'eins')
  const a = await archive({ as: 'anna' })
  await settled(a)
  expect((await c.one('eins.bin'))!.props.areas).toEqual(['own-anna'])
})

test('Für den Ordner lassen sich Bereiche einstellen, auch mehrere', async () => {
  const c = await cloud()
  file('eins.bin', 'eins')
  const a = await archive({ as: 'anna', areas: ['fam', 'chor'] })
  await settled(a)
  expect((await c.one('eins.bin'))!.props.areas).toEqual(['fam', 'chor'])
})

test('Verschoben und umbenannt bleibt es dieselbe Datei, auch wenn niemand zusah; gelöscht wird gemeldet, der Eintrag bleibt', async () => {
  const c = await cloud()
  for (const n of ['a', 'b', 'c']) file(`${n}.bin`, `Datei ${n}`)
  const a = await archive()
  await settled(a)
  const before = (await c.all()).map((m) => m.id).sort(), { id } = (await c.one('a.bin'))!, at = (n: string) => join(disk(), month(), n)
  await until(lying).toEqual(['a.bin', 'b.bin', 'c.bin'].map((n) => `${month()}/${n}`))
  mkdirSync(join(disk(), 'Neu/Tief'), { recursive: true })
  renameSync(at('a.bin'), join(disk(), 'Neu/Tief/anders.bin'))
  // it goes back, with its new name
  await until(() => a.whereIs(id)).toBe(at('anders.bin'))
  // while it was off, and copied, so that not even the time is the same
  a.stop()
  file('Neu/b2.bin', 'Datei b')
  unlinkSync(at('b.bin'))
  unlinkSync(at('c.bin'))
  const again = await archive()
  await settled(again)
  await until(() => again.status().lost).toBe(1)
  await until(() => homes(c, 'c.bin')).toEqual([true, true, 0])
  expect(await homes(c, 'b.bin')).toEqual([true, true, 1])
  expect((await c.all()).map((m) => m.id).sort()).toEqual(before)
  // it turns up again
  file('wieder da.bin', 'Datei c')
  await until(() => homes(c, 'c.bin')).toEqual([true, true, 1])
  expect((await c.all()).map((m) => m.id).sort()).toEqual(before)
})

test('Der Mac holt sich, was nur die Cloud hat, und prüft es; danach wissen es alle', async () => {
  const c = await cloud()
  await c.put('foto001', 'Strand/böse:name.bin', 'vom Handy', { props: { dates: [{ id: 'd', label: 'Aufgenommen', value: '2023-07-02T10:00' }] } })
  await c.put('foto002', 'kaputt.bin', 'heil')
  // something happened to it in the cloud
  c.kept.files.set('foto002', new TextEncoder().encode('hei1'))
  file('schon da.bin', 'liegt hier')
  await c.put('foto003', 'schon da.bin', 'liegt hier')
  const a = await archive()
  await until(() => homes(c, 'Strand/böse:name.bin')).toEqual([true, false, 1])
  await until(() => homes(c, 'schon da.bin')).toEqual([true, false, 1])
  await until(lying).toEqual(['2023/2023-07/Strand_böse_name.bin', '2025/2025-03/schon da.bin'])
  expect(readFileSync(join(disk(), '2023/2023-07/Strand_böse_name.bin'), 'utf8')).toBe('vom Handy')
  // what was here already is not loaded, what is broken is not kept and never counts
  expect(c.log.some((l) => l === 'GET /media/foto003/original')).toBe(false)
  await until(() => a.status().loading.failed).toBe(1)
  expect(await homes(c, 'kaputt.bin')).toEqual([true, false, 0])
  expect(c.book.library.homes.archived()).toMatchObject({ all: 3, missing: 1, away: 0 })
  // deleted by hand: it comes again
  unlinkSync(join(disk(), '2025/2025-03/schon da.bin'))
  await until(() => lying().includes('2025/2025-03/schon da.bin')).toBe(true)
  // thrown away for good in the app: the archive keeps the file, and doesn't take it for a new one
  c.book.library.forget('foto001')
  await until(async () => a.book.library.entry('foto001')?.purged).toBe(true)
  await a.scan()
  expect(lying()).toContain('2023/2023-07/Strand_böse_name.bin')
  expect((await c.all()).filter((m) => !m.purged)).toHaveLength(2)
})

/** Every folder but those of the server. */
const folders = () => (readdirSync(disk(), { recursive: true, withFileTypes: true }) as { name: string; parentPath: string; isDirectory(): boolean }[]).filter((e) => e.isDirectory()).map((e) => join(e.parentPath, e.name).slice(disk().length + 1).split(sep).join('/')).filter((p) => !p.startsWith('.contacts')).sort()
const taken = (value: string) => ({ props: { dates: [{ id: 'd', label: 'Aufgenommen', value }] } })

test('Alles liegt nach Datum, auch neu Hineingelegtes und nach einer Änderung; leere Ordner gehen, nichts geht verloren', async () => {
  vi.stubEnv('CONTACTS_QUIET', '300')
  end.push(() => vi.unstubAllEnvs())
  const c = await cloud()
  await c.put('foto001', 'Strand.jpg', 'eins', taken('2023-07-02T10:00'))
  await c.put('foto002', 'Strand.jpg', 'zwei', taken('2023-07-09T10:00'))
  await c.put('foto003', 'alt.jpg', 'drei', taken('1987'))
  file('Urlaub/Tag 1/Strand.jpg', 'eins')
  file('Urlaub/Tag 1/Strand.xmp', 'Sterne')
  file('Urlaub/Tag 1/.DS_Store', 'x')
  file('Urlaub/Tag 2/Strand.jpg', 'zwei')
  file('Kopie/Strand.jpg', 'zwei')
  file('alt.jpg', 'drei')
  file('Lied.logicx/Spur.bin', 'Ton')
  file('Versteckt/.geheim', 'x')
  mkdirSync(join(disk(), 'Leer/Leer'), { recursive: true })
  const a = await archive()
  await settled(a)
  await until(folders).toEqual(['1987', '2023', '2023/2023-07', 'Lied.logicx', 'Versteckt'])
  expect(lying().filter((p) => !p.endsWith('.xmp'))).toEqual(['1987/alt.jpg', '2023/2023-07/Strand 2.jpg', '2023/2023-07/Strand 3.jpg', '2023/2023-07/Strand.jpg', 'Lied.logicx/Spur.bin', 'Versteckt/.geheim'])
  const read = (path: string) => readFileSync(join(disk(), path), 'utf8')
  expect(lying().filter((p) => p.startsWith('2023') && p.endsWith('.jpg')).map(read).sort()).toEqual(['eins', 'zwei', 'zwei'])
  // what belongs to a photo went with it
  const one = (await a.whereIs('foto001'))!
  expect(readFileSync(one.replace(/jpg$/, 'xmp'), 'utf8')).toBe('Sterne')
  // another date
  await c.ask('/media/foto003', { method: 'PATCH', body: JSON.stringify({ by: 'anna', at: Date.now(), ...taken('1990-05-01') }) })
  await until(() => a.whereIs('foto003')).toBe(join(disk(), '1990/1990-05/alt.jpg'))
  await until(folders).not.toContain('1987')
  // somebody puts something into it
  file('Neu/Tief/fünf.bin', 'fünf')
  await until(lying).toContain(`${month()}/fünf.bin`)
  await until(folders).not.toContain('Neu')
  await settled(a)
  expect(a.status()).toMatchObject({ lost: 0, stuck: 0, faults: [] })
  expect((await c.all()).map((m) => m.name).sort()).toEqual(['Spur.bin', 'Strand.jpg', 'Strand.jpg', 'alt.jpg', 'fünf.bin'])
  expect(await (await a.peers.request(new Request('https://x/media/foto002/original'))).text()).toBe('zwei')
})

test('Gleiche Namen im selben Monat: beim Herunterladen überschreibt keine Datei eine andere', async () => {
  const c = await cloud(), all = Array.from({ length: 12 }, (_, n) => `Inhalt ${n + 10}`)
  for (const [n, data] of all.entries()) await c.put(`foto0${n + 10}`, 'Bild.jpg', data, taken('2023-07-02'))
  await archive()
  await until(() => lying().map((p) => readFileSync(join(disk(), p), 'utf8')).sort()).toEqual(all)
})

test('Vor dem Sortieren wird gefragt, wenn schon etwas im Ordner liegt', () => {
  mkdirSync(disk())
  file('.DS_Store', 'x')
  claim(disk())
  expect(asksToSort(disk())).toBe(false)
  file('Urlaub/1.jpg', 'x')
  expect(asksToSort(disk())).toBe(true)
  writeMark(disk(), { ...readMark(disk())!, sorted: true })
  expect(asksToSort(disk())).toBe(false)
  expect([isTooMuch(disk()), isTooMuch(homedir()), isTooMuch(parse(homedir()).root)]).toEqual([false, true, true])
})

test('Ohne die Festplatte, mit einer falschen oder ohne Datenbank passiert nichts', async () => {
  const c = await cloud()
  // Windows moves no folder with open files in it: there a link to it stands for the disk
  if (process.platform === 'win32') {
    mkdirSync(join(root, 'platte'))
    symlinkSync(join(root, 'platte'), disk(), 'junction')
  }
  file('a.bin', 'a')
  const a = await archive(), { config } = a
  await settled(a)
  // pulled out while it runs; an empty folder in its place
  renameSync(disk(), join(root, 'weg'))
  expect(stateOf(config)).toBe('no-folder')
  await a.scan()
  mkdirSync(disk())
  expect(stateOf(config)).toBe('wrong-folder')
  await a.scan()
  claim(disk())
  expect(stateOf(config)).toBe('wrong-folder')
  await a.scan()
  expect(await homes(c, 'a.bin')).toEqual([true, true, 1])
  expect(a.status()).toMatchObject({ lost: 0, waiting: 0 })
  a.stop()
  rmSync(disk(), { recursive: true })
  renameSync(join(root, 'weg'), disk())
  expect(stateOf(config)).toBe('ok')
  for (const f of readdirSync(join(disk(), '.contacts'))) if (f.startsWith('archiv.db')) unlinkSync(join(disk(), '.contacts', f))
  expect(stateOf(config)).toBe('no-database')
})

test('Die Cloud löscht ein Original nur, wenn es eingeschaltet ist und das Archiv es gerade ganz gelesen hat', async () => {
  const c = await cloud()
  await c.put('foto001', 'a.bin', 'Inhalt')
  await c.put('foto002', 'b.bin', 'nur hier')
  const sha = (s: string) => createHash('sha256').update(s).digest('hex'), json = (body: object) => ({ method: 'POST', body: JSON.stringify(body) })
  const free = async (server: Cloud, files: object[], as = 'mac') => ((await (await server.ask('/media/free', json({ server: as, files }))).json()) as { freed: string[] }).freed
  await c.ask('/media/servers', json({ id: 'mac', name: 'Mac', kind: 'archive' }))
  await c.ask('/media/held', json({ server: 'mac', files: [{ id: 'foto001', hash: sha('Inhalt'), size: 6 }] }))
  const right = { id: 'foto001', sha256: sha('Inhalt'), size: 6 }
  // it is not set to that, as nobody is by default
  expect(await free(c, [right])).toEqual([])
  end.pop()!()
  const on = await cloud()
  await on.put('foto001', 'a.bin', 'Inhalt')
  await on.put('foto002', 'b.bin', 'nur hier')
  for (const [id, kind] of [['mac', 'archive'], ['handy', 'device']]) await on.ask('/media/servers', json({ id, name: id, kind, frees: true }))
  // nobody said that it has it; then: another checksum, another size, not an archive, one that is not known
  expect(await free(on, [right])).toEqual([])
  await on.ask('/media/held', json({ server: 'mac', files: [{ id: 'foto001', hash: sha('Inhalt'), size: 6 }, { id: 'foto002', hash: sha('falsch'), size: 8 }] }))
  expect(await free(on, [{ ...right, sha256: sha('anders') }, { ...right, size: 7 }, { id: 'foto002', sha256: sha('nur hier'), size: 8 }])).toEqual([])
  expect((await on.ask('/media/free', json({ server: 'handy', files: [right] }))).status).toBe(403)
  expect((await on.ask('/media/free', json({ server: 'fremd', files: [right] }))).status).toBe(403)
  expect(on.kept.files.size).toBe(2)
  // not found there any more
  await on.ask('/media/gone', json({ server: 'mac', ids: ['foto001'] }))
  expect(await free(on, [right])).toEqual([])
  await on.ask('/media/held', json({ server: 'mac', files: [{ id: 'foto001', hash: sha('Inhalt'), size: 6 }] }))
  expect(await free(on, [right])).toEqual(['foto001'])
  expect([...on.kept.files.keys()]).toEqual(['foto002'])
  expect(await homes(on, 'a.bin')).toEqual([true, true, 1])
})

test('Das eigene Passwort steht nirgends, und ohne kommt niemand herein', async () => {
  const stored = hashed('auf')
  expect(stored).not.toContain('auf')
  expect([isPassword('auf', stored), isPassword('zu', stored), isPassword('', stored), isPassword('auf', '')]).toEqual([true, false, false, false])
  await cloud()
  const at = `http://localhost:${PORT}`, media = `/parties/address-book/${ROOM}/media?${SAYS_IN_URL}`
  expect((await fetch(at + media)).status).toBe(401)
  expect((await fetch(`${at + media}&key=falsch`)).status).toBe(401)
  // the password is said once, for a session: in an address it opens nothing
  expect((await fetch(`${at + media}&key=${PASSWORD}`)).status).toBe(401)
  const token = await tokenAt((path, init) => fetch(at + path, init), PASSWORD)
  expect((await fetch(`${at + media}&key=${token}`)).status).toBe(200)
  // another website in the same browser
  expect((await fetch(`${at + media}&key=${token}`, { headers: { origin: 'https://boese.example' } })).status).toBe(403)
  for (const path of ['/dav/', '/mcp', '/oauth/token']) expect((await fetch(`${at}${path}?key=${token}`)).status).toBe(404)
  expect(existsSync(disk())).toBe(false)
})

test('Nur auf diesem Computer: ohne Cloud, und zurück bleibt jedes Adressbuch, wie es war', async () => {
  const c = await cloud()
  file('eins.bin', 'eins')
  const first = await archive()
  await settled(first)
  first.stop()
  const sent = JSON.stringify(await c.all())
  const local = await archive({ database: 'local' })
  await settled(local)
  expect(local.status().cloud).toBeUndefined()
  const all = async (a: typeof local) => ((await (await a.peers.request(new Request('https://x/media?since=0'))).json()) as { entries: Media[] }).entries
  // what was here before is here, too
  expect((await all(local)).map((m) => m.name)).toEqual(['eins.bin'])
  file('zwei.bin', 'zwei')
  await until(async () => (await all(local)).map((m) => m.name).sort()).toEqual(['eins.bin', 'zwei.bin'])
  const { id } = (await all(local)).find((m) => m.name === 'zwei.bin')!
  expect(await (await local.peers.request(new Request(`https://x/media/${id}/original`))).text()).toBe('zwei')
  expect((await local.peers.request(new Request('https://x/backups'))).status).toBe(200)
  local.stop()
  expect(JSON.stringify(await c.all())).toBe(sent)
  // once more: nothing is asked for twice
  const again = await archive({ database: 'local' })
  await settled(again)
  expect(await all(again)).toHaveLength(2)
  again.stop()
  const back = await archive()
  await settled(back)
  await until(async () => (await c.all()).map((m) => m.name).sort()).toEqual(['eins.bin', 'zwei.bin'])
})

test('Ein neues Adressbuch, das es nur hier gibt, ist gleich bereit', async () => {
  const a = await archive({ database: 'local', cloud: { url: 'http://localhost:1', deleteOriginals: false } })
  await settled(a)
  const res = await a.peers.request(new Request('https://x/media?since=0'))
  expect(((await res.json()) as { entries: unknown[] }).entries).toEqual([])
  expect(a.status()).toMatchObject({ known: true })
})

test('Ohne Cloud gibt es Abos und KI-Verbindung hier, mit Cloud nicht', async () => {
  await cloud()
  const at = `http://localhost:${PORT + 60}`, open = async (more: Partial<Config>) => {
    const a = await archive({ port: PORT + 60, password: hashed('hier'), ...more })
    await settled(a)
    const door = openDoor(a.config, a)
    await door.listen()
    return { a, end: () => (door.close(), a.stop()) }
  }
  const status = async (path: string, init?: RequestInit) => (await fetch(at + path, { redirect: 'manual', ...init })).status
  const basic = (password: string) => ({ authorization: `Basic ${btoa(`anna@example.org:${password}`)}` })
  // what the app may see stays closed to pages from elsewhere
  const evil = { headers: { origin: 'https://example.org' } }
  const local = await open({ database: 'local' })
  const doc = await newBook()
  person(doc, 'Anna Becker')
  addProp(doc, ME, thing(doc, 'anna'), 'email', { label: '', value: 'anna@example.org' })
  // only a browser may make keys
  for (const g of ['window', 'document']) vi.stubGlobal(g, {})
  const { createApiKey } = await import('@/model/apiKeysEdit')
  vi.unstubAllGlobals()
  const { secret } = await createApiKey(doc, 'anna', { title: 'Test', note: '', permissions: USUAL, expiresAt: Date.now() + 1e9 })
  const update = encoding.createEncoder()
  for (const n of [0, 2]) encoding.writeVarUint(update, n)
  encoding.writeVarUint8Array(update, Y.encodeStateAsUpdate(doc))
  local.a.book.message({ state: null, setState() {}, send() {}, close() {} }, encoding.toUint8Array(update))
  const mcp = (key: string) => status('/mcp', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })
  expect(await mcp('falsch')).toBe(401)
  expect(await mcp(secret)).toBe(200)
  for (const path of ['/dav/principal/', '/caldav/principal/']) {
    expect(await status(path, { method: 'PROPFIND' })).toBe(401)
    expect(await status(path, { method: 'PROPFIND', headers: basic('falsch') })).toBe(401)
    expect(await status(path, { method: 'PROPFIND', headers: basic('hier') })).toBe(207)
    expect(await status(path, evil)).toBe(403)
  }
  expect(await status('/.well-known/caldav')).toBe(301)
  expect(await status('/mcp', { ...evil, method: 'POST' })).toBe(403)
  const profile = await (await fetch(`${at}/api/profil/kalender.mobileconfig?user=anna@example.org`)).text()
  expect(profile).toContain(`<integer>${PORT + 60}</integer>`)
  expect(profile).toContain('UseSSL</key><false/>')
  local.end()
  // without a password of its own nobody gets in, and not everybody
  const none = await open({ database: 'local', password: '' })
  expect(await status('/dav/principal/', { method: 'PROPFIND', headers: basic('') })).toBe(401)
  none.end()
  const withCloud = await open({})
  for (const path of ['/dav/principal/', '/caldav/principal/', '/mcp', '/.well-known/caldav', '/api/profil/kalender.mobileconfig']) expect(await status(path)).toBe(404)
  withCloud.end()
})

test('Ohne die Einstellung löscht die Cloud nichts, und aus ist sie sofort wieder', async () => {
  vi.stubEnv('CONTACTS_FREE_EVERY', '200')
  end.push(() => vi.unstubAllEnvs())
  const c = await cloud(), json = (body: object) => ({ method: 'POST', body: JSON.stringify(body) })
  await c.put('foto001', '1.bin', 'Inhalt 1')
  const a = await archive()
  await until(async () => (await c.one('1.bin'))!.homes?.length).toBe(1)
  await new Promise((r) => setTimeout(r, 1000))
  expect(c.kept.files.size).toBe(1)
  expect(c.log.some((l) => /free/.test(l))).toBe(false)
  // anything but a plain yes is a no
  a.stop()
  await archive({ cloud: { ...deleting.cloud, deleteOriginals: 'false' as unknown as boolean } })
  await new Promise((r) => setTimeout(r, 1000))
  expect(c.kept.files.size).toBe(1)
  const sent = { server: 'mac', files: [{ id: 'foto001', hash: (await c.one('1.bin'))!.hash, sha256: (await c.one('1.bin'))!.hash, size: 8 }] }
  await c.ask('/media/servers', json({ id: 'mac', name: 'Mac', kind: 'archive', frees: true }))
  await c.ask('/media/held', json(sent))
  await c.ask('/media/servers', json({ id: 'mac', name: 'Mac', kind: 'archive' }))
  expect(await (await c.ask('/media/free', json(sent))).json()).toEqual({ freed: [] })
  expect(c.kept.files.size).toBe(1)
})

test('Jeder Server sagt, was wie viel Speicher braucht', async () => {
  const c = await cloud(), used = async () => ((await (await c.ask('/storage')).json()) as { used: Used }).used
  await c.put('foto001', '1.bin', 'Inhalt 1')
  expect((await used()).originals).toBe(8)
  file('Urlaub/2.bin', 'nur auf der Platte')
  const a = await archive()
  await settled(a)
  await until(async () => (await c.one('2.bin'))?.away).toBe(true)
  // what only the archive has takes no room in the cloud
  expect((await used()).originals).toBe(8)
  a.peers.greet()
  const told = async () => ((await (await c.ask('/media/servers')).json()) as ServerInfo[])[0].used
  await until(async () => (await told())?.originals).toBe(26)
  expect((await told())!.free).toBeGreaterThan(0)
  expect((await told())!.data).toBeGreaterThan(0)
})

test('Eine Cloud, die löscht: erst wenn das Original auf der Platte liegt', async () => {
  vi.stubEnv('CONTACTS_FREE_EVERY', '300')
  end.push(() => vi.unstubAllEnvs())
  const c = await cloud()
  for (const n of [1, 2, 3]) await c.put(`foto00${n}`, `${n}.bin`, `Inhalt ${n}`)
  const a = await archive(deleting)
  await until(() => c.kept.files.size).toBe(0)
  expect((await c.all()).every((m) => m.ready && m.away && m.homes!.length === 1)).toBe(true)
  expect(lying().map((p) => readFileSync(join(disk(), p), 'utf8')).sort()).toEqual(['Inhalt 1', 'Inhalt 2', 'Inhalt 3'])
  a.stop()
  // the next one comes while the disk is away
  await c.put('foto004', '4.bin', 'Inhalt 4')
  const b = await archive(deleting)
  await until(() => lying().length).toBe(4)
  await until(() => c.kept.files.size).toBe(0)
  expect(b.status().lost).toBe(0)
})

test('Nur Videos: Fotos und Videos ohne kleine Version behält die Cloud', async () => {
  vi.stubEnv('CONTACTS_FREE_EVERY', '200')
  end.push(() => vi.unstubAllEnvs())
  const c = await cloud(), video = { mime: 'video/mp4', props: { video: { seconds: 5 } } }
  const small = async (id: string) => {
    await c.ask(`/media/${id}/parts/1?of=stream&run=r1`, { method: 'PUT', body: 'klein', headers: { 'content-length': '5' } })
    await c.ask(`/media/${id}/parts?of=stream&run=r1`, { method: 'POST' })
  }
  await c.put('foto001', '1.bin', 'Foto')
  await c.put('film001', 'fertig.mp4', 'Film eins', video)
  await c.put('film002', 'offen.mp4', 'Film zwei', video)
  // good enough to be watched as it is: there is no small one
  await c.put('film003', 'gleich.mp4', 'Film drei', { mime: 'video/mp4', props: { video: { seconds: 5, stream: 0 } } })
  // it is said to have one, but there is none
  await c.put('film004', 'verloren.mp4', 'Film vier', { mime: 'video/mp4', props: { video: { seconds: 5, stream: 5 } } })
  for (const id of ['film001', 'film002', 'film003', 'film004']) for (const px of [64, 400, 1600]) await c.ask(`/media/${id}/preview/${px}?w=10&h=10`, { method: 'PUT', body: 'x', headers: { 'content-type': 'image/webp', 'content-length': '1' } })
  await small('film001')
  const originals = () => [...c.kept.files.keys()].filter((k) => !k.includes('/')).sort()
  const a = await archive({ cloud: { ...deleting.cloud, deleteOriginals: 'videos' } })
  await until(originals).toEqual(['film002', 'film003', 'film004', 'foto001'])
  expect(((await (await c.ask('/media/servers')).json()) as ServerInfo[])[0].frees).toBe('videos')
  // it is still watched there, and lies on the disk
  expect(await (await c.ask('/media/film001/stream')).text()).toBe('klein')
  expect(await homes(c, 'fertig.mp4')).toEqual([true, true, 1])
  expect(readFileSync((await a.whereIs('film001'))!, 'utf8')).toBe('Film eins')
  // whoever says it has read them does not get the others
  const sha = (s: string) => createHash('sha256').update(s).digest('hex'), files = [['foto001', 'Foto'], ['film002', 'Film zwei'], ['film003', 'Film drei'], ['film004', 'Film vier']].map(([id, text]) => ({ id, sha256: sha(text), size: text.length }))
  expect(await (await c.ask('/media/free', { method: 'POST', body: JSON.stringify({ server: a.config.id, files }) })).json()).toEqual({ freed: [] })
  await small('film002')
  await until(originals).toEqual(['film003', 'film004', 'foto001'])
})

test('Über 256 MB: gelöscht wird erst, wenn die ganze Datei verglichen ist', async () => {
  vi.stubEnv('CONTACTS_FREE_EVERY', '300')
  end.push(() => vi.unstubAllEnvs())
  const c = await cloud(), size = 257 * 1024 * 1024, half = 8 * 1024 * 1024
  /** Only its middle says which one it is. */
  const big = (mark: string) => {
    const data = Buffer.alloc(size)
    data.write(mark, size / 2)
    return data
  }
  const sha = (...parts: Buffer[]) => parts.reduce((h, p) => h.update(p), createHash('sha256')).digest('hex'), ends = `${size}-${sha(big('').subarray(0, half), big('').subarray(size - half))}`
  const add = (id: string, props = {}) => c.ask(`/media/${id}`, { method: 'POST', body: JSON.stringify({ by: 'anna', at: Date.UTC(2025, 2, 4), name: `${id}.bin`, mime: 'application/octet-stream', size, hash: ends, props, links: [] }) })
  const send = async (id: string, data: Buffer) => {
    for (let n = 1; (n - 1) * 100e6 < size; n++) {
      const part = data.subarray((n - 1) * 100e6, n * 100e6)
      await c.ask(`/media/${id}/parts/${n}`, { method: 'PUT', body: new Uint8Array(part), headers: { 'content-length': String(part.length) } })
    }
    await c.ask(`/media/${id}/parts`, { method: 'POST' })
  }
  // one that came before the checksum of the whole file was kept, and two that differ only in the middle
  await add('gross01')
  await send('gross01', big('eins'))
  const a = await archive(deleting)
  await until(async () => !!(await c.one('gross01.bin'))?.away, 60_000).toBe(true)
  expect((await c.one('gross01.bin'))!.props.sum).toBe(sha(big('eins')))
  expect(c.kept.files.has('gross01')).toBe(false)
  expect(statSync((await a.whereIs('gross01'))!).size).toBe(size)
  await add('gross02', { sum: sha(big('zwei')) })
  // what arrives is another file than it was said to be: the archive does not take it, so the cloud keeps it
  await send('gross02', big('drei'))
  expect((await c.all()).length).toBe(2)
  await new Promise((r) => setTimeout(r, 6000))
  expect(c.kept.files.has('gross02')).toBe(true)
  expect((await c.one('gross02.bin'))!.homes ?? []).toEqual([])
  expect(await a.whereIs('gross02')).toBeFalsy()
}, 120_000)

test('Was auf der Platte kaputtging, löscht die Cloud nicht', async () => {
  const c = await cloud()
  await c.put('foto001', '1.bin', 'Inhalt 1')
  await c.put('foto002', '2.bin', 'Inhalt 2')
  const first = await archive()
  await until(() => lying().length).toBe(2)
  await until(async () => (await c.all()).every((m) => m.homes?.length === 1)).toBe(true)
  first.stop()
  expect(c.kept.files.size).toBe(2)
  // same length, same time: nobody notices without reading it again
  const at = join(disk(), lying().find((p) => p.endsWith('1.bin'))!), { mtimeMs } = statSync(at)
  writeFileSync(at, 'Inhalt X')
  utimesSync(at, mtimeMs / 1000, mtimeMs / 1000)
  vi.stubEnv('CONTACTS_FREE_EVERY', '300')
  end.push(() => vi.unstubAllEnvs())
  await archive(deleting)
  await until(() => c.kept.files.has('foto002')).toBe(false)
  await new Promise((r) => setTimeout(r, 1500))
  expect(c.kept.files.has('foto001')).toBe(true)
  expect(!!(await c.one('1.bin'))!.away).toBe(false)
})

/** A bucket that speaks the way of S3, on this computer. */
async function bucket() {
  const kept = new Map<string, Buffer>(), seen: IncomingMessage['headers'][] = []
  const server = createServer(async (q, r) => {
    const parts: Buffer[] = []
    for await (const p of q) parts.push(p as Buffer)
    const body = Buffer.concat(parts), at = q.url!, there = kept.get(at)
    seen.push(q.headers)
    if (createHash('sha256').update(body).digest('hex') !== q.headers['x-amz-content-sha256']) return r.writeHead(400).end()
    if (q.method === 'PUT') return void (kept.set(at, body), r.end())
    if (q.method === 'DELETE') return void (kept.delete(at), r.writeHead(204).end())
    if (!there) return r.writeHead(404).end()
    const [, from, to] = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '') ?? []
    if (from === undefined) return r.writeHead(200, { 'content-length': there.length }).end(there)
    const part = there.subarray(Number(from), to ? Number(to) + 1 : undefined)
    r.writeHead(206, { 'content-length': part.length, 'content-range': `bytes ${from}-${Number(from) + part.length - 1}/${there.length}` }).end(part)
  })
  await new Promise<void>((done) => server.listen(0, done))
  end.push(() => (server.closeAllConnections(), server.close()))
  return { kept, seen, r2: { account: '', bucket: 'fotos', key: 'k', secret: 's', endpoint: `http://localhost:${(server.address() as AddressInfo).port}` } }
}

test.each(['folder', 'r2'] as const)('Als Cloud: nimmt Originale an und löscht nur eigene, die ein Archiv gerade gelesen hat (%s)', async (files) => {
  const s3 = await bucket(), as = { database: 'local', kind: 'relay', files, r2: s3.r2 } as const
  file('schon da.bin', 'gehört mir')
  s3.kept.set('/fotos/fremd', Buffer.from('fremd'))
  const a = await archive(as)
  const ask = (path: string, init?: RequestInit) => a.peers.request(new Request(`https://x${path}`, init)), sent = (method: string, x: object) => ({ method, body: JSON.stringify(x), headers: { 'content-type': 'application/json' } }), post = (path: string, x: object) => ask(path, sent('POST', x))
  const sum = (data: string) => createHash('sha256').update(data).digest('hex')
  for (const n of [1, 2]) {
    const data = `Inhalt ${n}`
    await post(`/media/foto00${n}`, { by: 'anna', at: Date.UTC(2025, 2, 4), name: `${n}.bin`, mime: 'application/octet-stream', size: data.length, hash: sum(data), props: {}, links: [] })
    expect((await ask(`/media/foto00${n}/file`, { method: 'PUT', body: data, headers: { 'content-length': String(data.length) } })).ok).toBe(true)
  }
  const own = () => (files === 'r2' ? [...s3.kept.keys()].filter((k) => k !== '/fotos/fremd') : (readdirSync(join(disk(), '.contacts'), { recursive: true }) as string[]).filter((p) => /originals.*foto/.test(p)))
  expect(own()).toHaveLength(2)
  expect(lying()).toEqual(['schon da.bin'])
  expect(await (await ask('/media/foto001/original')).text()).toBe('Inhalt 1')
  expect(await (await ask('/media/foto001/original', { headers: { range: 'bytes=2-4' } })).text()).toBe('hal')
  // an archive that has both, but read only one of them right
  await post('/media/servers', { id: 'platte', name: 'Platte', kind: 'archive', frees: true })
  await post('/media/held', { server: 'platte', files: [1, 2].map((n) => ({ id: `foto00${n}`, hash: sum(`Inhalt ${n}`), size: 8 })) })
  for (const n of [1, 2]) await ask(`/media/foto00${n}`, sent('PATCH', { by: 'anna', at: Date.now(), preview: 'none' }))
  expect(((await (await ask('/media/freeable?server=platte')).json()) as string[]).sort()).toEqual(['foto001', 'foto002'])
  const { freed } = (await (await post('/media/free', { server: 'platte', files: [{ id: 'foto001', sha256: sum('Inhalt 1'), size: 8 }, { id: 'foto002', sha256: sum('kaputt'), size: 8 }] })).json()) as { freed: string[] }
  expect(freed).toEqual(['foto001'])
  expect(own()).toHaveLength(1)
  expect(s3.kept.has('/fotos/fremd')).toBe(true)
  expect(lying()).toEqual(['schon da.bin'])
  a.stop()
  // an archive again: what it took is in the folder like everything else, or stays readable in the bucket
  const b = await archive({ ...as, kind: 'archive', files: 'folder' })
  if (files === 'folder') await until(() => lying().map((p) => readFileSync(join(disk(), p), 'utf8')).sort()).toEqual(['Inhalt 2', 'gehört mir'])
  expect(await (await b.peers.request(new Request('https://x/media/foto002/original'))).text()).toBe('Inhalt 2')
})

test('Mit einer anderen Cloud beginnt die Datenbank neu, die alte bleibt liegen', async () => {
  const c = await cloud()
  file('eins.bin', 'eins')
  const a = await archive()
  await settled(a)
  a.stop()
  // the same one under another name; as an IP address it would depend on the computer which one localhost is
  const other = await archive({ cloud: { url: `http://LOCALHOST:${PORT}`, deleteOriginals: false } })
  await settled(other)
  expect(readdirSync(join(disk(), '.contacts')).filter((n) => /^archiv\.\d{14}\.db$/.test(n))).toHaveLength(1)
  expect(await c.all()).toHaveLength(1)
})

test('Eine Grenze für den Speicherplatz: dann holt das Archiv nichts mehr, und es sagt, wie viel frei ist', async () => {
  const c = await cloud()
  await c.put('foto001', '1.bin', 'x'.repeat(3_000_000))
  const a = await archive({ maxStorage: '2 MB' })
  await until(() => a.status().over).toBe(true)
  expect(lying()).toEqual([])
  expect(a.book.used()).toMatchObject({ most: 2_000_000, originals: 0 })
  a.stop()
  const b = await archive({ maxStorage: '0,1 GB' })
  await until(() => lying().length).toBe(1)
  expect(b.status().over).toBe(false)
  await until(() => b.book.used().free! < 97_000_000).toBe(true)
})

test('Dieselbe Datei mehrmals ist ein Eintrag mit mehreren Originalen; gelöscht kommt eines zur Seite, das letzte nie', async () => {
  const c = await cloud()
  file('Vertrag Wohnung.bin', 'gleich')
  file('IMG_1234.bin', 'gleich')
  file('anders.bin', 'anders')
  const a = await archive()
  await settled(a)
  const same = async () => (await c.all()).filter((m) => m.size === 6 && m.name !== 'anders.bin')
  await until(async () => (await same()).map((m) => [m.name, ...(m.props.copies ?? []).map((x) => x.name)].sort().join())).toEqual(['IMG_1234.bin,Vertrag Wohnung.bin'])
  const [m] = await same()
  expect(m.props.copies![0].on).toBe(a.config.id)
  // the app says which one says least, and lets it go
  const out = spare(m)!
  expect(out.name).toBe('IMG_1234.bin')
  await c.ask(`/media/${m.id}`, { method: 'PATCH', body: JSON.stringify(dropPatch(m, out.id, 'anna', Date.now())) })
  await until(lying).toEqual([`${month()}/Vertrag Wohnung.bin`, `${month()}/anders.bin`])
  expect(readFileSync(join(disk(), '.contacts/deleted/IMG_1234.bin'), 'utf8')).toBe('gleich')
  await until(async () => (await same()).map((x) => [x.name, x.props.copies, x.homes?.length])).toEqual([['Vertrag Wohnung.bin', undefined, 1]])
  const [left] = await same()
  expect(dropPatch(left, '', 'anna', 1)).toBeUndefined()
  // whatever an entry says, the only file stays
  await c.ask(`/media/${m.id}`, { method: 'PATCH', body: JSON.stringify({ by: 'anna', props: { copies: [{ id: 'x1', name: 'Vertrag Wohnung.bin', at: 1, by: '', on: a.config.id, gone: { by: 'anna', at: 1 } }] } }) })
  await a.scan()
  expect(lying()).toHaveLength(2)
})
