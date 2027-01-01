import * as Y from 'yjs'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Media } from '@/model/media'
import { createThing, displayName, getThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { failed, refused } from '@/model/transfer'
import { piecesOf } from '@/model/longText'
import { seedUpdate, textIn } from '@/model/writtenText'
import { AddressBook } from '@/server/book'
import { type Client } from '@/server/bookHost'
import { fromBase64 } from '@/server/mediaText'
import { pack } from '@/server/pack'
import { Peers } from '@/server/peers'
import { type Transport } from '@/server/peerTypes'
import { compare, VERSION } from '@/version'
import { memory } from './library'
import { deviceOf } from './peers'

/*
 * The server in the browser and the one in the cloud, both in memory: what is changed on one side
 * arrives on the other, and nothing gets lost while they can't reach each other.
 */

const at = (path: string, init?: RequestInit) => new Request(`https://x/parties/address-book/test${path}`, init)
function newBook(kept: ReturnType<typeof memory>, leads: boolean) {
  const clients = new Set<Client>(), wake = { at: 1 as number | null }
  const book = new AddressBook({ name: 'test', sql: kept.sql, leads, transaction: (f) => f(), databaseBytes: () => 0, limits: { database: 1, files: 1 }, files: kept.store, cut: async () => new Uint8Array(), clients: () => clients, later: () => {}, wakeAt: { get: async () => wake.at, set: async () => {} }, ipOf: () => '' })
  return { book, clients, kept }
}
async function cloud() {
  const c = newBook(memory(), true), log: string[] = []
  await c.book.start()
  return { ...c, log, net: { up: true, version: undefined as string | undefined, refuse: (_: string) => 0 }, ask: async (path: string, init?: RequestInit) => c.book.request(at(path, init)) }
}
type Cloud = Awaited<ReturnType<typeof cloud>>

/** The way from the browser to the cloud. */
const way = ({ book, clients, net, log }: Cloud): Transport => {
  const request = async (path: string, init?: RequestInit) => {
    await null
    if (!net.up) throw failed('offline')
    log.push(`${init?.method ?? 'GET'} ${path}`)
    const no = net.refuse(`${init?.method ?? 'GET'} ${path}`)
    if (no) throw refused(no)
    const res = await book.request(at(path, init))
    if (!res.ok) throw refused(res.status)
    return res
  }
  return {
    request,
    put: async (path, body, type) => (await request(path, { method: 'PUT', body: await body.arrayBuffer(), headers: { 'content-type': type, 'content-length': String(body.size) } })).text(),
    open(on) {
      const client: Client = { state: null, setState: (s) => void (client.state = s), send: (m) => queueMicrotask(() => clients.has(client) && on.message(m)) }
      queueMicrotask(() => {
        if (!net.up) return on.close()
        if (net.version) on.version?.(net.version)
        if (net.version && compare(net.version) !== 'fits') return on.close()
        clients.add(client)
        on.open()
        book.connected(client)
      })
      return { send: (m) => queueMicrotask(() => clients.has(client) && book.message(client, m)), close: () => clients.delete(client) && book.disconnected(client) }
    },
    welcome: async () => (net.up ? true : undefined),
  }
}

async function browser(c: Cloud, kept = memory()) {
  const b = newBook(kept, false)
  await b.book.start()
  const peers = new Peers({ sql: kept.sql, transaction: (f) => f(), book: b.book, files: deviceOf(kept), clients: b.clients, transport: () => way(c), online: () => c.net.up, changed: () => {}, progress: () => {}, stays: () => false }, [{ id: 'cloud', name: 'Cloud', url: '', kind: 'relay' }])
  peers.start()
  stop.push(() => peers.stop())
  return { ...b, peers, ask: (path: string, init?: RequestInit) => peers.request(new Request(`https://here${path}`, init)), cut: () => (c.clients.clear(), peers.again()) }
}
const stop: (() => void)[] = []
afterEach(() => stop.splice(0).forEach((f) => f()))

const until = (f: () => unknown, ms = 4000) => expect.poll(f, { timeout: ms, interval: 10 })
const loaded = (b: Awaited<ReturnType<typeof browser>>) => until(() => b.peers.state()[0]).toMatchObject({ loaded: true, synced: true })
const documentOf = async (book: AddressBook) => {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, new Uint8Array(await (await book.request(at('/backup'))).arrayBuffer()))
  return doc
}
/** Somebody changes the address book there. */
function change(c: { book: AddressBook }, f: (doc: Y.Doc) => void) {
  const doc = new Y.Doc(), client: Client = { state: null, setState: () => {}, send: () => {} }
  f(doc)
  const u = Y.encodeStateAsUpdate(doc), e = [0, 2], n = []
  for (let l = u.length; ; l >>>= 7) {
    n.push(l > 127 ? (l & 127) | 128 : l)
    if (l <= 127) break
  }
  c.book.message(client, new Uint8Array([...e, ...n, ...u]))
}
const person = (id: string, name: string) => (doc: Y.Doc) => void createThing(doc, 'test', KIND.person, [{ key: 'givenName', value: name }], id)
const JSON_TYPE = { 'content-type': 'application/json' }
const add = (name: string, mime: string, text: string, more: object = {}) => ({ method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ by: 'anna', at: 5, name, mime, size: text.length, hash: `h-${name}`, props: {}, links: [], ...more }) })
const entries = async (s: { ask: (p: string) => Promise<Response> }) => ((await (await s.ask('/media?since=0')).json()) as { entries: Media[] }).entries
const patch = (body: object) => ({ method: 'PATCH', headers: JSON_TYPE, body: JSON.stringify(body) })
const put = (body: string | Uint8Array<ArrayBuffer>, type = 'application/octet-stream') => ({ method: 'PUT', body, headers: { 'content-type': type, 'content-length': String(body.length) } })
const written = async (s: { ask: (p: string) => Promise<Response> }, id: string) => {
  const { text } = (await (await s.ask(`/media/${id}/text`)).json()) as { text: { state: string } }
  return textIn(fromBase64(text.state))
}

