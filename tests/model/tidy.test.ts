import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, test } from 'vitest'
import { factSource, writeSource } from '@/model/factText'
import { createFact, draftOf, factsOf, liveFacts, saveFact, type Fact } from '@/model/facts'
import { moveAll } from '@/model/areas/all'
import { createArea } from '@/model/areas/list'
import { MAIN } from '@/model/areas/scope'
import { addProp, areasOf, displayName, getThing, propsOf, propValue, removeProp, setProp, softDeleteThing } from '@/model/ops'
import { marksOut, seedUpdate, textIn, withoutMarks } from '@/model/writtenText'
import { newBook, person } from './book'
import { memoryLibrary } from './library'

/* What the server does with texts that were files before (src/server/media.ts), with a small database in memory. */

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
const TEXT = '11111111-1111-4111-8111-111111111111', TABLE = '22222222-2222-4222-8222-222222222222', AUDIO = '33333333-3333-4333-8333-333333333333', PICTURE = '44444444-4444-4444-8444-444444444444'
let library: Any, db: DatabaseSync, files: Map<string, Uint8Array>
const all = (q: string, ...a: Any[]) => db.prepare(q).all(...a) as Any[]

beforeEach(() => {
  ;({ library, db, files } = memoryLibrary())
  const add = (id: string, name: string, mime: string, body: string, props = {}) => {
    files.set(id, new TextEncoder().encode(body))
    db.prepare("INSERT INTO media (id, seq, name, mime, size, hash, ready, preview, props, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, 1, 'none', ?, 5, 'anna', 6, 'ben')").run(id, files.size, name, mime, body.length, id, JSON.stringify(props))
  }
  add(TEXT, 'Brief.md', 'text/markdown', '# Hallo\r\nWelt')
  add(TABLE, 'Liste.csv', 'text/csv', 'a;b\n1;2\n')
  add(AUDIO, 'Gespräch.mp3', 'audio/mpeg', 'ton', { madeBy: ['anna'] })
  add(PICTURE, 'Bild.svg', 'image/svg+xml', '<svg/>')
})
const said = (id: string) => textIn(new Uint8Array(all('SELECT state FROM media_text WHERE media = ?', id)[0].state))
const entry = (id: string) => JSON.parse(all('SELECT props FROM media WHERE id = ?', id)[0].props)

