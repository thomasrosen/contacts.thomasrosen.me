import { createHash } from 'node:crypto'
import { expect, test } from '@playwright/test'
import * as Y from 'yjs'
import { addProp, createThing, displayName, getThing, setVal, val } from '@/model/ops'
import { KIND } from '@/model/schema'
import { runMigrations } from '@/model/migrations'
import { decodeUpdates } from '@/model/updates'
import { newName } from './app'
import { account, api, CARDDAV_PASSWORD, device, PASSWORD, token, tokenOf } from './server'

const newId = () => crypto.randomUUID()
const basic = (user: string, password: string) => ({ authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}` })

test.describe('Ohne Sitzung', () => {
  for (const key of ['', 'falsch', PASSWORD])
    for (const path of ['/backup', '/backups', '/backups/1', '/storage', '/usage', '/geo', '/media', '/photos/11111111-2222-4333-8444-555555555555'])
      test(`gibt es nichts: ${path} (${key === PASSWORD ? 'das Passwort als Schlüssel' : key || 'leer'})`, async ({ request }) => {
        expect((await request.get(api(path, key))).status()).toBe(401)
        expect((await request.put(api(path, key), { data: 'x' })).status()).toBe(401)
      })

  test('gibt es auch die anderen Wege nicht', async ({ request }) => {
    for (const path of ['/api/check', '/api/geo/search?q=Bonn', '/api/place-link', '/api/snapchat-photo?user=x']) expect((await request.get(path)).status(), path).toBe(401)
    // the password opens a session and nothing else: in an address or a header it is worth nothing
    expect((await request.get(`/api/check?key=${PASSWORD}`)).status()).toBe(401)
    expect((await request.get('/api/check', { headers: { 'x-access-key': PASSWORD } })).status()).toBe(401)
    expect((await request.get(`/api/check?key=${token()}`)).status()).toBe(204)
  })

  test('und den Schlüssel für Claude ändert nur der Super-Admin', async ({ request }) => {
    const at = (key: string) => `/api/ai/key?key=${key}`, mail = `${newName()}@example.org`.toLowerCase()
    expect((await request.get(at(''))).status()).toBe(401)
    expect((await request.post(at(''), { data: { key: '' } })).status()).toBe(401)
    await account(newId(), 'Ben', mail)
    const ben = await tokenOf(mail)
    expect(await (await request.get(at(ben))).json()).toEqual({ set: false, may: false })
    expect((await request.post(at(ben), { data: { key: '' } })).status()).toBe(403)
    expect(await (await request.get(at(token()))).json()).toEqual({ set: false, may: true })
    expect((await request.post(at(token()), { data: { key: 'falsch' } })).status()).toBe(422)
  })

  test('kommt kein Gerät an das Adressbuch', async () => {
    const answer = await fetch(new URL(api('', 'falsch'), 'http://localhost:4747'), { headers: { upgrade: 'websocket' } }).catch(() => null)
    expect(answer?.status ?? 401).toBe(401)
    const socket = new WebSocket(`ws://localhost:4747${api('', 'falsch')}`)
    expect(await new Promise((done) => ((socket.onopen = () => done('offen')), (socket.onerror = () => done('abgelehnt'))))).toBe('abgelehnt')
  })
})