let c: Cloud
beforeEach(async () => {
  c = await cloud()
})

test('Ein neuer Browser bekommt alles aus der Cloud, und dort ändert sich davon nichts', async () => {
  change(c, person('anna', 'Anna'))
  await c.ask('/media/media01', add('karte.bin', 'application/octet-stream', 'hallo'))
  await c.ask('/media/media01/file', put('hallo'))
  await c.ask('/media/media02', add('brief.md', 'text/markdown', 'Lieber Ben', { text: 'Lieber Ben' }))
  await c.ask('/geo/city%7CK', put(JSON.stringify({ key: 'city|K', v: 1, at: 5 })))
  await c.ask('/usage', { method: 'POST', body: JSON.stringify({ id: 'b1', who: 'anna', at: 5, views: { media01: 3 } }) })
  const all = () => ['chunks', 'pending', 'media', 'media_links', 'media_text', 'geo', 'usage'].map((t) => JSON.stringify(c.kept.all(`SELECT * FROM ${t}`)))
  const before = all(), files = [...c.kept.files.keys()]
  const b = await browser(c)
  await loaded(b)
  expect(displayName(getThing(await documentOf(b.book), 'anna'))).toBe('Anna')
  expect((await entries(b)).map((m) => [m.id, m.name, m.ready])).toEqual([['media01', 'karte.bin', true], ['media02', 'brief.md', true]])
  expect(await written(b, 'media02')).toBe('Lieber Ben')
  expect(((await (await b.ask('/geo?since=0')).json()) as { entries: object[] }).entries).toHaveLength(1)
  expect(((await (await b.ask('/usage?since=0')).json()) as { rows: unknown[] }).rows).toEqual([['media01', 'anna', 3, 0, 5]])
  // the file comes when somebody wants it, once
  expect(b.kept.files.size).toBe(0)
  for (let i = 0; i < 2; i++) expect(await (await b.ask('/media/media01/original')).text()).toBe('hallo')
  expect(c.log.filter((x) => x.endsWith('/media01/original'))).toHaveLength(1)
  expect(c.log.filter((x) => !x.startsWith('GET'))).toEqual([])
  expect(all()).toEqual(before)
  expect([...c.kept.files.keys()]).toEqual(files)
})