describe('Texte ziehen aus den Dateien in die Datenbank', () => {
  test('Texte und Tabellen, alles andere bleibt; nichts geht verloren', async () => {
    expect(await library.tidy()).toBe(false)
    expect(said(TEXT)).toBe('# Hallo\nWelt')
    expect(said(TABLE)).toBe('a;b\n1;2\n')
    expect(entry(TEXT).written).toBe(true)
    expect(entry(PICTURE).written).toBeUndefined()
    // the old file is still there, elsewhere
    expect([...files.keys()].sort()).toEqual([AUDIO, PICTURE, `moved/${TEXT}`, `moved/${TABLE}`].sort())
    const res = await library.request(new Request(`https://x/media/${TEXT}/original`), `/media/${TEXT}/original`)
    expect(await res.text()).toBe('# Hallo\nWelt')
    // once more changes nothing
    const before = all('SELECT id, seq FROM media')
    await library.tidy()
    expect(all('SELECT id, seq FROM media')).toEqual(before)
  })

  test('was darin geschrieben wurde, geht vor', async () => {
    library.texts.change(TEXT, seedUpdate(TEXT, 'Neuer'), 'ben')
    await library.tidy()
    expect(said(TEXT)).toBe('Neuer')
  })

  test('die Notiz an einem Foto wird ein Dokument an ihm, einmal und ohne ein Wort zu verlieren', async () => {
    db.prepare('UPDATE media SET props = ? WHERE id = ?').run(JSON.stringify({ title: 'See', note: 'Am Ufer\nmit Ben' }), PICTURE)
    await library.tidy()
    await library.tidy()
    const found = all('SELECT id, props, created_by, created_at FROM media WHERE name = ?', 'Notiz.md')
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ created_by: 'anna', created_at: 5 })
    expect(JSON.parse(found[0].props)).toEqual({ comment: { on: PICTURE }, written: true })
    expect(said(found[0].id)).toBe('Am Ufer\nmit Ben')
    expect(entry(PICTURE)).toEqual({ title: 'See' })
    // an older version of the app writes one more
    await library.request(new Request(`https://x/media/${PICTURE}`, { method: 'PATCH', body: JSON.stringify({ by: 'ben', props: { note: 'Noch eine' } }) }), `/media/${PICTURE}`)
    expect(all('SELECT id FROM media WHERE name = ?', 'Notiz.md')).toHaveLength(2)
  })

  test('die alten Zeichen für Notizen im Text werden zu den neuen', async () => {
    library.texts.change(TEXT, seedUpdate(TEXT, 'Eins<!--abc234--> zwei<!--def567-->, <!--kein--> Ende'), 'ben')
    for (const mark of ['abc234', 'def567']) library.create(crypto.randomUUID(), { by: 'ben', at: 1, name: 'Notiz.md', mime: 'text/markdown', size: 0, hash: mark, text: 'x', props: { comment: { on: TEXT, mark } }, links: [] })
    await library.tidy()
    expect(said(TEXT)).toBe('Eins%{c|abc234} zwei%{c|def567}, <!--kein--> Ende')
  })

  test('ein exportierter Text bringt seine Notizen wieder mit', async () => {
    const says: Record<string, string> = { abc234: 'Wer sagt das? {Ben}\nOder \\\\ Anna', def567: '' }
    const raw = 'Mag Tee%{c|abc234} und Kaffee%{c|def567}.', out = marksOut(raw, (m) => says[m])
    expect(out).toBe('Mag Tee%{c|abc234|Wer sagt das? {Ben\\}\\nOder \\\\\\\\ Anna} und Kaffee%{c|def567}.')
    expect(withoutMarks(out)).toBe('Mag Tee und Kaffee.')
    const id = crypto.randomUUID()
    await library.request(new Request(`https://x/media/${id}`, { method: 'POST', body: JSON.stringify({ by: 'anna', at: 1, name: 'Tee.md', mime: 'text/markdown', size: 9, hash: 'tee', text: out, props: {}, links: [] }) }), `/media/${id}`)
    expect(said(id)).toBe(raw)
    const notes = all('SELECT id, props FROM media WHERE name = ?', 'Notiz.md')
    expect(notes).toHaveLength(1)
    expect(JSON.parse(notes[0].props).comment).toEqual({ on: id, mark: 'abc234' })
    expect(said(notes[0].id)).toBe(says.abc234)
  })

  test('das Transkript einer Aufnahme wird ein Dokument, das zu ihr gehört', async () => {
    library.texts.change(AUDIO, seedUpdate(AUDIO, '[0:01 Anna] Hallo'), 'ben')
    await library.tidy()
    await library.tidy()
    const found = all('SELECT id, props FROM media WHERE name = ?', 'Transkript.md')
    expect(found).toHaveLength(1)
    expect(JSON.parse(found[0].props)).toMatchObject({ transcriptOf: AUDIO, written: true, madeBy: ['anna'] })
    expect(said(found[0].id)).toBe('[0:01 Anna] Hallo')
    expect(all('SELECT state FROM media_text WHERE media = ?', AUDIO)[0].state).toBeNull()
  })

  test('schreibt jemand anderes weiter, bleibt die frühere Fassung', async () => {
    await library.tidy()
    await library.port('ben', () => null).write(TEXT, 'Zweite')
    await library.port('anna', () => null).write(TEXT, 'Dritte')
    await library.port('anna', () => null).write(TEXT, 'Vierte')
    expect((await library.port('anna', () => null).versions(TEXT)).map((v: Any) => [v.by, v.text])).toEqual([['ben', 'Zweite'], ['anna', '# Hallo\nWelt']])
    expect(said(TEXT)).toBe('Vierte')
  })
})

