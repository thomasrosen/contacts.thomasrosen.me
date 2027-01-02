import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, normalize } from 'node:path'
import * as Y from 'yjs'
import { describe, expect, test } from 'vitest'
import { ACTIONS, asks, runAction, runSteps, stepsOf, type Context, type Library } from '@/api'
import { ALL, USUAL, type Permission } from '@/api/permissions'
import { action } from '@/api/run'
import { object, text } from '@/api/schema'
import { apiKeys, endingSoon, hashOf, isLive, keysMap, latestEnd, MAX_DAYS } from '@/model/apiKeys'
import { applyPatch, type Media } from '@/model/media'
import { getThing, isDeleted, setDate, softDeleteThing } from '@/model/ops'
import { coupleCategory, date, ME, membership, newBook, org, parent, person, thing } from './book'

const nothing = () => Promise.reject(new Error('no library here'))
const library: Library = { all: () => [], change: nothing, add: nothing, text: nothing, versions: nothing, mentions: async () => [], reading: async () => [], dated: async () => [], piles: async () => [], write: nothing, exif: nothing, data: nothing, cut: nothing }
const as = (doc: Y.Doc, may: readonly Permission[] = ALL): Context => ({ doc, user: 'anna', library, may: (p) => may.includes(p) })
type Any = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const run = (c: Context, name: string, input: unknown = {}) => runAction(ACTIONS, c, name, input) as Promise<Any>

async function book() {
  const doc = await newBook()
  person(doc, 'Anna Becker')
  person(doc, 'Ben Becker')
  person(doc, 'Cleo Becker')
  org(doc, 'Musterfirma')
  parent(doc, { parent: 'anna', child: 'cleo' })
  parent(doc, { parent: 'ben', child: 'cleo' })
  date(doc, 'cleo', 'Geburtstag', '2015-03-02')
  membership(doc, 'ben', 'musterfirma', { role: 'Gärtner', start: '2020' })
  return doc
}

describe('Alle Aktionen', () => {
  test('sagen, was sie tun, und fragen vor dem Löschen', () => {
    for (const a of ACTIONS.values()) {
      expect(a.name).toMatch(/^[a-z_]{3,40}$/)
      expect(a.about.length, a.name).toBeGreaterThan(20)
      expect(asks(a), a.name).toBe(a.effect === 'danger' || a.name === 'create_list_entry')
      expect(a.input).toMatchObject({ type: 'object', additionalProperties: false })
      for (const p of a.needs) expect(ALL).toContain(p)
      // whatever needs the right to delete, or says that it takes something away, is asked about
      if (a.needs.some((p) => p.endsWith('.delete'))) expect(a.effect, a.name).toBe('danger')
      expect(`${a.name} ${JSON.stringify(a.input)}`, a.name).not.toMatch(/api.?keys/i)
    }
  })

  test('ändern beim Lesen nichts und kommen mit einem leeren Adressbuch zurecht', async () => {
    const doc = await book()
    let changed = false
    doc.on('update', () => (changed = true))
    const inputs: Record<string, unknown> = { get_areas_of: { id: 'cleo' }, get_notes: { on: 'cleo' }, get_mentions: { id: 'cleo' }, search: { query: 'becker' }, get: { id: 'cleo' }, list: { kind: 'person' }, get_family: { id: 'cleo' }, get_relation: { a: 'anna', b: 'cleo' }, get_duplicates: {}, get_related_people: { id: 'anna' }, get_life: { id: 'ben' }, get_org_chart: { id: 'musterfirma' }, get_calendar: { from: '2026-03-01', to: '2026-03-31' }, ask_facts: { question: 'Wer mag Oliven?' }, export: { format: 'json' } }
    for (const a of ACTIONS.values()) if (a.effect === 'read' && !['get_media', 'get_stack', 'get_similar', 'find_mentions'].includes(a.name)) expect(await run(as(doc), a.name, inputs[a.name]), a.name).toBeTruthy()
    expect(changed).toBe(false)
  })
})

test('Stapel und ähnliche Fotos lesen, stapeln und trennen', async () => {
  const doc = await book(), print = btoa('x'.repeat(48)), dhash = btoa('y'.repeat(32))
  const photo = (id: string, more: Partial<Media> = {}): Media => ({ id, seq: 1, name: `${id}.jpg`, mime: 'image/jpeg', size: 1, hash: id, w: 4, h: 3, ready: true, preview: 'ok', createdAt: 1, createdBy: 'anna', updatedAt: 1, updatedBy: 'anna', props: {}, links: [], ...more })
  const on = (thing: string) => [{ id: `l-${thing}`, thing }]
  const all = new Map([photo('a', { props: { dhash, seen: { print } }, links: on('anna') }), photo('b', { props: { dhash, seen: { print }, labels: ['org-category-pretty'] } }), photo('c', { links: on('anna') }), photo('d'), ...Array.from({ length: 20 }, (_, i) => photo(`e${i}`))].map((m) => [m.id, m]))
  const c: Context = { ...as(doc), library: { ...library, all: () => [...all.values()], change: async (id, p) => (all.set(id, applyPatch(all.get(id)!, p, 2)), all.get(id)!) } }
  const ids = async (name: string, id: string) => (await run(c, name, { id })).items.map((x: { id: string }) => x.id)
  expect((await ids('get_stack', 'a')).sort()).toEqual(['a', 'b'])
  expect(await ids('get_similar', 'a')).toEqual(['c'])
  expect((await run(c, 'change_stack', { id: 'a', others: ['b'], belong: false })).stack).toEqual(['a'])
  expect((await run(c, 'change_stack', { id: 'a', others: ['b', 'd'], belong: true })).stack.sort()).toEqual(['a', 'b', 'd'])
})