test('Läuft dort eine Version, die nicht passt, bleibt alles hier liegen und kommt nach dem Update an', async () => {
  const b = await browser(c)
  await loaded(b)
  c.net.version = '99.0.0'
  b.cut()
  await until(() => b.peers.state()[0]).toMatchObject({ connected: false, version: '99.0.0' })
  change(b, person('ben', 'Ben'))
  await b.ask('/media/neu0001', add('neu.bin', 'application/octet-stream', 'datei'))
  await b.ask('/media/neu0001/file', put('datei'))
  expect(b.peers.state()[0]).toMatchObject({ connected: false, rejected: false, files: [{ id: 'neu0001' }] })
  expect(await entries(c)).toEqual([])
  c.net.version = VERSION
  b.peers.wake()
  await until(() => b.peers.state()[0], 8000).toMatchObject({ synced: true, version: VERSION, files: [], changes: [] })
  expect(displayName(getThing(await documentOf(c.book), 'ben'))).toBe('Ben')
  expect(await (await c.ask('/media/neu0001/original')).text()).toBe('datei')
})
test('Was ohne Netz geändert wird, kommt später an, in beide Richtungen, auch nach einem Neustart', async () => {
  const b = await browser(c)
  await loaded(b)
  await c.ask('/media/alt0001', add('alt.bin', 'application/octet-stream', 'x'))
  await until(async () => (await entries(b)).length).toBe(1)
  c.net.up = false
  b.cut()
  change(b, person('ben', 'Ben'))
  change(c, person('carl', 'Carl'))
  await b.ask('/media/neu0001', add('neu.bin', 'application/octet-stream', 'datei'))
  await b.ask('/media/neu0001/file', put('datei'))
  await b.ask('/media/neu0001', patch({ by: 'anna', props: { title: 'Neu' } }))
  await b.ask('/media/neu0002', add('text.md', 'text/markdown', '', { text: 'eins' }))
  await b.ask('/media/alt0001', patch({ by: 'anna', props: { title: 'Von hier' } }))
  await c.ask('/media/alt0001', patch({ by: 'ben', props: { place: 'Von dort' } }))
  await b.ask('/photos/foto001', put('bild', 'image/webp'))
  expect(b.peers.state()[0]).toMatchObject({ connected: false, files: [{ id: 'neu0001', stage: 'waiting' }] })
  // the page is closed and opened again
  b.peers.stop()
  c.net.up = true
  const again = await browser(c, b.kept)
  await until(() => again.peers.state()[0]).toMatchObject({ synced: true, files: [], changes: [] })
  for (const book of [c.book, again.book]) {
    const doc = await documentOf(book)
    expect(['ben', 'carl'].map((id) => displayName(getThing(doc, id)))).toEqual(['Ben', 'Carl'])
  }
  const there = await entries(c)
  expect(there.find((m) => m.id === 'neu0001')).toMatchObject({ ready: true, props: { title: 'Neu' } })
  expect(there.find((m) => m.id === 'alt0001')!.props).toEqual({ title: 'Von hier', place: 'Von dort' })
  await until(async () => (await entries(again)).find((m) => m.id === 'alt0001')!.props).toEqual({ title: 'Von hier', place: 'Von dort' })
  expect(await written(c, 'neu0002')).toBe('eins')
  expect(await (await c.ask('/media/neu0001/original')).text()).toBe('datei')
  expect(await (await c.ask('/photos/foto001')).text()).toBe('bild')
  // the original is in the cloud now, so this device let go of it, and can still show it
  expect(again.kept.files.has('neu0001')).toBe(false)
  expect(await (await again.ask('/media/neu0001/original')).text()).toBe('datei')
})