describe('Notizen sind Dokumente', () => {
  const setup = async () => {
    const doc = await newBook()
    person(doc, 'Anna Becker')
    const anna = getThing(doc, 'anna')!, id = addProp(doc, 'ben', anna, 'note', { value: 'Mag Tee', text: true })
    const note = () => propsOf(anna, 'note').map(([, p]) => propValue(p)), row = (x = id) => all('SELECT * FROM media WHERE id = ?', x)[0]
    const match = () => library.matchNotes(doc)
    match()
    return { doc, anna, id, note, row, match }
  }
  const write = (id: string, text: string, by = 'anna') => library.port(by, () => null).write(id, text)

  test('jede bekommt eines, mit ihrem Verlauf, und beide sagen immer dasselbe', async () => {
    const { doc, anna, id, note, row, match } = await setup()
    expect(said(id)).toBe('Mag Tee')
    expect(entry(id)).toMatchObject({ noteOf: 'anna', written: true, madeBy: ['ben'] })
    // written in the document
    await write(id, 'Mag Tee und Kaffee')
    match()
    expect(note()).toEqual(['Mag Tee und Kaffee'])
    // changed on the iPhone, which knows only the address book: the sign of a comment stays
    await write(id, 'Mag Tee%{c|abc234} und Kaffee')
    match()
    expect(note()).toEqual(['Mag Tee und Kaffee'])
    setProp(doc, 'ben', anna, id, 'value', 'Mag Tee und Kakao')
    match()
    expect(said(id)).toBe('Mag Tee%{c|abc234} und Kakao')
    // both at once: the document wins, the other is among the versions
    setProp(doc, 'ben', anna, id, 'value', 'vom iPhone')
    await write(id, 'im Dokument')
    match()
    expect(note()).toEqual(['im Dokument'])
    expect((await library.port('anna', () => null).versions(id)).map((v: Any) => v.text)).toContain('vom iPhone')
    // nothing to do: nothing is written
    const seq = row().seq
    match()
    expect(row().seq).toBe(seq)
  })

  test('zieht sie in einen anderen Bereich um, bleibt es ihr Dokument', async () => {
    const { doc, anna, id, note, row, match } = await setup()
    createArea(doc, 'ben', { name: 'Familie' }, 'familie')
    await write(id, 'Mag @{ben} und Tee')
    match()
    const before = all('SELECT id FROM media').length
    moveAll(doc, 'ben', MAIN, 'familie')
    match()
    expect(all('SELECT id FROM media')).toHaveLength(before)
    expect(row().deleted_at).toBeNull()
    expect(entry(id)).toMatchObject({ noteOf: 'anna', areas: ['familie'] })
    // both still say the same, whichever is changed
    await write(id, 'Mag Kaffee')
    match()
    expect(note()).toEqual(['Mag Kaffee'])
    const [[now]] = propsOf(anna, 'note')
    expect(now).not.toBe(id)
    setProp(doc, 'ben', anna, now, 'value', 'Mag Kakao')
    match()
    expect(said(id)).toBe('Mag Kakao')
    // deleted and brought back
    removeProp(doc, 'ben', anna, now)
    match()
    expect(row().deleted_at).not.toBeNull()
    library.change(id, (m: Any) => ({ ...m, deletedAt: undefined }))
    match()
    expect(note()).toEqual(['Mag Kakao'])
    expect(areasOf(anna)).toEqual(['familie'])
  })

  test('Erwähnungen stehen mit ID im Dokument, im Adressbuch mit Namen, und sind gleich zu finden', async () => {
    const { doc, anna, id, note, row, match } = await setup(), port = library.port('anna', () => null)
    const name = displayName(anna)
    await write(id, 'Trinkt mit @{anna} und @{ben|ihrem Freund} Tee')
    match()
    expect(note()).toEqual([`Trinkt mit ${name} und ihrem Freund Tee`])
    expect((await port.mentions()).filter((x: Any) => x.media === id).map((x: Any) => x.thing).sort()).toEqual(['anna', 'ben'])
    // the iPhone only knows the names
    setProp(doc, 'ben', anna, id, 'value', `Trinkt mit ${name} und ihrem besten Freund Tee`)
    match()
    expect(said(id)).toBe('Trinkt mit @{anna} und @{ben|ihrem besten Freund} Tee')
    // signs written into the address book, by the API
    setProp(doc, 'ben', anna, id, 'value', 'Nur @{ben|er}')
    match()
    expect(said(id)).toBe('Nur @{ben|er}')
    expect(note()).toEqual(['Nur er'])
    expect((await port.mentions()).filter((x: Any) => x.media === id)).toEqual([{ thing: 'ben', media: id }])
    const seq = row().seq
    match()
    expect(row().seq).toBe(seq)
  })

  test('was früher darin stand, ist in den Fassungen', async () => {
    const { doc, anna, match } = await setup()
    const id = addProp(doc, 'ben', anna, 'note', { value: 'alt', text: true })
    setProp(doc, 'cleo', anna, id, 'value', 'neu')
    match()
    expect(said(id)).toBe('neu')
    expect(await library.port('anna', () => null).versions(id)).toMatchObject([{ text: 'alt', by: 'ben' }])
  })

  test('löschen und zurückholen geht auf beiden Seiten', async () => {
    const { doc, anna, id, note, row, match } = await setup()
    removeProp(doc, 'cleo', anna, id)
    match()
    expect(row()).toMatchObject({ updated_by: 'cleo' })
    expect(row().deleted_at).toBeTruthy()
    match()
    // out of the trash again
    await library.port('anna', () => null).change(id, { deleted: false })
    match()
    expect(note()).toEqual(['Mag Tee'])
    match()
    expect(row().deleted_at).toBeNull()
    await library.port('anna', () => null).change(id, { deleted: true })
    match()
    expect(note()).toEqual([])
    // a person in the trash keeps theirs
    const other = addProp(doc, 'ben', anna, 'note', { value: 'bleibt', text: true })
    match()
    softDeleteThing(doc, 'ben', 'anna')
    match()
    expect(row(other).deleted_at).toBeNull()
  })

  test('eine Notiz, die das Gerät als Dokument anlegt, wartet auf ihre Person', async () => {
    const { doc, anna, match } = await setup()
    const id = '55555555-5555-4555-8555-555555555555'
    const res = await library.request(new Request(`https://x/media/${id}`, { method: 'POST', body: JSON.stringify({ by: 'anna', at: 1, name: 'Notiz.md', mime: 'text/markdown', size: 0, hash: id, text: '', props: { noteOf: 'anna' }, links: [] }) }), `/media/${id}`)
    expect(res.ok).toBe(true)
    await write(id, 'schnell getippt')
    match()
    expect(all('SELECT deleted_at FROM media WHERE id = ?', id)[0].deleted_at).toBeNull()
    const made = addProp(doc, 'anna', anna, 'note', { text: true }), props = anna.get('props') as Any
    // under the id of the document
    props.set(id, props.get(made).clone())
    props.delete(made)
    match()
    expect(propValue(props.get(id))).toBe('schnell getippt')
  })
})

