import { createHash, randomBytes } from 'node:crypto'
import { expect, test, type APIRequestContext } from '@playwright/test'
import * as Y from 'yjs'
import { ALL, USUAL, type Permission } from '@/api/permissions'
import { createThing, getThing, isDeleted } from '@/model/ops'
import { KIND } from '@/model/schema'
import { newName, newPerson, newPhoto } from './app'
import { keysMap } from '@/model/apiKeys'
import { viewAs } from '@/model/areas/rights'
import { MAIN, type Right } from '@/model/areas/scope'
import { account, api, device, PASSWORD, tokenOf, URL as SERVER } from './server'

/* What reaches the address book from outside: the MCP server and signing in to it. */

const sha = (s: string) => createHash('sha256').update(s).digest()
const DAY = 86_400_000
type Any = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * A key as the app makes it, for a new person: with an account, because a key is somebody's own, and only
 * they can make it. `right`: what they may do in the first area; null: they are not in it.
 */
async function newKey({ permissions = USUAL, created = 0, ends = 30, right = 'moderate' as Right | null }: { permissions?: readonly Permission[]; /** days from now */ created?: number; ends?: number; right?: Right | null } = {}) {
  const secret = `contacts_${randomBytes(32).toString('base64url')}`, id = crypto.randomUUID(), family = newName(), mail = `${family.toLowerCase()}@example.org`
  const d = await device()
  const who = createThing(d.doc, 'test', KIND.person, [{ key: 'givenName', value: 'Anna' }, { key: 'familyName', value: family }])
  await d.close()
  await account(who, `Anna ${family}`, mail, right)
  const own = await tokenOf(mail), mine = await device(own)
  const m = new Y.Map<unknown>()
  for (const [k, v] of Object.entries({ title: 'Test', note: '', hash: sha(secret).toString('hex'), hint: secret.slice(-4), permissions: [...permissions], createdAt: Date.now() + created * DAY, createdBy: who, expiresAt: Date.now() + ends * DAY })) m.set(k, v)
  viewAs(mine.doc, { user: who })
  keysMap(mine.doc, who).set(id, m)
  await mine.close()
  const change = async (f: (m: Y.Map<unknown>) => void) => {
    const e = await device(own)
    viewAs(e.doc, { user: who })
    f(keysMap(e.doc, who).get(id)!)
    await e.close()
  }
  return { id, secret, who, family, change, token: own }
}

const ask = (request: APIRequestContext, key: string | undefined, method: string, params: unknown = {}, headers: Record<string, string> = {}) =>
  request.post('/mcp', { data: { jsonrpc: '2.0', id: 1, method, params }, headers: { accept: 'application/json, text/event-stream', ...(key ? { authorization: `Bearer ${key}` } : {}), ...headers } })
async function call(request: APIRequestContext, key: string, name: string, args: unknown = {}): Promise<{ error: boolean; text: string; json: Any }> {
  const res = await ask(request, key, 'tools/call', { name, arguments: args })
  expect(res.status(), await res.text()).toBe(200)
  const { result } = (await res.json()) as Any, text = result.content[0].text as string
  return { error: !!result.isError, text, json: text.startsWith('{') ? JSON.parse(text) : {} }
}

test.describe('MCP: wer hineinkommt', () => {
  test('niemand ohne gültigen Schlüssel, auch nicht mit dem Passwort', async ({ request }) => {
    const none = await ask(request, undefined, 'tools/list')
    expect(none.status()).toBe(401)
    expect(none.headers()['www-authenticate']).toContain(`${SERVER}/.well-known/oauth-protected-resource/mcp`)
    for (const key of ['falsch', PASSWORD, `contacts_${randomBytes(32).toString('base64url')}`]) expect((await ask(request, key, 'tools/list')).status(), key).toBe(401)
    expect((await request.post(`/mcp?key=${PASSWORD}`, { data: {} })).status()).toBe(401)
    expect((await request.get('/mcp')).status()).toBe(401)
  })

  test('nicht mehr mit einem abgelaufenen, abgeschalteten oder zu alten Schlüssel', async ({ request }) => {
    const over = await newKey({ ends: -1 }), old = await newKey({ created: -93, ends: 30 }), k = await newKey()
    expect((await ask(request, over.secret, 'tools/list')).status()).toBe(401)
    expect((await ask(request, old.secret, 'tools/list')).status()).toBe(401)
    expect((await ask(request, k.secret, 'tools/list')).status()).toBe(200)
    await k.change((m) => m.set('revokedAt', Date.now()))
    expect((await ask(request, k.secret, 'tools/list')).status()).toBe(401)
    // switched off is for good
    await k.change((m) => m.delete('revokedAt'))
    expect((await ask(request, k.secret, 'tools/list')).status()).toBe(401)
  })

  test('mit einem Schlüssel nirgends sonst hin', async ({ request }) => {
    const { secret } = await newKey()
    for (const path of ['/backup', '/media', '/api-keys', '/usage']) {
      expect((await request.get(api(path, secret))).status(), path).toBe(401)
      expect((await request.get(api(path, ''), { headers: { authorization: `Bearer ${secret}` } })).status(), path).toBe(401)
    }
    expect((await request.get(api('/api-keys', ''))).status()).toBe(401)
    expect((await ask(request, secret, 'tools/list', {}, { origin: 'https://example.com' })).status()).toBe(403)
  })
})