test('Eine Datei, die abgelehnt wird, hält andere nicht auf und bleibt auf dem Gerät', async () => {
  const b = await browser(c)
  await loaded(b)
  c.net.refuse = (x) => (x === 'PUT /media/datei01/file' ? 503 : 0)
  for (const id of ['datei01', 'datei02']) {
    await b.ask(`/media/${id}`, add(`${id}.bin`, 'application/octet-stream', 'datei'))
    await b.ask(`/media/${id}/file`, put('datei'))
  }
  await until(async () => (await entries(c)).find((m) => m.id === 'datei02')?.ready).toBe(true)
  await until(() => b.peers.state()[0].files).toMatchObject([{ id: 'datei01', fault: { status: 503 }, tries: 1 }])
  expect(b.kept.files.has('datei01')).toBe(true)
  c.net.refuse = () => 0
  b.peers.wake()
  await until(() => b.peers.state()[0].files).toEqual([])
  expect((await entries(c)).every((m) => m.ready)).toBe(true)
})

test('Dieselbe Datei auf zwei Geräten ohne Netz wird ein Eintrag', async () => {
  const b = await browser(c)
  await loaded(b)
  c.net.up = false
  b.cut()
  const same = { hash: 'gleich' }
  await c.ask('/media/dort001', add('a.bin', 'application/octet-stream', 'x', same))
  await c.ask('/media/dort001/file', put('x'))
  await b.ask('/media/hier001', add('b.bin', 'application/octet-stream', 'x', { ...same, links: [{ id: 'l1', thing: 'anna' }] }))
  await b.ask('/media/hier001/file', put('x'))
  c.net.up = true
  b.peers.wake()
  await until(() => b.peers.state()[0]).toMatchObject({ synced: true, files: [], changes: [] })
  await until(async () => (await entries(b)).filter((m) => !m.purged).map((m) => [m.id, m.links.map((l) => l.thing)])).toEqual([['dort001', ['anna']]])
  expect((await entries(c)).map((m) => m.id)).toEqual(['dort001'])
})

test('Eine Änderung, bei der nicht steht, dass sie JSON ist, kommt ganz an und hält die nächsten nicht auf', async () => {
  const b = await browser(c)
  await loaded(b)
  await b.ask('/media/media01', add('karte.bin', 'application/octet-stream', 'x'))
  for (const title of ['Eins', 'Zwei']) expect((await b.ask('/media/media01', { method: 'PATCH', body: JSON.stringify({ by: 'anna', props: { title } }) })).status).toBe(200)
  await until(async () => (await entries(c))[0]?.props.title).toBe('Zwei')
})

test('Zwei schreiben im selben Text: beides bleibt, und die Verbindung dreht sich nicht im Kreis', async () => {
  await c.ask('/media/text001', add('t.md', 'text/markdown', '', { text: 'Mitte' }))
  const one = await browser(c), two = await browser(c)
  await loaded(one)
  await loaded(two)
  const write = async (s: typeof one, at: number, text: string) => {
    const doc = new Y.Doc(), { text: row } = (await (await s.ask('/media/text001/text')).json()) as { text: { state: string } }
    Y.applyUpdate(doc, fromBase64(row.state))
    const before = Y.encodeStateVector(doc)
    doc.getText('text').insert(at, text)
    await s.ask('/media/text001/text?by=anna', { method: 'POST', body: Y.encodeStateAsUpdate(doc, before) as BodyInit, headers: { 'content-type': 'application/octet-stream' } })
  }
  await Promise.all([write(one, 0, 'Anfang '), write(two, 5, ' Ende')])
  for (const s of [c, one, two]) await until(() => written(s, 'text001')).toBe('Anfang Mitte Ende')
  await new Promise((r) => setTimeout(r, 300))
  const n = c.log.length
  await new Promise((r) => setTimeout(r, 300))
  expect(c.log.length).toBe(n)
})