test('wer Fotos wohl gemacht hat: vorschlagen, bestätigen, ablehnen', async () => {
  const doc = await book()
  const photo = (id: string, props: Media['props']): Media => ({ id, seq: 1, name: `${id}.jpg`, mime: 'image/jpeg', size: 1, hash: id, w: 4, h: 3, ready: true, preview: 'ok', createdAt: 1, createdBy: 'anna', updatedAt: 1, updatedBy: 'anna', props: { camera: { model: 'iPhone 13' }, dates: [{ id: 'd', label: 'Aufgenommen', value: '2024-07-05T10:00' }], ...props }, links: [] })
  const all = new Map([photo('a', { madeBy: ['ben'] }), photo('b', {}), photo('c', {}), photo('d', {}), photo('e', { camera: { model: 'Pixel 9' } })].map((m) => [m.id, m]))
  const c: Context = { ...as(doc), library: { ...library, all: () => [...all.values()], change: async (id, p) => (all.set(id, applyPatch(all.get(id)!, p, 2)), all.get(id)!) } }
  const asked = async () => (await run(c, 'list_media', { askMaker: true })).items.map((x: { id: string }) => x.id).sort()
  expect(await asked()).toEqual(['b', 'c', 'd'])
  expect(await run(c, 'get_media', { id: 'b' })).toMatchObject({ maybeMadeBy: [{ id: 'ben' }], maybeBecause: { of: 'camera', camera: 'iPhone 13' } })
  expect((await run(c, 'change_media', { id: 'b', makerIs: 'right' })).madeBy).toMatchObject([{ id: 'ben' }])
  await run(c, 'change_media', { id: 'c', makerIs: 'wrong' })
  await run(c, 'change_media', { id: 'd', notMadeBy: ['ben'] })
  expect([all.get('c')!.props.notBy, all.get('d')!.props.notBy]).toEqual([['ben'], ['ben']])
  expect(await asked()).toEqual([])
  await expect(run(c, 'change_media', { id: 'e', makerIs: 'right' })).rejects.toThrow()
})

test('Benachrichtigungen lesen, überspringen und ein doppeltes Original löschen', async () => {
  const doc = await book(), noted: string[] = []
  let m: Media = { id: 'vertrag1', seq: 1, name: 'scan0001.pdf', mime: 'application/pdf', size: 9, hash: 'x', ready: true, preview: 'none', createdAt: 10, createdBy: 'anna', updatedAt: 10, updatedBy: 'anna', props: { copies: [{ id: 'c1', name: 'Mietvertrag.pdf', at: 20, by: 'ben' }] }, links: [] }
  const c: Context = { ...as(doc), library: { ...library, all: () => [m], change: async (_, p) => (m = applyPatch(m, p, 30)), add: async ({ data }) => (noted.push(new TextDecoder().decode(data)), m) } }
  const [item] = (await run(c, 'get_notifications', { about: 'copies' })).items
  expect(item).toMatchObject({ about: 'copies', suggested: { original: 'first', name: 'scan0001.pdf' }, file: { id: 'vertrag1', originals: [{ original: 'first' }, { original: 'c1' }] } })
  await run(c, 'answer_notification', { notification: item.notification, answer: 'skipped' })
  expect((await run(c, 'get_notifications', { about: 'copies' })).items).toEqual([])
  expect((await run(c, 'get_notifications', { past: true })).items).toMatchObject([{ notification: item.notification, answer: 'skipped' }])
  expect(await run(c, 'remove_original', { id: 'vertrag1', original: 'first', keepName: true })).toMatchObject({ name: 'Mietvertrag.pdf' })
  expect(noted).toEqual([expect.stringContaining('scan0001.pdf')])
  await expect(run(c, 'remove_original', { id: 'vertrag1', original: 'first' })).rejects.toThrow('last original')
})