test.describe('Das Adressbuch auf dem Server', () => {
  test('behält, was ein Gerät geschrieben hat, auch in der Sicherung', async ({ request }) => {
    const family = newName()
    const a = await device()
    const id = createThing(a.doc, 'test', KIND.person, [{ key: 'givenName', value: 'Anna' }, { key: 'familyName', value: family }])
    await a.close()

    const b = await device()
    expect(displayName(getThing(b.doc, id))).toBe(`Anna ${family}`)
    await b.close()

    const file = await request.get(api('/backup'))
    const copy = new Y.Doc()
    for (const u of decodeUpdates(new Uint8Array(await file.body()))) Y.applyUpdate(copy, u)
    await runMigrations(copy)
    expect(displayName(getThing(copy, id))).toBe(`Anna ${family}`)
  })

  test('sagt den anderen Geräten sofort, wenn ein Foto dazukommt', async ({ request }) => {
    const id = newId(), socket = new WebSocket(`ws://localhost:4747${api('')}`)
    const heard = new Promise((done) => (socket.onmessage = ({ data }) => typeof data === 'string' && data.includes(id) && done('gehört')))
    await new Promise((done) => (socket.onopen = done))
    await request.post(api(`/media/${id}`), { data: { by: 'test', name: 'a.pdf', mime: 'application/pdf', size: 1, hash: id, props: {}, links: [] } })
    expect(await Promise.race([heard, new Promise((done) => setTimeout(() => done('nichts'), 5000))])).toBe('gehört')
    socket.close()
  })

  test('hebt Bilder auf und nimmt keine anderen Dateien', async ({ request }) => {
    const id = newId()
    const data = Buffer.from('kein echtes Bild')
    expect((await request.put(api(`/photos/${id}`), { data, headers: { 'content-type': 'text/html' } })).status()).toBe(415)
    expect((await request.get(api(`/photos/${id}`))).status()).toBe(404)
    expect((await request.put(api(`/photos/${id}`), { data, headers: { 'content-type': 'image/webp' } })).status()).toBe(204)
    expect(await (await request.get(api(`/photos/${id}`))).body()).toEqual(data)
  })

  test('nimmt auch leere Dateien an, aber keine, von der nur der Inhalt fehlt', async ({ request }) => {
    const send = async (size: number) => {
      const id = newId()
      expect((await request.post(api(`/media/${id}`), { data: { by: 'test', at: Date.now(), name: 'Text.md', mime: 'text/markdown', size, hash: id, props: {}, links: [] } })).ok()).toBe(true)
      return [id, await request.put(api(`/media/${id}/file`), { data: Buffer.alloc(0) })] as const
    }
    const [id, empty] = await send(0)
    expect(empty.status()).toBe(200)
    expect((await empty.json()).entry.ready).toBe(true)
    expect((await (await request.get(api(`/media/${id}/original`))).body()).length).toBe(0)
    expect((await send(5))[1].status()).toBe(411)
  })

  test('nimmt keine Datei an, die unterwegs eine andere wurde: das Gerät löscht seine danach', async ({ request }) => {
    const id = newId(), data = Buffer.from(newName()), hash = createHash('sha256').update(data).digest('hex')
    await request.post(api(`/media/${id}`), { data: { by: 'test', at: Date.now(), name: 'Ton.mp3', mime: 'audio/mpeg', size: data.length, hash, props: {}, links: [] } })
    const send = (body: Buffer) => request.put(api(`/media/${id}/file`), { data: body })
    expect((await send(Buffer.from(newName()))).status()).toBe(409)
    expect((await request.get(api(`/media/${id}/original`))).status()).toBe(404)
    expect((await (await send(data)).json()).entry.ready).toBe(true)
  })
})