test.describe('MCP: was damit geht', () => {
  test('eintragen und lesen, unter dem Namen der Person, und jedes Gerät bekommt es', async ({ request }) => {
    const { secret, who, id } = await newKey(), family = newName()
    const made = await call(request, secret, 'create_person', { fields: [{ key: 'givenName', value: 'Ben' }, { key: 'familyName', value: family }] })
    expect(made.error, made.text).toBe(false)
    const d = await device()
    expect(getThing(d.doc, made.json.created.id)?.get('createdBy')).toBe(who)
    // and the other way: what a device changes is there at once
    const cleo = createThing(d.doc, who, KIND.person, [{ key: 'givenName', value: 'Cleo' }, { key: 'familyName', value: family }])
    await d.close()
    expect((await call(request, secret, 'search', { query: family })).text).toContain(cleo)
    // several at once do not get into each other's way
    const all = await Promise.all(Array.from({ length: 5 }, (_, n) => call(request, secret, 'add_fields', { id: cleo, fields: [{ key: 'nickname', value: `Spitzname ${n}` }] })))
    expect(all.filter((x) => x.error)).toEqual([])
    const now = (await call(request, secret, 'get', { id: cleo })).text
    for (let n = 0; n < 5; n++) expect(now).toContain(`Spitzname ${n}`)
    expect((await (await request.get(api('/api-keys'))).json())[id]).toBeGreaterThan(Date.now() - 60_000)
  })

  test('ein Dokument ablegen und als Quelle nennen', async ({ request }) => {
    const { secret, who } = await newKey()
    const file = await call(request, secret, 'add_file', { name: `${newName()}.md`, type: 'text/markdown', text: 'Anna wohnt in Musterstadt.', shows: [{ id: who }] })
    expect(file.error, file.text).toBe(false)
    const fact = await call(request, secret, 'create_fact', { text: `Anna wohnt in Musterstadt ${newName()}`, about: [who], sources: [{ media: file.json.id, words: 'wohnt in Musterstadt' }] })
    expect(fact.error, fact.text).toBe(false)
    expect((await call(request, secret, 'get_media', { id: file.json.id, with: 'text' })).text).toContain('wohnt in Musterstadt')
    const more = await call(request, secret, 'write_text', { id: file.json.id, text: 'Seit 2020.' })
    expect(more.error, more.text).toBe(false)
    expect((await call(request, secret, 'get_media', { id: file.json.id, with: 'text' })).text).toContain('Seit 2020.')
  })

  test('verknüpft, wen ein Text nennt, und findet Fotos, in denen der Name steht', async ({ request }) => {
    const { secret, who, family } = await newKey(), photo = await newPhoto(newName(), [7, 51])
    const made = await call(request, secret, 'add_file', { name: `${newName()}.md`, type: 'text/markdown', text: `Protokoll: Anna ${family} und Oma.` })
    expect(made.json.linked).toMatchObject([{ id: who, words: `Anna ${family}` }])
    expect((await call(request, secret, 'link_text', { id: made.json.id, links: [{ words: 'Oma', ids: [who] }] })).json.linked).toMatchObject([{ id: who, words: 'Oma' }])
    expect((await call(request, secret, 'get_media', { id: made.json.id, with: 'text' })).json.text[0].text).toBe(`Protokoll: @{${who}|Anna ${family}} und @{${who}|Oma}.`)
    expect((await request.put(api(`/media/${photo}/text`), { data: { by: 'ocr-2', parts: [{ text: 'Eingeladen:' }, { text: `Anna ${family}` }] } })).ok()).toBe(true)
    const { mentions } = (await call(request, secret, 'get_mentions', { id: who })).json
    expect(mentions).toMatchObject([{ id: made.json.id }, { id: photo, read: true, text: `Anna ${family}` }])
  })

  test('Notizen an einer Stelle im Text, auch wieder weg', async ({ request }) => {
    const { secret } = await newKey({ permissions: ALL })
    const { id } = (await call(request, secret, 'add_file', { name: `${newName()}.md`, type: 'text/markdown', text: 'Rot oder blau? Rot.' })).json
    const text = async () => (await call(request, secret, 'get_media', { id, with: 'text' })).json.text[0].text as string
    const made = await call(request, secret, 'add_note', { on: id, text: 'Lieber blau', after: 'oder blau?' })
    expect(made.error, made.text).toBe(false)
    expect(await text()).toBe(`Rot oder blau?${made.json.inText} Rot.`)
    expect((await call(request, secret, 'add_note', { on: id, text: 'x', after: 'Rot' })).error).toBe(true)
    await call(request, secret, 'change_note', { id: made.json.id, text: 'Lieber grün' })
    expect((await call(request, secret, 'get_notes', { on: id })).json.notes).toMatchObject([{ id: made.json.id, text: 'Lieber grün' }])
    // the same words again are another one
    const second = await call(request, secret, 'add_file', { name: `${newName()}.md`, type: 'text/markdown', text: newName() }), again = [id, second.json.id]
    const twice = await Promise.all(again.map((on) => call(request, secret, 'add_note', { on, text: 'Ja' })))
    expect(twice[0].json.id).not.toBe(twice[1].json.id)
    await call(request, secret, 'remove_note', { id: twice[0].json.id, confirm: /"confirm": "([^"]+)"/.exec((await call(request, secret, 'remove_note', { id: twice[0].json.id })).text)![1] })
    // mentioned by its id
    await call(request, secret, 'change_note', { id: made.json.id, text: `Siehe @{${id}|oben}` })
    expect((await call(request, secret, 'get_mentions', { id })).json.mentions).toMatchObject([{ id: made.json.id, isNote: true, on: id }])
    await call(request, secret, 'change_note', { id: made.json.id, text: 'Lieber grün' })
    expect((await call(request, secret, 'get_mentions', { id })).json.mentions ?? []).toEqual([])
    // it is no file among the others
    expect((await call(request, secret, 'list_media', {})).text).not.toContain(made.json.id)
    const asked = await call(request, secret, 'remove_note', { id: made.json.id })
    expect(asked.text).toContain('Lieber grün')
    const gone = await call(request, secret, 'remove_note', { id: made.json.id, confirm: /"confirm": "([^"]+)"/.exec(asked.text)![1] })
    expect(gone.error, gone.text).toBe(false)
    expect((await call(request, secret, 'get_notes', { on: id })).json.notes ?? []).toEqual([])
    expect(await text()).toBe('Rot oder blau? Rot.')
  })

  test('ein Label vergeben, danach suchen und es wieder wegnehmen', async ({ request }) => {
    const { secret } = await newKey(), options = await call(request, secret, 'get_options')
    const label = (name: string) => options.json.labels.find((l: Any) => l.name === name)
    const diary = label('Tagebuch')
    // without areas it would be only for whoever added it: the other key below is somebody else's
    const file = await call(request, secret, 'add_file', { name: `${newName()}.md`, type: 'text/markdown', text: 'Liebes Tagebuch', labels: [diary.id], ai: 'Claude', areas: [MAIN] })
    expect(file.json.labels, file.text).toEqual([{ id: diary.id, name: 'Tagebuch', by: 'Claude' }])
    expect(file.json.areas).toEqual([MAIN])
    expect((await call(request, secret, 'list_media', { label: diary.id })).text).toContain(file.json.id)
    // only for photos
    expect((await call(request, secret, 'change_media', { id: file.json.id, labels: [label('Nacht').id] })).error).toBe(true)
    // taking it off is asked about first
    const may = await newKey({ permissions: ALL }), off = { id: file.json.id, what: diary.id }
    const asked = await call(request, may.secret, 'remove_from_media', off)
    expect(asked.text).toContain('label "Tagebuch"')
    const done = await call(request, may.secret, 'remove_from_media', { ...off, confirm: /"confirm": "([^"]+)"/.exec(asked.text)![1] })
    expect(done.error, done.text).toBe(false)
    expect(done.json.id).toBe(file.json.id)
    expect(done.json.labels ?? []).toEqual([])
  })

  test('eine Aufnahme mit Transkript, Sprechenden und der KI, die es aufgeschrieben hat', async ({ request }) => {
    const { secret, who } = await newKey()
    const parts = [{ text: 'Wann bist du umgezogen?', speaker: 'Person 1', start: 0, end: 2 }, { text: 'Im Mai.', speaker: 'Anna', start: 2 }]
    const made = await call(request, secret, 'add_file', { name: `${newName()}.mp3`, type: 'audio/mpeg', base64: Buffer.from(newName()).toString('base64'), transcript: parts, ai: 'Claude' })
    expect(made.error, made.text).toBe(false)
    expect(made.json.ai).toBe('Claude')
    // the words are those of the person, not of the AI
    expect(made.json.madeBy.map((x: Any) => x.id)).toEqual([who])
    const read = await call(request, secret, 'get_media', { id: made.json.id, with: 'text' })
    // who made it is the Anna meant, so she is linked
    expect(read.json.text[0].text).toBe(`- 0:00 **Person 1:** Wann bist du umgezogen?\n- 0:02 **@{${who}|Anna}:** Im Mai.`)
    // a document of its own, with its earlier versions once somebody goes on with it
    expect(read.json.transcripts).toEqual([made.json.transcript])
    const words = await call(request, secret, 'get_media', { id: made.json.transcript })
    expect(words.json).toMatchObject({ kind: 'text', transcriptOf: made.json.id, ai: 'Claude' })
    // written first, the recording comes later
    const before = await call(request, secret, 'add_file', { name: `${newName()}.md`, type: 'text/markdown', text: `[0:01 Anna] ${newName()}` })
    expect((await call(request, secret, 'change_media', { id: before.json.id, transcriptOf: made.json.id })).json.transcriptOf).toBe(made.json.id)
  })

  test('ein Sprecher bekommt einen Namen, auch im Transkript, und verliert ihn wieder', async ({ request }) => {
    const { secret } = await newKey(), person = await newPerson('Karl')
    const id = await newPhoto(newName(), [7, 51], Buffer.from(newName()), { w: 0, h: 0 }, { heard: { voices: [[0, 40], [50, 30]], noises: [['applause', 80, 95]] } }, 'audio/mpeg')
    const words = await call(request, secret, 'add_transcript', { id, transcript: [{ text: 'Hallo', start: 0, speaker: 'Sprecher 1' }, { text: 'Guten Tag', start: 5, speaker: 'Sprecher 2' }] })
    const named = await call(request, secret, 'name_speaker', { id, speaker: 2, person: person.id })
    expect(named.error, named.text).toBe(false)
    expect(named.json).toMatchObject({ speakers: [{ speaker: 1, speaks: [[0, 4]] }, { speaker: 2, who: { id: person.id }, seconds: 3 }], sounds: [{ sound: 'applause', from: 8, to: 9.5 }], shows: [{ id: person.id }] })
    const text = async () => (await call(request, secret, 'get_media', { id: words.json.id, with: 'text' })).json.text[0].text
    expect(await text()).toBe(`- 0:00 **Sprecher 1:** Hallo\n- 0:05 **@{${person.id}|${person.name}}:** Guten Tag`)
    const off = await call(request, secret, 'name_speaker', { id, speaker: 2 })
    expect(off.json.speakers[1].who).toBeUndefined()
    expect(await text()).toBe('- 0:00 **Sprecher 1:** Hallo\n- 0:05 **Sprecher 2:** Guten Tag')
  })

  test('ein Profilbild, ausgeschnitten auf dem Server, ohne dass ein Gerät dabei ist', async ({ request }) => {
    const { secret } = await newKey(), person = await newPerson('Mia')
    // 40 × 30, blue left, red right; the bytes behind its end make it a file nobody else has
    const jpeg = Buffer.concat([Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAeACgDASIAAhEBAxEB/8QAFwABAQEBAAAAAAAAAAAAAAAAAAUGB//EABgQAQADAQAAAAAAAAAAAAAAAAAFQ4LB/8QAFwEBAQEBAAAAAAAAAAAAAAAABwUGCP/EABsRAAEFAQEAAAAAAAAAAAAAAAABAwY1soGC/9oADAMBAAIRAxEAPwDiwBhJ5Vgr89VUqCvz1VDsqtXfOUFWN1rXdKAGfLhlQHQQHFWCvz1VSoK/PVUOyq1d85QVY3Wtd0oAZ8uH/9k=', 'base64'), Buffer.from(newName())])
    const photo = await call(request, secret, 'add_file', { name: 'See.jpg', type: 'image/jpeg', base64: jpeg.toString('base64') })
    expect(photo.error, photo.text).toBe(false)
    const set = await call(request, secret, 'set_portrait', { id: person.id, media: photo.json.id })
    expect(set.error, set.text).toBe(false)
    const d = await device(), id = String(getThing(d.doc, person.id)!.get('photo'))
    await d.close()
    const res = await request.get(api(`/photos/${id}`))
    expect(res.headers()['content-type']).toBe('image/jpeg')
    expect((await res.body()).subarray(0, 2).toString('hex')).toBe('ffd8')
  })

  test('mehreres auf einmal: Protokoll, Person und Fakt, und eine Erinnerung nur ab und zu', async ({ request }) => {
    const { secret } = await newKey({ permissions: [...USUAL, 'people.delete'] }), family = newName()
    const batch = async (steps: unknown[], more: Any = {}) => ((await (await ask(request, secret, 'tools/call', { name: 'batch', arguments: { steps, ...more } })).json()) as Any).result as Any
    const done = await batch([
      { tool: 'add_file', as: 'protocol', input: { name: `${family}.md`, type: 'text/markdown', text: `**Anna:** Ben ${family} mag Oliven.`, ai: 'Claude' } },
      { tool: 'create_person', as: 'ben', input: { fields: [{ key: 'givenName', value: 'Ben' }, { key: 'familyName', value: family, sources: [{ media: '$protocol' }] }] } },
      { tool: 'create_person', input: { fields: [{ key: 'date', value: '1990' }] } },
      { tool: 'create_fact', input: { text: `Ben ${family} mag Oliven`, about: ['$ben'], sources: [{ media: '$protocol', words: 'mag Oliven' }] } },
      { tool: 'search', input: { query: family } },
    ])
    const { steps } = JSON.parse(done.content[0].text) as Any
    expect(steps.map((s: Any) => !s.error), done.content[0].text).toEqual([true, true, false, true, true])
    const ben = steps[1].result.created.id
    expect(JSON.stringify(steps[4].result)).toContain(ben)
    expect(done.content).toHaveLength(1)

    // without a document: a word about it, once
    const alone = [{ tool: 'add_fields', input: { id: ben, fields: [{ key: 'nickname', value: 'Benni' }] } }]
    const first = await batch(alone)
    expect(first.isError).toBeFalsy()
    expect(first.content[1].text).toContain('add_file')
    expect((await batch(alone)).content).toHaveLength(1)

    // something in it takes something away: nothing at all is done, not even with a code for it
    const mixed = [{ tool: 'add_fields', input: { id: ben, fields: [{ key: 'nickname', value: 'Zuerst' }] } }, { tool: 'delete', input: { id: ben } }]
    const confirm = /"confirm": "([^"]+)"/.exec((await call(request, secret, 'delete', { id: ben })).text)?.[1]
    expect(confirm).toBeTruthy()
    for (const more of [{}, { confirm }]) expect((await batch(mixed, more)).isError).toBe(true)
    const no = await batch([mixed[0], { tool: 'delete', input: { id: ben, confirm } }])
    expect(no.isError).toBe(true)
    expect(no.content[0].text).toContain('Call it alone')
    const after = await call(request, secret, 'get', { id: ben })
    expect(after.error).toBe(false)
    expect(after.text).not.toContain('Zuerst')

    // no more than ten at once
    const many = await batch(Array.from({ length: 11 }, () => ({ tool: 'overview' })))
    expect(many.isError).toBe(true)
    expect(many.content[0].text).toContain('at most 10')
  })

  test('nur, was der Schlüssel darf, auch gleich nach einer Änderung', async ({ request }) => {
    const k = await newKey({ permissions: ['people.read'] })
    const names = (((await (await ask(request, k.secret, 'tools/list')).json()) as Any).result.tools as Any[]).map((t) => t.name)
    expect(names).toContain('search')
    expect(names).not.toContain('create_person')
    const no = await call(request, k.secret, 'create_person', { fields: [{ key: 'givenName', value: 'Dora' }] })
    expect(no.error).toBe(true)
    expect(no.text).toContain('people.write')
    await k.change((m) => m.set('permissions', ['people.read', 'people.write', 'fields.write', 'fields.read']))
    expect((await call(request, k.secret, 'create_person', { fields: [{ key: 'givenName', value: 'Dora' }] })).error).toBe(false)
  })

  test('ein Schlüssel sieht und darf, was seine Person in den Bereichen darf', async ({ request }) => {
    const karl = await newPerson('Karl'), family = karl.name.split(' ')[1], nick = { id: karl.id, fields: [{ key: 'nickname', value: 'Kalle' }] }
    const outside = await newKey({ right: null }), reader = await newKey({ right: 'read' }), writer = await newKey({ right: 'write', permissions: [...USUAL, 'people.delete', 'fields.delete'] })
    // not in the area: nothing of what is in it, and nothing goes into it
    expect((await call(request, outside.secret, 'search', { query: family })).text).not.toContain(karl.id)
    expect((await call(request, outside.secret, 'get', { id: karl.id })).text).not.toContain(family)
    expect((await call(request, outside.secret, 'add_fields', nick)).error).toBe(true)
    // what it enters goes into the area of its own, which nobody else has
    const own = await call(request, outside.secret, 'create_person', { fields: [{ key: 'givenName', value: 'Lotte' }, { key: 'familyName', value: family }] })
    expect(own.error, own.text).toBe(false)
    expect((await call(request, outside.secret, 'search', { query: family })).text).toContain(own.json.created.id)
    expect((await call(request, reader.secret, 'search', { query: family })).text).not.toContain(own.json.created.id)

    // reads only: what it adds stays its own, and what is in the area it can not change, and is told why
    expect((await call(request, reader.secret, 'get', { id: karl.id })).text).toContain(family)
    expect((await call(request, reader.secret, 'add_fields', { id: karl.id, fields: [{ key: 'nickname', value: 'Karlchen' }] })).error).toBe(false)
    expect((await call(request, reader.secret, 'get', { id: karl.id })).text).toContain('Karlchen')
    expect((await call(request, writer.secret, 'get', { id: karl.id })).text).not.toContain('Karlchen')
    const d0 = await device(), given = [...(getThing(d0.doc, karl.id)!.get('props') as Y.Map<Y.Map<unknown>>)].find(([, p]) => p.get('key') === 'givenName')![0]
    await d0.close()
    const no = await call(request, reader.secret, 'change_field', { id: karl.id, field: given, change: { value: 'Kurt' } })
    expect(no.error).toBe(true)
    expect(no.text).toContain('not allowed')
    expect((await call(request, writer.secret, 'get', { id: karl.id })).text).not.toContain('Kurt')

    // writes: adds, but takes out nothing that others entered
    const added = await call(request, writer.secret, 'add_fields', nick)
    expect(added.error, added.text).toBe(false)
    expect((await call(request, reader.secret, 'get', { id: karl.id })).text).toContain('Kalle')
    const asked = await call(request, writer.secret, 'delete', { id: karl.id }), confirm = /"confirm": "([^"]+)"/.exec(asked.text)?.[1]
    expect((await call(request, writer.secret, 'delete', { id: karl.id, confirm })).error).toBe(true)
    const d = await device()
    expect(isDeleted(getThing(d.doc, karl.id)!)).toBe(false)
    await d.close()
  })

  test('an die Schlüssel selbst kommt nichts heran', async ({ request }) => {
    const k = await newKey({ permissions: [...USUAL, 'people.delete', 'lists.delete', 'fields.delete'] }), hash = sha(k.secret).toString('hex')
    for (const [name, args] of [['get', { id: k.id }], ['delete', { id: k.id }], ['restore', { id: k.id }], ['get', { id: 'apiKeys' }]] as const) expect((await call(request, k.secret, name, args)).error, name).toBe(true)
    for (const [name, args] of [['export', { format: 'json' }], ['get', { id: k.who, history: true }], ['get_trash', {}]] as const) expect((await call(request, k.secret, name, args)).text, name).not.toContain(hash)
  })

  test('gelöscht wird erst nach einer Bestätigung, die nur dafür gilt', async ({ request }) => {
    const k = await newKey({ permissions: [...USUAL, 'people.delete', 'fields.delete'] }), other = await newKey({ permissions: [...USUAL, 'people.delete'] })
    const make = async (name: string) => (await call(request, k.secret, 'create_person', { fields: [{ key: 'givenName', value: name }] })).json.created.id as string
    const a = await make('Emil'), b = await make('Frieda')
    const there = async (id: string) => {
      const d = await device(), gone = isDeleted(getThing(d.doc, id)!)
      await d.close()
      return !gone
    }
    const asked = await call(request, k.secret, 'delete', { id: a }), code = /"confirm": "([^"]+)"/.exec(asked.text)?.[1]
    expect(asked.text).toContain('Emil')
    expect(await there(a)).toBe(true)
    // not for somebody else, not with another key, not made up
    expect((await call(request, k.secret, 'delete', { id: b, confirm: code })).error).toBe(true)
    expect((await call(request, other.secret, 'delete', { id: a, confirm: code })).error).toBe(true)
    expect((await call(request, k.secret, 'delete', { id: a, confirm: 'ja' })).error).toBe(true)
    expect([await there(a), await there(b)]).toEqual([true, true])
    expect((await call(request, k.secret, 'delete', { id: a, confirm: code })).error).toBe(false)
    expect(await there(a)).toBe(false)
  })

  test('eine neue Kategorie gibt es erst nach einer Bestätigung, auch nicht in mehreren Schritten auf einmal', async ({ request }) => {
    const { secret } = await newKey(), name = `Label ${randomBytes(4).toString('hex')}`, input = { list: 'label', name, usedFor: ['file'] }
    const there = async () => (await call(request, secret, 'get_options')).text.includes(name)
    const asked = await call(request, secret, 'create_list_entry', input), confirm = /"confirm": "([^"]+)"/.exec(asked.text)?.[1]
    expect(asked.text).toContain(`Adds a new label called "${name}" (usedFor: file)`)
    const batch = await call(request, secret, 'batch', { steps: [{ tool: 'create_list_entry', input }] })
    expect([batch.error, batch.text.includes('Call it alone')]).toEqual([true, true])
    expect((await call(request, secret, 'create_list_entry', { ...input, name: `${name} 2`, confirm })).error).toBe(true)
    expect(await there()).toBe(false)
    expect((await call(request, secret, 'create_list_entry', { ...input, confirm })).json).toMatchObject({ list: 'label', name })
    expect(await there()).toBe(true)
  })

  test('die neue Fassung fragt die Person über das Programm', async ({ request }) => {
    const k = await newKey({ permissions: [...USUAL, 'people.delete'] })
    const id = (await call(request, k.secret, 'create_person', { fields: [{ key: 'givenName', value: 'Gustav' }] })).json.created.id
    const V = '2026-07-28', P = 'io.modelcontextprotocol/'
    const send = async (more: Any = {}, headers: Record<string, string> = {}) => ask(request, k.secret, 'tools/call', { name: 'delete', arguments: { id }, _meta: { [`${P}protocolVersion`]: V, [`${P}clientCapabilities`]: { elicitation: {} } }, ...more }, { 'mcp-protocol-version': V, 'mcp-method': 'tools/call', 'mcp-name': 'delete', ...headers })
    expect((await send({}, { 'mcp-name': 'search' })).status()).toBe(400)
    const { result } = (await (await send()).json()) as Any
    expect(result.resultType).toBe('input_required')
    const no = (await (await send({ requestState: result.requestState, inputResponses: { confirm: { action: 'decline' } } })).json()) as Any
    expect(no.result.isError).toBe(true)
    const forged = (await (await send({ requestState: 'x.y', inputResponses: { confirm: { action: 'accept', content: { yes: true } } } })).json()) as Any
    expect(forged.result.resultType).toBe('input_required')
    const yes = (await (await send({ requestState: result.requestState, inputResponses: { confirm: { action: 'accept', content: { yes: true } } } })).json()) as Any
    expect(yes.result.isError).toBeFalsy()
    expect(yes.result.content[0].text).toContain('restorable')
  })

  test('das Protokoll: anfangen, Nachrichten ohne Antwort, Unbekanntes', async ({ request }) => {
    const { secret } = await newKey()
    const start = (await (await ask(request, secret, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })).json()) as Any
    expect(start.result.protocolVersion).toBe('2025-06-18')
    expect(start.result.instructions).toContain('ask')
    expect((await request.post('/mcp', { data: { jsonrpc: '2.0', method: 'notifications/initialized' }, headers: { authorization: `Bearer ${secret}` } })).status()).toBe(202)
    expect(((await (await ask(request, secret, 'gibt/es/nicht')).json()) as Any).error.code).toBe(-32601)
    expect((await ask(request, secret, 'tools/list', {}, { 'mcp-protocol-version': '1999-01-01' })).status()).toBe(400)
    const list = ((await (await ask(request, secret, 'tools/list')).json()) as Any).result.tools as Any[]
    expect(list.length).toBeGreaterThan(30)
  })
})