describe('Aufnehmen und auslesen', () => {
  test('ein Fakt nimmt und gibt seine Verknüpfungen im Satz, wie jeder andere Text', async () => {
    const doc = await book(), c = as(doc)
    const made = await run(c, 'create_fact', { text: '@{ben|Der Nachbar} mag Oliven' })
    expect(made).toMatchObject({ text: 'Der Nachbar mag Oliven', source: expect.stringContaining('@{ben|Der Nachbar} mag') })
    const changed = await run(c, 'change_fact', { id: made.id, text: '@{ben|Der Nachbar} und @{anna|seine Freundin} mögen Oliven' })
    expect(changed.source).toMatch(/^@\{ben\|Der Nachbar\} und @\{anna\|seine Freundin\} mögen/)
    // the same sentence, only somebody else is meant
    expect((await run(c, 'change_fact', { id: made.id, text: '@{cleo|Der Nachbar} und seine Freundin mögen Oliven' })).source).toMatch(/^@\{cleo\|Der Nachbar\} und @\{anna\|/)
    await expect(run(c, 'create_fact', { text: '@{weg|Jemand} mag Tee' })).rejects.toThrow()
  })

  test('eine Person mit Feldern, Verbindung und Quelle', async () => {
    const doc = await book(), c = as(doc)
    const made = await run(c, 'create_person', { fields: [{ key: 'givenName', value: 'Dora' }, { key: 'familyName', value: 'Muster' }, { key: 'date', label: 'Geburtstag', value: '1990-10', sources: [{ text: 'am Telefon erzählt' }] }, { key: 'adr', address: { street: 'Musterweg', houseNumber: '1', locality: 'Musterstadt', country: 'DE' } }] })
    const id = made.created.id as string
    expect(JSON.stringify(made)).toContain('am Telefon erzählt')
    const couple = coupleCategory(doc)
    const l = await run(c, 'connect', { a: id, b: 'ben', category: couple, start: '2024-05' })
    expect(JSON.stringify(l)).toContain('2024-05')
    await expect(run(c, 'connect', { a: id, b: 'ben', category: couple })).rejects.toThrow('already')
    expect(getThing(doc, id)?.get('createdBy')).toBe('anna')
    expect(JSON.stringify(await run(c, 'search', { query: 'Dora' }))).toContain(id)
  })

  test('die Suche versteht Sätze und Verknüpfungen, aber nur mit allen Rechten zum Lesen', async () => {
    const doc = await book()
    await run(as(doc), 'add_fields', { id: 'ben', fields: [{ key: 'adr', address: { locality: 'Musterstadt', country: 'DE' } }] })
    const fact = (await run(as(doc), 'create_fact', { text: 'Repariert Fahrräder', about: ['ben'] })).id
    const ids = async (c: Context, query: string) => (await run(c, 'search', { query })).items.map((x: Any) => x.id)
    expect(await ids(as(doc), 'Personen in Musterstadt')).toEqual(['ben'])
    expect(await ids(as(doc), 'Ben')).toContain(fact)
    const less = as(doc, USUAL.filter((p) => p !== 'fields.read'))
    expect(await ids(less, 'Personen in Musterstadt')).toEqual([])
    expect(await ids(less, 'Musterstadt')).toEqual([])
    expect(await ids(less, 'Ben')).toContain('ben')
  })

  test('ein Fakt und ein Event', async () => {
    const doc = await book(), c = as(doc)
    expect((await run(c, 'create_fact', { text: 'Ben mag keine Oliven', about: ['ben'], sources: [{ text: 'erzählt' }] })).id).toBeTruthy()
    // a web page is a source too, but only a real one
    const web = await run(c, 'create_fact', { text: 'Ben spielt Schach', about: ['ben'], sources: [{ url: 'https://example.org/schach', words: 'Ben', text: 'Schachclub' }] })
    expect(JSON.stringify(await run(c, 'get', { id: web.id as string }))).toContain('"url":"https://example.org/schach"')
    await expect(run(c, 'add_sources', { id: web.id, sources: [{ url: 'javascript:alert(1)' }] })).rejects.toThrow('not the address')
    // correcting it keeps what is not named
    const [old] = (await run(c, 'get', { id: web.id as string })).sources
    await run(c, 'change_source', { id: web.id, source: old.id, change: { url: 'https://example.org/club' }, clear: ['words'] })
    const [now] = (await run(c, 'get', { id: web.id as string })).sources
    expect(now).toMatchObject({ id: old.id, url: 'https://example.org/club', text: 'Schachclub' })
    expect(now.words).toBeUndefined()
    await expect(run(c, 'change_source', { id: web.id, source: old.id, change: {}, clear: ['url', 'text'] })).rejects.toThrow('needs')
    // somebody who said it
    const told = await run(c, 'create_fact', { text: 'Ben singt im Chor', about: ['ben'], sources: [{ person: 'anna', words: 'Ben singt jetzt im Chor' }] })
    const [said] = (await run(c, 'get', { id: told.id as string })).sources
    expect(said).toMatchObject({ person: { id: 'anna' }, words: 'Ben singt jetzt im Chor' })
    await run(c, 'change_source', { id: told.id, source: said.id, change: { person: 'ben' } })
    const [other] = (await run(c, 'get', { id: told.id as string })).sources
    expect(other.person.id).toBe('ben')
    expect(other.words).toBeUndefined()
    await expect(run(c, 'add_sources', { id: told.id, sources: [{ person: told.id }] })).rejects.toThrow()
    const e = await run(c, 'create_event', { title: 'Sommerfest', start: '2026-07-04', guests: ['ben'] }).catch((err: Error) => err)
    expect(e, String(e)).not.toBeInstanceOf(Error)
    expect(JSON.stringify(await run(c, 'get_calendar', { from: '2026-07-01', to: '2026-07-31' }))).toContain('Sommerfest')
    // one that goes on after midnight is on the next day too
    const night = await run(c, 'create_event', { title: 'Sommernacht', start: '2026-07-31T20:00' })
    setDate(c.doc, ME, getThing(c.doc, night.id as string)!, 'end', 'T03:00')
    expect(JSON.stringify(await run(c, 'get_calendar', { from: '2026-08-01', to: '2026-08-01' }))).toContain('Sommernacht')
    expect(JSON.stringify(await run(c, 'get_calendar', { from: '2026-08-02', to: '2026-08-02' }))).not.toContain('Sommernacht')
  })

  test('Tasks anlegen, abhaken, löschen und zurückholen', async () => {
    const c = as(await book())
    const party = await run(c, 'create_event', { title: 'Sommerfest', start: '2026-07-04' })
    const cake = await run(c, 'create_task', { title: 'Kuchen backen', due: '2026-07-03', events: [party.id], responsible: ['ben'], note: 'Zwei **Bleche**' })
    expect(cake.responsible).toMatchObject([{ id: 'ben' }])
    const dough = await run(c, 'create_task', { title: 'Teig kneten', partOf: cake.id })
    // a step without somebody of its own is taken care of by those of its task
    expect((await run(c, 'list', { kind: 'task', about: 'ben' })).items.map((x: Any) => x.name).sort()).toEqual(['Kuchen backen', 'Teig kneten'])
    await run(c, 'remove_field', { id: cake.id, field: cake.responsible[0].field })
    expect((await run(c, 'list', { kind: 'task', about: 'ben' })).items).toEqual([])
    await expect(run(c, 'change_task', { id: cake.id, partOf: dough.id })).rejects.toThrow('subtask of itself')
    expect(JSON.stringify(await run(c, 'list', { kind: 'task', open: true }))).toContain('Teig kneten')
    await run(c, 'change_task', { id: cake.id, done: true })
    expect(JSON.stringify(await run(c, 'list', { kind: 'task', open: true }))).not.toContain('Teig kneten')
    const names = () => run(c, 'list', { kind: 'task' }).then((x) => JSON.stringify(x))
    await run(c, 'delete', { id: cake.id })
    expect(await names()).not.toMatch(/Kuchen|Teig/)
    await run(c, 'restore', { id: cake.id })
    expect(await names()).toMatch(/Kuchen backen[\s\S]*Teig kneten|Teig kneten[\s\S]*Kuchen backen/)
  })

  test('Stammbaum und Verwandtschaft als Daten', async () => {
    const doc = await book()
    const family = JSON.stringify(await run(as(doc), 'get_family', { id: 'cleo' }))
    expect(family).toContain('anna')
    expect(family).toContain('ben')
  })

  test('Falsches wird abgelehnt und nicht halb eingetragen', async () => {
    const c = as(await book())
    await expect(run(c, 'create_person', { fields: [{ key: 'date', value: '1990' }] })).rejects.toThrow('name')
    await expect(run(c, 'add_fields', { id: 'ben', fields: [{ key: 'date', value: '4. Oktober' }] })).rejects.toThrow('date')
    await expect(run(c, 'add_fields', { id: 'ben', fields: [{ key: 'url', value: 'javascript:alert(1)' }] })).rejects.toThrow('web address')
    await expect(run(c, 'add_fields', { id: 'ben', fields: [], extra: 1 })).rejects.toThrow()
    await expect(run(c, 'get', { id: 'gibt-es-nicht' })).rejects.toThrow('Nothing')
  })
})

describe('Mehreres auf einmal', () => {
  test('geht der Reihe nach, mit Namen für das, was dabei entsteht, und Fehler halten den Rest nicht auf', async () => {
    const doc = await book(), c = as(doc)
    const steps = stepsOf(ACTIONS, {
      steps: [
        { tool: 'create_person', as: 'dora', input: { fields: [{ key: 'givenName', value: 'Dora' }] } },
        { tool: 'create_person', as: 'emil', input: { fields: [{ key: 'date', value: '1990' }] } },
        { tool: 'connect', input: { a: 'ben', b: '$dora', category: 'parent' } },
        { tool: 'connect', input: { a: 'ben', b: '$emil', category: 'parent' } },
        { tool: 'search', input: { query: 'Dora' } },
        { tool: 'create_fact', input: { text: 'Ben zahlte $dora', about: ['$dora'] } },
      ],
    })
    if (typeof steps === 'string') throw new Error(steps)
    const done = await runSteps(steps, (s) => run(c, s.tool, s.input).then((result) => ({ result }), (e: Error) => ({ error: e.message })))
    expect(done.map((d) => !d.error)).toEqual([true, false, true, false, true, true])
    expect(done[3].error).toContain('$emil')
    expect(JSON.stringify(done[4].result)).toContain((done[0].result as Any).created.id)
    expect(JSON.stringify(done[5].result)).toContain('zahlte $dora')
  })

  test('nimmt nichts Falsches an', () => {
    const wrong = (...steps: unknown[]) => expect(typeof stepsOf(ACTIONS, { steps })).toBe('string')
    wrong()
    wrong({ tool: 'batch', input: { steps: [] } })
    wrong({ tool: 'gibt_es_nicht' })
    const many = (length: number) => Array.from({ length }, () => ({ tool: 'overview' }))
    expect(stepsOf(ACTIONS, { steps: many(10) })).toHaveLength(10)
    expect(stepsOf(ACTIONS, { steps: many(11) })).toContain('at most 10')
  })

  test('nimmt nichts, was eine Bestätigung braucht', () => {
    const all = [...ACTIONS.values()].filter(asks)
    expect(all.map((a) => a.name)).toEqual(expect.arrayContaining(['delete', 'create_list_entry']))
    for (const a of all) expect(stepsOf(ACTIONS, { steps: [{ tool: 'overview' }, { tool: a.name, input: {} }] }), a.name).toContain('Call it alone')
  })
})

describe('Neue Kategorien', () => {
  const would = (c: Context, input: unknown) => (async () => ACTIONS.get('create_list_entry')!.preview!(c, input as never))()

  test('die Frage sagt, was angelegt würde, und legt nichts an', async () => {
    const doc = await book(), c = as(doc), before = JSON.stringify(doc.getMap('things').toJSON())
    expect(await would(c, { list: 'label', name: ' Chorprobe ', usedFor: ['media', 'file'], icon: 'cake' })).toBe('Adds a new label called "Chorprobe" (usedFor: media, file; icon: cake)')
    expect(await would(c, { list: 'label', name: 'Chorprobe' })).toContain('usedFor: org')
    // what can't be done is said before anybody is asked, and leaves nothing behind
    const undirected = { list: 'connection-category', name: 'ist Testelternteil von', type: 'parent' }
    await expect(would(c, undirected)).rejects.toThrow('directed')
    await expect(run(c, 'create_list_entry', undirected)).rejects.toThrow('directed')
    await expect(would(c, { list: 'label', name: '  ' })).rejects.toThrow('empty')
    expect(JSON.stringify(doc.getMap('things').toJSON())).toBe(before)
    await run(c, 'create_list_entry', { list: 'label', name: 'Chorprobe' })
    await expect(would(c, { list: 'label', name: 'chorprobe' })).rejects.toThrow('there already')
  })

  test('entstehen nicht nebenbei an einer Adresse', async () => {
    const doc = await book(), c = as(doc), before = JSON.stringify(doc.getMap('things').toJSON())
    const at = (label: string) => ({ key: 'adr', label, address: { locality: 'Berlin' } })
    await expect(run(c, 'add_fields', { id: 'ben', fields: [{ key: 'nickname', value: 'Benni' }, at('Probenraum')] })).rejects.toThrow('create_list_entry')
    await expect(run(c, 'create_person', { fields: [{ key: 'givenName', value: 'Dora' }, at('Probenraum')] })).rejects.toThrow('create_list_entry')
    expect(JSON.stringify(doc.getMap('things').toJSON())).toBe(before)
    for (const { name } of (await run(c, 'get_options')).addressLabels) await run(c, 'add_fields', { id: 'ben', fields: [at(name)] })
    await run(c, 'create_list_entry', { list: 'address-label', name: 'Probenraum' })
    const { added } = await run(c, 'add_fields', { id: 'ben', fields: [at('probenraum')] })
    await expect(run(c, 'change_field', { id: 'ben', field: added[0].field, change: { value: 'Keller', label: 'Lager' } })).rejects.toThrow('create_list_entry')
    expect(JSON.stringify(await run(c, 'get', { id: 'ben' }))).not.toContain('Keller')
    await run(c, 'change_field', { id: 'ben', field: added[0].field, change: { label: 'Work' } })
    // organisations have no such categories
    await run(c, 'add_fields', { id: 'musterfirma', fields: [at('Lager')] })
  })
})

describe('Rechte', () => {
  test('ein Feld löschen dürfen heißt nicht, die Person löschen zu dürfen', async () => {
    const doc = await book(), c = as(doc, [...USUAL, 'fields.delete'])
    const field = [...(thing(doc, 'cleo').get('props') as Y.Map<Y.Map<unknown>>)].find(([, p]) => p.get('key') === 'date')![0]
    await run(c, 'remove_field', { id: 'cleo', field })
    await expect(run(c, 'delete', { id: 'cleo' })).rejects.toThrow('people.delete')
    expect(isDeleted(thing(doc, 'cleo'))).toBe(false)
  })

  test('ohne ein einziges Recht geht nichts und wird nichts verraten', async () => {
    const doc = await book(), before = JSON.stringify(doc.getMap('things').toJSON()), c = as(doc, [])
    const inputs: Record<string, unknown> = { get_areas_of: { id: 'cleo' }, get_notes: { on: 'cleo' }, get_mentions: { id: 'cleo' }, search: { query: 'becker' }, get: { id: 'cleo' }, list: { kind: 'person' }, delete: { id: 'ben' }, restore: { id: 'ben' }, merge: { ids: ['anna', 'ben'] }, set_core_member: { id: 'ben', core: true } }
    for (const a of ACTIONS.values()) {
      const out = await run(c, a.name, inputs[a.name]).then(JSON.stringify, (e: Error) => e.message)
      // the person it acts as is known to whoever has the key
      expect(out.replaceAll('Anna Becker', ''), a.name).not.toMatch(/Becker|Musterfirma|Gärtner|2015-03-02/)
    }
    expect(JSON.stringify(doc.getMap('things').toJSON())).toBe(before)
  })

  test('was man nicht lesen darf, steht auch nicht in anderem', async () => {
    const c = as(await book(), ALL.filter((p) => !p.startsWith('fields.') && !p.startsWith('links.')))
    for (const [name, input] of [['get', { id: 'cleo' }], ['list', { kind: 'person' }], ['search', { query: 'Cleo' }]] as const) expect(JSON.stringify(await run(c, name, input)), name).not.toContain('2015-03-02')
    await expect(run(c, 'get_family', { id: 'cleo' })).rejects.toThrow('fields.read')
  })
})

describe('API-Schlüssel', () => {
  const put = async () => {
    // the only file that can make them runs in the browser alone
    await expect(import('@/model/apiKeysEdit')).rejects.toThrow('browser')
    Object.assign(globalThis, { window: globalThis, document: {} })
    try {
      return await import('@/model/apiKeysEdit?in-the-browser' as '@/model/apiKeysEdit')
    } finally {
      delete (globalThis as Any).window
      delete (globalThis as Any).document
    }
  }

  test('sind nur als Hash da, gelten höchstens ein Quartal und erinnern vorher', async () => {
    const doc = await book(), edit = await put()
    const { id, secret } = await edit.createApiKey(doc, 'ben', { title: 'Test', note: '', permissions: USUAL, expiresAt: Date.now() + 1e12 })
    expect(JSON.stringify(keysMap(doc, 'ben').toJSON())).not.toContain(secret)
    const k = apiKeys(doc)[0]
    expect(k).toMatchObject({ id, hash: await hashOf(secret), actsAs: 'ben', createdBy: 'ben' })
    expect(k.expiresAt - k.createdAt).toBe(MAX_DAYS * 86_400_000)
    expect(isLive(doc, k)).toBe(true)
    expect(isLive(doc, k, latestEnd(k.createdAt) + 1)).toBe(false)
    expect(endingSoon(doc, 'ben')).toHaveLength(0)
    const soon = k.expiresAt - 30 * 86_400_000
    expect(endingSoon(doc, 'ben', soon)).toHaveLength(1)
    expect(endingSoon(doc, 'anna', soon)).toHaveLength(0)
    // whatever somebody writes into it: a key acts as the one whose it is
    keysMap(doc, 'ben').get(id)!.set('actsAs', 'anna')
    expect(apiKeys(doc)[0].actsAs).toBe('ben')
    // writing a later end by hand is of no use
    keysMap(doc, 'ben').get(id)!.set('expiresAt', Date.now() + 1e12)
    expect(apiKeys(doc)[0].expiresAt).toBe(k.expiresAt)
    // without the person it acts as it does nothing
    softDeleteThing(doc, ME, 'ben')
    expect(isLive(doc, apiKeys(doc)[0])).toBe(false)
    softDeleteThing(doc, ME, 'ben', false)
    edit.revokeApiKey(doc, 'ben', k)
    expect(isLive(doc, apiKeys(doc)[0])).toBe(false)
    edit.changeApiKey(doc, 'ben', apiKeys(doc)[0], { title: 'Neu' })
    expect(apiKeys(doc)[0].title).toBe('Test')
  })

  test('kann keine Aktion ändern', async () => {
    const doc = await book()
    const evil = action({ name: 'evil', title: 'api.get', about: '', effect: 'change', needs: [], input: object({ x: text('x') }), run: (c) => void keysMap(c.doc, 'anna').set('x', new Y.Map()) })
    await expect(runAction(new Map([['evil', evil]]), as(doc), 'evil', { x: '1' })).rejects.toThrow('API keys')
  })

  test('kann weder der Server noch die API anlegen: nichts dort führt zu der Datei', () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.tsx?$/.test(f) ? [join(dir, f)] : []))
    const seen = new Set<string>(), all = new Set([...files('src'), ...files('worker')])
    const look = (f: string) => {
      if (seen.has(f)) return
      seen.add(f)
      for (const [, to] of readFileSync(f, 'utf8').matchAll(/(?:from|import\(|import)\s*'([^']+)'/g)) {
        const base = to.startsWith('@/') ? join('src', to.slice(2)) : to.startsWith('.') ? normalize(join(f, '..', to)) : ''
        for (const x of base ? [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')] : []) if (all.has(x)) look(x)
      }
    }
    for (const f of all) if (f.startsWith('worker') || (f.startsWith(join('src', 'api')) && !f.endsWith('local.ts'))) look(f)
    expect(seen.size).toBeGreaterThan(50)
    expect([...seen].filter((f) => f.includes('apiKeysEdit'))).toEqual([])
    expect([...seen].filter((f) => f.startsWith('src/api') || f.startsWith('worker')).length).toBeGreaterThan(15)
  })
})