test.describe('Das iPhone', () => {
  /** Someone with an account: its e-mail address and password are what they sign in with. */
  async function someone() {
    const d = await device()
    const family = newName(), mail = `${family.toLowerCase()}@example.org`
    const id = createThing(d.doc, 'test', KIND.person, [{ key: 'givenName', value: 'Anna' }, { key: 'familyName', value: family }])
    addProp(d.doc, 'test', getThing(d.doc, id)!, 'email', { value: mail })
    await d.close()
    await account(id, `Anna ${family}`, mail)
    return { id, family, auth: basic(mail, PASSWORD), mail }
  }

  test('braucht E-Mail und Passwort', async ({ request }) => {
    const { mail, auth } = await someone()
    for (const path of ['/dav/', '/caldav/principal/']) {
      const ask = (headers = {}) => request.fetch(path, { method: 'PROPFIND', headers: { depth: '0', ...headers } })
      expect((await ask()).status(), path).toBe(401)
      // not the one all iPhones shared before there were accounts, and not somebody without an account
      expect((await ask(basic(mail, CARDDAV_PASSWORD))).status(), path).toBe(401)
      expect((await ask(basic('fremd@example.org', PASSWORD))).status(), path).toBe(401)
      expect((await ask(auth)).status(), path).toBe(207)
    }
  })

  test('findet den Weg zu Kontakten und Kalender', async ({ request }) => {
    for (const [from, to] of [['/.well-known/carddav', '/dav/'], ['/.well-known/caldav', '/caldav/principal/']]) {
      const answer = await request.get(from, { maxRedirects: 0 })
      expect(answer.status()).toBe(301)
      expect(new URL(answer.headers().location).pathname).toBe(to)
    }
  })

  test('bekommt einen Kontakt und schickt eine Änderung zurück', async ({ request }) => {
    const { id, family, auth } = await someone()
    const url = `/dav/books/kontakte/${id}.vcf`
    const got = await request.get(url, { headers: auth })
    expect(got.status()).toBe(200)
    const card = await got.text()
    expect(card).toContain(`N:${family};Anna;`)

    // meanwhile something else is changed in the app
    const d = await device()
    setVal(d.doc, 'test', getThing(d.doc, id)!, 'familyName', `${family}-Neu`)
    await d.close()
    const sent = await request.put(url, { headers: { ...auth, 'if-match': got.headers().etag, 'content-type': 'text/vcard' }, data: card.replace(/END:VCARD/, 'TEL;type=CELL:+49 151 1234\r\nEND:VCARD') })
    expect(sent.ok()).toBe(true)

    const after = await device()
    expect(val(getThing(after.doc, id), 'tel')).toBe('+49 151 1234')
    expect(val(getThing(after.doc, id), 'familyName')).toBe(`${family}-Neu`)
    await after.close()
  })

  test('hat neben den Terminen eine Liste für die Erinnerungen-App', async ({ request }) => {
    const { auth } = await someone()
    const lists = await (await request.fetch('/caldav/kalender/', { method: 'PROPFIND', headers: { ...auth, depth: '1' } })).text()
    expect(lists).toMatch(/\/caldav\/kalender\/termine\/[\s\S]*VEVENT[\s\S]*\/caldav\/kalender\/tasks\/[\s\S]*VTODO/)

    // entered on the iPhone
    const id = newId(), url = `/caldav/kalender/tasks/${id}.ics`
    const file = (lines: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VTODO', `UID:${id}`, ...lines, 'END:VTODO', 'END:VCALENDAR', ''].join('\r\n')
    const made = await request.put(url, { headers: { ...auth, 'if-none-match': '*', 'content-type': 'text/calendar' }, data: file(['SUMMARY:Blumen gießen', 'PRIORITY:1']) })
    expect(made.status()).toBe(201)
    expect((await request.get(`/caldav/kalender/termine/${id}.ics`, { headers: auth })).status()).toBe(404)
    const got = await request.get(url, { headers: auth })
    expect(await got.text()).toMatch(/SUMMARY:Blumen gießen[\s\S]*PRIORITY:1/)

    // meanwhile renamed in the app, ticked off on the iPhone
    const d = await device()
    expect(val(getThing(d.doc, id), 'title')).toBe('Blumen gießen')
    setVal(d.doc, 'test', getThing(d.doc, id)!, 'title', 'Garten gießen')
    await d.close()
    const list = () => request.fetch('/caldav/kalender/tasks/', { method: 'REPORT', headers: auth, data: `<d:sync-collection xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:sync-token/><d:prop><d:getetag/><c:calendar-data/></d:prop></d:sync-collection>` })
    expect(await (await list()).text()).toContain('Garten gießen')
    const sent = await request.put(url, { headers: { ...auth, 'if-match': got.headers().etag, 'content-type': 'text/calendar' }, data: file(['SUMMARY:Blumen gießen', 'PRIORITY:1', 'STATUS:COMPLETED', 'COMPLETED:20261222T170000Z']) })
    expect(sent.status()).toBe(204)
    const after = await device()
    expect(val(getThing(after.doc, id), 'title')).toBe('Garten gießen')
    expect(val(getThing(after.doc, id), 'done')).toBe('2026-12-22T17:00:00.000Z')
    await after.close()

    // deleting there is ignored, as for contacts
    expect((await request.delete(url, { headers: auth })).status()).toBe(204)
    expect((await request.get(url, { headers: auth })).status()).toBe(200)
  })
})