test.describe('MCP: anmelden mit OAuth', () => {
  const BACK = 'https://claude.ai/api/mcp/auth_callback', verifier = randomBytes(32).toString('base64url'), challenge = sha(verifier).toString('base64url')
  const register = async (request: APIRequestContext, back = BACK) => request.post('/oauth/register', { data: { client_name: 'Claude <b>', redirect_uris: [back] } })
  const page = (client: string, more: Record<string, string> = {}) => `/oauth/authorize?${new URLSearchParams({ response_type: 'code', client_id: client, redirect_uri: BACK, code_challenge: challenge, code_challenge_method: 'S256', state: 'abc', ...more })}`
  const enter = (request: APIRequestContext, url: string, key: string, origin = SERVER) => request.post(url, { form: { key }, headers: { origin }, maxRedirects: 0 })

  test('der ganze Weg, und mit dem Schlüssel ist auch die Anmeldung weg', async ({ request }) => {
    const k = await newKey(), meta = (await (await request.get('/.well-known/oauth-authorization-server')).json()) as Any
    expect(meta.code_challenge_methods_supported).toEqual(['S256'])
    // here the server goes by the name it has on the web
    const { resource } = (await (await request.get('/.well-known/oauth-protected-resource/mcp')).json()) as Any
    expect(resource).toBe(`${meta.issuer}/mcp`)
    const client = ((await (await register(request)).json()) as Any).client_id as string, url = page(client, { resource })
    expect((await request.get(page(client, { resource: 'https://example.com/mcp' }), { maxRedirects: 0 })).headers().location).toContain('error=invalid_target')
    const shown = await request.get(url)
    expect(shown.status()).toBe(200)
    expect(shown.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(await shown.text()).toContain('<b>Claude b</b>')
    expect((await enter(request, url, 'contacts_falsch')).status()).toBe(401)
    expect((await enter(request, url, k.secret, 'https://example.com')).status()).toBe(403)
    const done = await enter(request, url, k.secret), to = new URL(done.headers().location)
    expect(done.status()).toBe(303)
    expect([to.origin + to.pathname, to.searchParams.get('state')]).toEqual([BACK, 'abc'])
    const code = to.searchParams.get('code')!
    const token = (form: Record<string, string>) => request.post('/oauth/token', { form: { client_id: client, ...form } })
    // somebody who only has the code gets nothing, and it is spent then
    expect((await token({ grant_type: 'authorization_code', code, redirect_uri: BACK, code_verifier: randomBytes(32).toString('base64url') })).status()).toBe(400)
    expect((await token({ grant_type: 'authorization_code', code, redirect_uri: BACK, code_verifier: verifier })).status()).toBe(400)
    const again = new URL((await enter(request, url, k.secret)).headers().location).searchParams.get('code')!
    const got = await token({ grant_type: 'authorization_code', code: again, redirect_uri: BACK, code_verifier: verifier }), t = (await got.json()) as Any
    expect(got.status()).toBe(200)
    expect((await ask(request, t.access_token, 'tools/list')).status()).toBe(200)
    expect((await ask(request, t.refresh_token, 'tools/list')).status()).toBe(401)
    const next = (await (await token({ grant_type: 'refresh_token', refresh_token: t.refresh_token })).json()) as Any
    expect((await ask(request, next.access_token, 'tools/list')).status()).toBe(200)
    await k.change((m) => m.set('revokedAt', Date.now()))
    expect((await ask(request, next.access_token, 'tools/list')).status()).toBe(401)
    expect((await token({ grant_type: 'refresh_token', refresh_token: next.refresh_token })).status()).toBe(400)
  })

  test('schickt niemanden zu fremden Adressen', async ({ request }) => {
    for (const back of ['https://example.com/callback', 'https://claude.ai.example.com/api/mcp/auth_callback', 'http://localhost.example.com/x', 'javascript:alert(1)']) expect((await register(request, back)).status(), back).toBe(400)
    const client = ((await (await register(request)).json()) as Any).client_id as string
    for (const url of [page(client, { redirect_uri: 'https://example.com/' }), page('erfunden'), page(`${client}x`)]) {
      const res = await request.get(url, { maxRedirects: 0 })
      expect(res.status()).toBe(400)
      expect(res.headers().location).toBeUndefined()
    }
    // without PKCE it goes back at once, with an error
    expect((await request.get(page(client, { code_challenge: '' }), { maxRedirects: 0 })).headers().location).toContain('error=invalid_request')
    // a program on this computer, on whatever port
    const own = ((await (await register(request, 'http://localhost:1234/callback')).json()) as Any).client_id as string
    expect((await request.get(page(own, { redirect_uri: 'http://localhost:5678/callback' }))).status()).toBe(200)
  })
})