describe('Fakten sind Dokumente', () => {
  const write = (id: string, text: string) => library.port('anna', () => null).write(id, text)
  const setup = async () => {
    const doc = await newBook(), anna = person(doc, 'Anna Berg'), ben = person(doc, 'Ben Falk')
    const match = () => library.matchNotes(doc)
    const only = (text: string) => liveFacts(doc).find((f) => f.text === text)!
    const links = (id: string) => all('SELECT thing FROM media_links WHERE media = ?', id).map((l) => l.thing)
    const linked = (f: Fact) => f.links.map((l) => [l.words, l.ids.join()])
    return { doc, anna, ben, match, only, links, linked }
  }

  test('mit denselben Wörtern und Verknüpfungen, und einmal abgeglichen bleibt alles, wie es ist', async () => {
    const { doc, anna, ben, match, only, links, linked } = await setup()
    const id = createFact(doc, anna, { text: 'Ben Falk mag Oliven', about: [anna] })
    match()
    expect(entry(id)).toMatchObject({ fact: true, written: true, madeBy: [anna] })
    expect(said(id)).toBe(factSource(only('Ben Falk mag Oliven')))
    expect(said(id)).toContain(`@{${ben}|Ben Falk} mag `)
    expect(links(id)).toEqual([anna])
    expect((await library.port(anna, () => null).mentions()).some((x: Any) => x.thing === ben && x.media === id)).toBe(true)
    const before = JSON.stringify([all('SELECT id, seq FROM media'), all('SELECT media, seq FROM media_text')]), book = JSON.stringify(doc.toJSON())
    match()
    match()
    expect(JSON.stringify([all('SELECT id, seq FROM media'), all('SELECT media, seq FROM media_text')])).toBe(before)
    expect(JSON.stringify(doc.toJSON())).toBe(book)
    expect(linked(only('Ben Falk mag Oliven'))).toContainEqual(['Ben Falk', ben])
  })

  test('was im Dokument geschrieben wird, steht im Fakt, auch was dort verknüpft und gelöst wird', async () => {
    const { doc, anna, ben, match, only, linked } = await setup()
    const id = createFact(doc, anna, { text: 'Ben Falk spielt Schach' })
    match()
    await write(id, `@{${ben}|Ben Falk} spielt gern Schach mit @{${anna}|seiner Schwester}`)
    match()
    const f = only('Ben Falk spielt gern Schach mit seiner Schwester')
    expect(linked(f)).toContainEqual(['seiner Schwester', anna])
    expect(linked(f)).toContainEqual(['Ben Falk', ben])
    // not meant any more
    await write(id, `Ben Falk spielt gern Schach mit @{${anna}|seiner Schwester}`)
    match()
    expect(linked(only(f.text)).some(([w]) => w === 'Ben Falk')).toBe(false)
    match()
    expect(said(id)).toContain('Ben Falk spielt')
    // an empty document changes nothing
    await write(id, '')
    match()
    expect(only(f.text)).toBeTruthy()
  })

  test('was die Ansicht beim Schreiben schon übernommen hat, ändert der Server nicht noch einmal', async () => {
    const { doc, anna, ben, match, only } = await setup()
    const id = createFact(doc, anna, { text: 'Ben Falk spielt Schach' }), was = factSource(only('Ben Falk spielt Schach'))
    match()
    const now = `${was} mit @{${anna}|seiner Schwester}`
    expect(writeSource(doc, anna, only('Ben Falk spielt Schach'), was, now, [])).toBe(true)
    const f = only('Ben Falk spielt Schach mit seiner Schwester'), book = JSON.stringify(doc.toJSON())
    expect(f.links.map((l) => [l.words, l.ids.join()])).toEqual(expect.arrayContaining([['Ben Falk', ben], ['seiner Schwester', anna]]))
    // a second time there is nothing to do
    expect(writeSource(doc, anna, f, was, now, [])).toBe(true)
    await write(id, now)
    match()
    expect(JSON.stringify(doc.toJSON())).toBe(book)
    expect(said(id)).toBe(now)
  })

  test('was im Fakt geändert wird, steht im Dokument; Zeichen von Notizen bleiben an ihren Wörtern', async () => {
    const { doc, anna, ben, match, only } = await setup()
    const id = createFact(doc, anna, { text: 'Ben Falk spielt Schach' })
    match()
    await write(id, `${said(id)}%{c|abc234}`)
    match()
    const f = only('Ben Falk spielt Schach')
    saveFact(doc, anna, f, { ...draftOf(doc, f), text: 'Ben Falk spielt Schach im Verein' })
    match()
    expect(said(id)).toBe(`${factSource(only('Ben Falk spielt Schach im Verein')).replace('Schach', '§').replace(/§(\}?)/, 'Schach$1%{c|abc234}')}`)
    expect(said(id)).toContain(`@{${ben}|Ben Falk}`)
  })

  test('gelöscht und zurückgeholt wird beides zusammen', async () => {
    const { doc, anna, match } = await setup(), gone = (id: string) => !!all('SELECT deleted_at FROM media WHERE id = ?', id)[0].deleted_at
    const id = createFact(doc, anna, { text: 'Ben Falk spielt Schach' }), n = () => liveFacts(doc).length
    const patch = (deleted: boolean) => library.request(new Request(`https://x/media/${id}`, { method: 'PATCH', body: JSON.stringify({ by: 'ben', deleted }) }), `/media/${id}`)
    match()
    softDeleteThing(doc, anna, id)
    match()
    expect(gone(id)).toBe(true)
    softDeleteThing(doc, anna, id, false)
    match()
    expect([gone(id), n()]).toEqual([false, 1])
    await patch(true)
    match()
    expect([gone(id), n()]).toEqual([true, 0])
    await patch(false)
    match()
    expect([gone(id), n()]).toEqual([false, 1])
  })

  test('ein verknüpftes Dokument kommt zur Ruhe', async () => {
    const { doc, anna, ben, match } = await setup(), id = createFact(doc, anna, { text: 'Ben Falk spielt Schach' })
    match()
    await library.request(new Request(`https://x/media/${id}`, { method: 'PATCH', body: JSON.stringify({ by: 'ben', links: [{ id: crypto.randomUUID(), thing: ben }, { id: crypto.randomUUID(), thing: anna }] }) }), `/media/${id}`)
    match()
    expect(factsOf(doc, anna).map((f) => f.id)).toEqual([id])
    const book = JSON.stringify(doc.toJSON()), seqs = JSON.stringify(all('SELECT id, seq FROM media'))
    match()
    match()
    expect([JSON.stringify(doc.toJSON()), JSON.stringify(all('SELECT id, seq FROM media'))]).toEqual([book, seqs])
  })
})

