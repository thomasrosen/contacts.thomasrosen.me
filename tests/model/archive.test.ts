import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { openArchive, type Archive, type Status } from '@/archive/archive'
import { claim, DEFAULTS, hashed, isPassword, stateOf, type Config } from '@/archive/config'
import { cloudUrl, fileSessions } from '@/archive/sessions'
import { openDoor } from '@/archive/web'
import type { Media } from '@/model/media'
import { Access, signIn } from '@/model/session'
import { ROOM } from '@/model/room'
import { AddressBook, type Client } from '@/server/book'
import type { ServerInfo, Used } from '@/server/homes'
import { passwordOf } from '@/server/password'
import { memory } from './library'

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
const lying = () => (readdirSync(disk(), { recursive: true, withFileTypes: true }) as { name: string; parentPath: string; isFile(): boolean }[]).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(disk().length + 1)).filter((p) => !p.startsWith('.contacts')).sort()

async function archive(more: Partial<Config> = {}) {
  mkdirSync(disk(), { recursive: true })
  const config: Config = { ...DEFAULTS, id: claim(disk()), folder: disk(), password: '', cloud: { url: `http://localhost:${PORT}`, deleteOriginals: false }, ...more }
  const now = { status: undefined as Status | undefined }, sessions = fileSessions(join(root, 'archiv.session.json'))
  if (config.database === 'cloud' && !(await sessions.get(cloudUrl(config)))) expect(await signIn(sessions, cloudUrl(config), PASSWORD, { name: 'Test', kind: 'archive' })).toMatchObject({ server: { kind: 'relay' } })
  const a = await openArchive(config, new Access(sessions, cloudUrl(config)), (s) => (now.status = s))
  end.push(() => a.stop())
  return { ...a, config, scan: () => (a.folder.soon(0), a.folder.scan()) }
}
const deleting = { cloud: { url: `http://localhost:${PORT}`, deleteOriginals: true } }
const until = (f: () => unknown) => expect.poll(f, { timeout: 12_000, interval: 50 })
const settled = (a: Awaited<ReturnType<typeof archive>>) =>
  until(() => {
    const s = a.status()
    return s.known && s.cloud?.loaded !== false && !s.reading.left && !s.waiting && !s.loading.left
  }).toBe(true)
const homes = async (c: Cloud, name: string) => {
  const m = await c.one(name)
  return m && [m.ready, !!m.away, m.homes?.length ?? 0]
}

test('Was im Ordner liegt, bekommt einen Eintrag; das Original bleibt dort und geht nie in die Cloud', async () => {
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
  // nothing was moved, and no original was sent
  expect(lying()).toEqual(['.DS_Store', 'Bilder.photoslibrary/drin.bin', 'Kopie/noch mal eins.bin', 'Urlaub/Tag 1/zwei.bin', 'brief.txt', 'eins.bin'])
  expect([...c.kept.files.keys()]).toEqual([])
  // the archive itself gives it
  const { id } = (await c.one('zwei.bin'))!
  expect(await (await a.peers.request(new Request(`https://x/media/${id}/original`))).text()).toBe('zwei')
})

test('Verschoben und umbenannt bleibt es dieselbe Datei, auch wenn niemand zusah; gelöscht wird gemeldet, der Eintrag bleibt', async () => {
  const c = await cloud()
  for (const n of ['a', 'b', 'c']) file(`${n}.bin`, `Datei ${n}`)
  const a = await archive()
  await settled(a)
  const before = (await c.all()).map((m) => m.id).sort(), { id } = (await c.one('a.bin'))!
  mkdirSync(join(disk(), 'Neu/Tief'), { recursive: true })
  renameSync(join(disk(), 'a.bin'), join(disk(), 'Neu/Tief/anders.bin'))
  await until(() => a.whereIs(id)).toBe(join(disk(), 'Neu/Tief/anders.bin'))
  // while it was off, and copied, so that not even the time is the same
  a.stop()
  file('Neu/b2.bin', 'Datei b')
  unlinkSync(join(disk(), 'b.bin'))
  unlinkSync(join(disk(), 'c.bin'))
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
  expect(lying()).toEqual(['2023/2023-07/Strand_böse_name.bin', 'schon da.bin'])
  expect(readFileSync(join(disk(), '2023/2023-07/Strand_böse_name.bin'), 'utf8')).toBe('vom Handy')
  // what was here already is not loaded, what is broken is not kept and never counts
  expect(c.log.some((l) => l === 'GET /media/foto003/original')).toBe(false)
  await until(() => a.status().loading.failed).toBe(1)
  expect(await homes(c, 'kaputt.bin')).toEqual([true, false, 0])
  expect(c.book.library.homes.archived()).toMatchObject({ all: 3, missing: 1, away: 0 })
  // deleted by hand: it comes again
  unlinkSync(join(disk(), 'schon da.bin'))
  await until(() => lying().includes('2025/2025-03/schon da.bin')).toBe(true)
  // thrown away for good in the app: the archive keeps the file, and doesn't take it for a new one
  c.book.library.forget('foto001')
  await until(async () => a.book.library.entry('foto001')?.purged).toBe(true)
  await a.scan()
  expect(lying()).toContain('2023/2023-07/Strand_böse_name.bin')
  expect((await c.all()).filter((m) => !m.purged)).toHaveLength(2)
})

test('Ohne die Festplatte, mit einer falschen oder ohne Datenbank passiert nichts', async () => {
  const c = await cloud()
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
  const at = `http://localhost:${PORT}`, media = `/parties/address-book/${ROOM}/media`
  expect((await fetch(at + media)).status).toBe(401)
  expect((await fetch(`${at + media}?key=falsch`)).status).toBe(401)
  expect((await fetch(`${at + media}?key=${PASSWORD}`)).status).toBe(200)
  // another website in the same browser
  expect((await fetch(`${at + media}?key=${PASSWORD}`, { headers: { origin: 'https://boese.example' } })).status).toBe(403)
  for (const path of ['/dav/', '/mcp', '/oauth/token']) expect((await fetch(`${at}${path}?key=${PASSWORD}`)).status).toBe(404)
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