test('Vorschauen kommen gebündelt und bleiben; gelöscht ist überall gelöscht', async () => {
  const ids = ['bild001', 'bild002']
  for (const id of ids) {
    await c.ask(`/media/${id}`, add(`${id}.jpg`, 'image/jpeg', 'x'))
    for (const px of [64, 400, 1600]) await c.ask(`/media/${id}/preview/${px}?w=3&h=2`, put(`${id} ${px}`, 'image/webp'))
  }
  const b = await browser(c)
  await loaded(b)
  const get = () => b.ask('/media/previews?size=64', { method: 'POST', body: JSON.stringify(ids) }).then((r) => r.arrayBuffer())
  const first = await get(), asked = c.log.length
  const sorted = (x: ArrayBuffer) => new TextDecoder().decode(x).split('').sort().join('')
  expect(sorted(await get())).toBe(sorted(first))
  expect(first.byteLength).toBe(pack(ids.map((id) => ({ id, type: 'image/webp', data: new TextEncoder().encode(`${id} 64`) }))).byteLength)
  expect(c.log.length).toBe(asked)
  await b.ask('/media/bild001', patch({ by: 'anna', deleted: true }))
  await until(async () => !!(await entries(c)).find((m) => m.id === 'bild001')?.deletedAt).toBe(true)
  c.kept.all('UPDATE media SET deleted_at = 1 WHERE id = ?', 'bild001')
  await c.book.daily()
  await until(async () => (await entries(b)).find((m) => m.id === 'bild001')?.purged ?? true).toBe(true)
  await until(() => [...b.kept.files.keys()]).toEqual(['preview/64/bild002'])
})

test('Wird die App geschlossen, während Vorschauen gesendet werden, kommt danach der Rest an', async () => {
  const b = await browser(c)
  await loaded(b)
  await b.ask('/media/bild001', add('bild.png', 'image/png', 'x'))
  await b.ask('/media/bild001/file', put('x', 'image/png'))
  await until(() => b.peers.state()[0]).toMatchObject({ files: [], changes: [] })
  // the last one does not get there any more
  c.net.refuse = (x) => (x.includes('/preview/1600') ? 503 : 0)
  for (const px of [64, 400, 1600]) await b.ask(`/media/bild001/preview/${px}?w=9&h=9`, put(`klein ${px}`, 'image/webp'))
  await until(() => c.log.some((x) => x.includes('/preview/1600'))).toBe(true)
  b.peers.stop()
  c.net.refuse = () => 0
  const later = await browser(c, b.kept)
  await until(() => later.peers.state()[0]).toMatchObject({ synced: true, files: [], changes: [] })
  expect((await entries(c))[0].preview).toBe('ok')
  for (const px of [64, 400, 1600]) expect(await (await c.ask(`/media/bild001/${px}`)).text()).toBe(`klein ${px}`)
})

test('Sehr lange Texte warten nicht als Ganzes in der Schlange und kommen doch ganz an', async () => {
  const b = await browser(c), long = Array.from({ length: 120_000 }, (_, i) => `Zeile ${i} mit “Zeichen”`).join('\n')
  await loaded(b)
  c.net.up = false
  await b.ask('/media/media01', add('lang.md', 'text/markdown', 'x', { text: 'Anfang' }))
  await b.ask('/media/media02', add('gross.json', 'application/json', '{}'))
  await b.ask('/media/media01/text?by=anna', { method: 'POST', body: seedUpdate('media01', long) as Uint8Array<ArrayBuffer>, headers: { 'content-type': 'application/octet-stream' } })
  const parts = piecesOf(long).map((text) => ({ text }))
  await b.ask('/media/media02/text', { method: 'PUT', body: JSON.stringify({ by: 'file', parts }), headers: { 'content-type': 'application/json' } })
  const waiting = b.kept.all('SELECT kind, data FROM outbox') as { kind: string; data: string | Uint8Array | null }[]
  expect(waiting.map((r) => r.kind)).toEqual(expect.arrayContaining(['text', 'parts']))
  for (const r of waiting) expect(r.data?.length ?? 0).toBeLessThan(700_000)
  c.net.up = true
  b.cut()
  await until(async () => (await written(c, 'media01').catch(() => '')).length).toBeGreaterThan(long.length - 1)
  await until(async () => ((await (await c.ask('/media/media02/text')).json()) as { text?: { parts?: { text: string }[] } }).text?.parts?.map((p) => p.text).join('\n') === long).toBe(true)
})