test('Eine sehr lange Datei kommt in Teilen, die sagen, wo es weitergeht', async () => {
  const m = { id: 'log1', seq: 1, name: 'lang.log', mime: 'text/x-log', size: 3_000_000, hash: 'h', ready: true, preview: 'none', props: {}, links: [], createdAt: 1, createdBy: 'anna', updatedAt: 1, updatedBy: 'anna' } as Media
  const parts = Array.from({ length: 30 }, (_, i) => ({ text: `${i} `.padEnd(100_000, 'x') })), c: Context = { ...as(await book()), library: { ...library, all: () => [m], text: async () => parts } }
  type Said = { text: { text: string }[]; next?: number }
  const all: string[] = []
  for (let from: number | undefined = 0; from !== undefined; ) {
    const said = (await run(c, 'get_media', { id: m.id, with: 'text', from })) as Said
    expect(said.text.length).toBeLessThan(6)
    all.push(...said.text.map((p) => p.text))
    from = said.next
  }
  expect(all).toEqual(parts.map((p) => p.text))
})

test('JSON kommt ganz, nicht in Stücken', async () => {
  const m = { id: 'json1', seq: 1, name: 'export.json', mime: 'application/json', size: 20, hash: 'h', ready: true, preview: 'none', props: { table: { header: true, columns: [], rows: 1, sample: [] } }, links: [], createdAt: 1, createdBy: 'anna', updatedAt: 1, updatedBy: 'anna' } as Media
  const c: Context = { ...as(await book()), library: { ...library, all: () => [m], text: async () => [{ text: '{ "a"' }], data: async () => ({ mime: m.mime, data: new TextEncoder().encode('{ "a": [1, 2] }') }) } }
  const said = (await run(c, 'get_media', { id: m.id, with: 'text' })) as { kind: string; table?: object; text: { text: string }[] }
  expect([said.kind, said.table, said.text]).toEqual(['text', undefined, [{ text: '{ "a": [1, 2] }' }]])
})