describe('Dieselbe kurze ID zweimal', () => {
  const post = (id: string, hash: string, links: Any[] = []) => {
    const body = JSON.stringify({ by: 'anna', at: 1, name: `${hash}.jpg`, mime: 'image/jpeg', size: 3, hash, links })
    return library.request(new Request(`https://x/media/${id}`, { method: 'POST', body }), `/media/${id}`) as Promise<Response>
  }
  test('eine andere Datei wird abgelehnt, dieselbe noch einmal nicht', async () => {
    expect((await post('k7Rm2xP', 'eins')).status).toBe(200)
    expect((await post('k7Rm2xP', 'eins')).status).toBe(200)
    expect((await post('k7Rm2xP', 'zwei')).status).toBe(409)
    expect(all("SELECT hash FROM media WHERE id = 'k7Rm2xP'")).toEqual([{ hash: 'eins' }])
  })
  test('eine Verknüpfung nimmt der einer anderen Datei nichts weg', async () => {
    await post('k7Rm2xP', 'eins', [{ id: 'n4Tq8wZ', thing: 'anna' }])
    await post('p3Vb6cD', 'zwei', [{ id: 'n4Tq8wZ', thing: 'ben' }])
    const links = all('SELECT id, media, thing FROM media_links')
    expect(links.map((l) => [l.media, l.thing]).sort()).toEqual([['k7Rm2xP', 'anna'], ['p3Vb6cD', 'ben']])
    expect(links.find((l) => l.media === 'k7Rm2xP').id).toBe('n4Tq8wZ')
  })
})
