import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, test } from 'vitest'
import { addProp, displayName, getThing, propsOf, propValue, removeProp, setProp, softDeleteThing } from '@/model/ops'
import { marksOut, seedUpdate, textIn, withoutMarks } from '@/model/writtenText'
import { newBook, person } from './book'

/* What the server does with texts that were files before (worker/media.ts), with a small database in memory. */

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
const TEXT = '11111111-1111-4111-8111-111111111111', TABLE = '22222222-2222-4222-8222-222222222222', AUDIO = '33333333-3333-4333-8333-333333333333', PICTURE = '44444444-4444-4444-8444-444444444444'
let library: Any, db: DatabaseSync, files: Map<string, Uint8Array>
const all = (q: string, ...a: Any[]) => db.prepare(q).all(...a) as Any[]

beforeEach(async () => {
  db = new DatabaseSync(':memory:')
  files = new Map()
  const sql = {
    exec: (q: string, ...args: Any[]) => {
      const rows = all(q, ...args.map((a) => (a instanceof ArrayBuffer ? new Uint8Array(a) : a))).map((r) => ({ ...r }))
      return { toArray: () => rows, [Symbol.iterator]: () => rows[Symbol.iterator]() }
    },
  }
  const bucket = {
    get: async (id: string) => (files.has(id) ? { size: files.get(id)!.byteLength, arrayBuffer: async () => files.get(id)!.slice().buffer } : null),
    put: async (id: string, data: ArrayBuffer) => void files.set(id, new Uint8Array(data)),
    delete: async (id: string) => void files.delete(id),
  }
  // only its types need those of the server
  const path = '../../worker/media'
  const { MediaLibrary } = (await import(/* @vite-ignore */ path)) as Any
  library = new MediaLibrary({ sql, bucket, images: {}, transaction: (f: Any) => f(), changed: () => {}, broadcast: () => {}, noted: () => {} })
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