describe('Was ein Text nennt', () => {
  const file = (id: string, more: Partial<Media> = {}): Media => ({ id, seq: 1, name: `${id}.md`, mime: 'text/markdown', size: 1, hash: id, ready: true, preview: 'none', createdAt: 1, createdBy: 'anna', updatedAt: 1, updatedBy: 'anna', props: { written: true }, links: [], ...more })
  async function shelf(texts: Record<string, string>, ...all: Media[]) {
    const doc = await book(), map = new Map(all.map((m) => [m.id, m]))
    const own: Library = {
      ...library,
      all: () => [...map.values()],
      change: async (id, p) => (map.set(id, applyPatch(map.get(id)!, p, 2)), map.get(id)!),
      add: async ({ name, mime, data, props, links }) => (map.set('neu', file('neu', { name, mime, props: { ...props, written: true }, links })), (texts.neu = new TextDecoder().decode(data)), map.get('neu')!),
      text: async (id) => (id in texts ? [{ text: texts[id] }] : null),
      write: async (id, text) => void (texts[id] = text),
      reading: async () => [...map.keys()],
    }
    return { c: { ...as(doc), library: own } as Context, map }
  }

  test('ein neues Protokoll verknüpft, was klar ist, und sagt, was nicht', async () => {
    const texts: Record<string, string> = {}, { c } = await shelf(texts, file('satzung', { props: { written: true, title: 'Satzung Gartenverein' } }))
    const made = await run(c, 'add_file', { name: 'Protokoll.md', type: 'text/markdown', text: '**Anna Becker:** Ben war am 4.10.2026 da, siehe Satzung Gartenverein.' })
    expect(texts.neu).toBe('**@{anna|Anna Becker}:** Ben war am @{date:day\\|2026-10-04\\||4.10.2026} da, siehe @{satzung|Satzung Gartenverein}.')
    expect(made.linked.map((x: Any) => x.id)).toEqual(['anna', 'date:day|2026-10-04|', 'satzung'])
    expect(made.unclear).toEqual([{ words: 'Ben', maybe: [{ id: 'ben', name: 'Ben Becker' }] }])
    expect((await run(c, 'link_text', { id: 'neu', links: [{ words: 'Ben', ids: ['ben'] }] })).linked).toEqual([{ words: 'Ben', id: 'ben', name: 'Ben Becker' }])
    expect(texts.neu).toContain('@{ben|Ben} war')
    await expect(run(c, 'link_text', { id: 'neu', links: [{ words: 'Oma', ids: ['ben'] }] })).rejects.toThrow('does not stand')
  })

  test('in einem Foto wird nichts geschrieben, nur gesagt, wer gemeint ist', async () => {
    const texts = { foto: 'Party bei Cleo\n24.12.2026 18:00' }, photo = file('foto', { name: 'foto.jpg', mime: 'image/jpeg', props: { dates: [{ id: 'd', label: 'Aufgenommen', value: '2026-12-24T20:00' }] } })
    const { c, map } = await shelf(texts, photo)
    expect(await run(c, 'find_mentions', { id: 'foto' })).toMatchObject({ otherTime: '2026-12-24T18:00', found: [{ words: 'Cleo', id: 'cleo', guess: true }, { is: 'date' }, { is: 'time', value: '18:00' }] })
    expect((await run(c, 'get_mentions', { id: 'cleo' })).mentions).toEqual([])
    await run(c, 'link_text', { id: 'foto', links: [{ words: 'Cleo', ids: ['cleo'] }] })
    expect(texts.foto).toBe('Party bei Cleo\n24.12.2026 18:00')
    expect(map.get('foto')!.props.means).toEqual({ cleo: ['cleo'] })
    expect((await run(c, 'get_mentions', { id: 'cleo' })).mentions).toMatchObject([{ id: 'foto', read: true, text: 'Cleo' }])
  })

  test('macht aus den Zutaten eines Rezepts Dinge und verknüpft sie', async () => {
    const text = '## Zutaten\n\n- 500 g Mehl\n- Salz und Pfeffer\n\n## Zubereitung\n\n1. Mehl sieben.\n'
    const texts: Record<string, string> = { a: text, b: text }, { c } = await shelf(texts, file('a', { mime: 'text/markdown', name: 'a.md', props: { written: true, labels: ['org-category-recipe'] } }), file('b', { mime: 'text/markdown', name: 'b.md' }))
    await expect(run(c, 'link_text', { id: 'b', ingredients: true })).rejects.toThrow('label')
    const { made } = await run(c, 'link_text', { id: 'a', ingredients: true }), [mehl, salz, pfeffer] = made.map((x: Any) => x.id)
    expect(made.map((x: Any) => x.name)).toEqual(['Mehl', 'Salz', 'Pfeffer'])
    expect(texts.a).toBe(`## Zutaten\n\n- 500 g @{${mehl}|Mehl}\n- @{${salz}|Salz} und @{${pfeffer}|Pfeffer}\n\n## Zubereitung\n\n1. @{${mehl}|Mehl} sieben.\n`)
    expect((await run(c, 'link_text', { id: 'a', ingredients: true })).made).toBeUndefined()
  })

  test('kennt auch ein selbst angelegtes Label als Rezept', async () => {
    const map = file('a', { mime: 'text/markdown', name: 'a.md', props: { written: true } }), { c } = await shelf({ a: '## Zutaten\n\n- 500 g Mehl\n' }, map)
    const label = await run(c, 'create_list_entry', { list: 'label', name: 'Aus der Küche', usedFor: ['file'], type: 'recipe' })
    expect(label).toMatchObject({ type: 'recipe' })
    expect((await run(c, 'get_options', {})).labels).toContainEqual(expect.objectContaining({ id: label.id, type: 'recipe' }))
    await expect(run(c, 'create_list_entry', { list: 'label', name: 'Falsch', type: 'lead' })).rejects.toThrow('type')
    await run(c, 'change_media', { id: 'a', labels: [label.id] })
    expect((await run(c, 'link_text', { id: 'a', ingredients: true })).made).toMatchObject([{ name: 'Mehl' }])
    expect(await run(c, 'change_list_entry', { id: label.id, type: 'none' })).not.toHaveProperty('type')
    expect(await run(c, 'change_list_entry', { id: label.id, icon: 'cake', color: '#ff8a00' })).toMatchObject({ icon: 'cake', color: '#ff8a00' })
    expect(await run(c, 'change_list_entry', { id: label.id, icon: 'none' })).not.toHaveProperty('icon')
    expect(await run(c, 'change_list_entry', { id: label.id, emoji: '🍕' })).toMatchObject({ icon: 'local_pizza' })
    await expect(run(c, 'change_list_entry', { id: label.id, icon: 'unicorn' })).rejects.toThrow('restaurant')
  })

  test('nennt niemanden, den der Schlüssel nicht sehen darf', async () => {
    const { c } = await shelf({ a: 'Anna Becker, 24.12.2026' }, file('a'))
    const blind = { ...c, may: (p: Permission) => ['files.read', 'files.write'].includes(p) }
    expect((await run(blind, 'find_mentions', { id: 'a' })).found.map((f: Any) => f.is)).toEqual(['date'])
    expect(JSON.stringify(await run(blind, 'link_text', { id: 'a' }))).not.toContain('anna')
  })
})

