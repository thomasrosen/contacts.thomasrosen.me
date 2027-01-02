import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { findWords, namesIn, nextOf, writings } from '@/model/documents'
import { docKind, isCode, isDocument } from '@/model/media'
import { createThing } from '@/model/ops'
import { addSource, editSource, removeSource, sourcesOf, tidySource } from '@/model/sources'
import { Counter, describe as study, readDate, readDuration, readNumber, Table } from '@/model/table'
import { isPlain, readPlain } from '@/model/writtenText'

describe('tables', () => {
  it('reads quotes and dates with the month first', () => {
    const t = new Table('Title,Date\n"Dark: ""Secrets"", 1",3/14/21\nOther,3/2/21\n')
    expect(t.row(0)).toEqual(['Dark: "Secrets", 1', '3/14/21'])
    expect(study(t).info.columns).toEqual([{ name: 'Title', type: 'text' }, { name: 'Date', type: 'date', order: 'mdy' }])
  })
  it('skips what a bank writes above the table', () => {
    const t = new Table('"Konto";"1"\n\n"Tag";"Zweck";"Betrag (EUR)"\n"04.03.21";"Miete\nMärz";"-1.234,50"\n"05.03.21";"Lohn";"3000,00"\n')
    expect(t.rows).toBe(2)
    expect(study(t).info.columns[2]).toEqual({ name: 'Betrag (EUR)', type: 'number', unit: 'EUR', comma: true })
  })
  it('counts a meter by how much it went up, each of its own', () => {
    const t = new Table('Datum;Zählerstand (kWh);Art\n01.01.2020;1.000,5;Strom\n01.01.2021;3.500,0;Strom\n01.01.2020;200;Gas\n01.01.2021;300;Gas\n')
    const { columns } = study(t).info
    const a = new Counter(t).ask({ columns, date: 0, measure: 1, agg: 'sum', filters: [], tops: [2] })
    expect(a.total).toBe(2599.5)
    expect(a.series).toEqual([{ key: '2020', n: 0 }, { key: '2021', n: 2599.5 }])
  })
  it('reads values', () => {
    expect(readNumber('1.234,50 €', true)).toEqual({ n: 1234.5, unit: '€' })
    expect(readDuration('1:02:03')).toBe(3723)
    expect(readDate('4. März 1990')).toEqual(readDate('1990-03-04'))
    expect(readDate('31.02.')).toBe(null)
  })
})

describe('documents', () => {
  it('are told from pictures by the kind of file alone', () => {
    const files: [string, string][] = [['a.pdf', 'application/pdf'], ['b.csv', 'text/csv'], ['c.m4a', 'audio/mp4'], ['d.docx', ''], ['e.jpg', 'image/jpeg'], ['f.heic', ''], ['g.mov', 'video/quicktime']]
    expect(files.filter(([name, mime]) => isDocument({ name, mime })).map(([name]) => name)).toEqual(['a.pdf', 'b.csv', 'c.m4a', 'd.docx'])
  })
  it('shows JSON, YAML and the like as the text they are, never as a table', () => {
    const files: [string, string][] = [['a.json', 'application/json'], ['b.JSON', ''], ['c.yaml', ''], ['d.yml', 'application/x-yaml'], ['e.toml', ''], ['f.log', 'text/plain'], ['g.py', 'text/x-python-script'], ['h.html', 'text/html'], ['route.gpx', 'application/gpx+xml'], ['ohne-endung', 'application/ld+json']]
    for (const [name, mime] of files) expect([name, docKind({ name, mime }), isCode({ name, mime })]).toEqual([name, 'text', true])
    // these stay what they were
    const others: [string, string, string][] = [['a.csv', 'text/csv', 'table'], ['b.xlsx', '', 'table'], ['c.txt', 'text/plain', 'text'], ['d.md', '', 'text'], ['e.docx', '', 'file'], ['f.rtf', 'text/rtf', 'file'], ['g.svg', 'image/svg+xml', 'image'], ['h.zip', 'application/zip', 'file']]
    for (const [name, mime, kind] of others) expect([name, docKind({ name, mime }), isCode({ name, mime })]).toEqual([name, kind, false])
  })
  it('leaves JSON and YAML the files they are; only what is said to be plain text can be written in', () => {
    expect([['a.json', 'application/json'], ['b.yaml', ''], ['c.html', 'text/html'], ['d.log', 'text/plain'], ['e.txt', ''], ['f.csv', '']].map(([name, mime]) => isPlain({ name, mime }))).toEqual([false, false, false, true, true, true])
  })
  it('reads a file as text only if it is one, and never half a letter', () => {
    const bytes = (s: string) => new TextEncoder().encode(s)
    expect(readPlain(bytes('{ "ä": 1 }'))).toEqual({ text: '{ "ä": 1 }', cut: false })
    expect(readPlain(bytes('abä'), 3)).toEqual({ text: 'ab', cut: true })
    expect(readPlain(Uint8Array.of(0x47, 0x72, 0xfc, 0xdf, 0x65))).toEqual({ text: 'Grüße', cut: false })
    expect(readPlain(Uint8Array.of(0xff, 0xfe, 0x61, 0, 0x62, 0))).toEqual({ text: 'ab', cut: false })
    expect(readPlain(Uint8Array.of(0x50, 0x4b, 3, 4, 0, 0, 8))).toBe(null)
    expect(readPlain(Uint8Array.from({ length: 256 }, (_, i) => i || 1))).toBe(null)
  })
  it('finds a date however it is written, but not inside another number', () => {
    expect(writings('1990-03-04').some((w) => findWords('geboren am 4. März 1990 in', w))).toBe(true)
    expect(findWords('Nr. 104.03.1990', '04.03.1990')).toBe(null)
  })
  it('finds people by their whole name, also with a second one', () => {
    const doc = new Y.Doc()
    const anna = createThing(doc, '', 'person', [{ key: 'givenName', value: 'Anna' }, { key: 'familyName', value: 'Beispiel' }])
    createThing(doc, '', 'person', [{ key: 'givenName', value: 'Peter' }, { key: 'familyName', value: 'Muster' }])
    expect(namesIn(doc, 'Vorname Anna Maria\nBeispiel, Tochter von Peter').people).toEqual([anna])
  })
})

it('keeps several sources on one entry', () => {
  const doc = new Y.Doc(), y = doc.getMap<unknown>('x')
  const a = addSource(doc, 'u', y, { text: 'Oma' })
  addSource(doc, 'u', y, { media: 'm', words: '1990' })
  addSource(doc, 'u', y, { media: 'm', words: '1990' })
  expect(sourcesOf(y)).toHaveLength(2)
  // two people who said the same are two sources
  for (const person of ['anna', 'laura', 'anna']) addSource(doc, 'u', y, { person, text: 'Am Telefon' })
  expect(sourcesOf(y).flatMap((s) => s.person ?? [])).toEqual(['anna', 'laura'])
  for (const s of sourcesOf(y)) if (s.person) removeSource(doc, y, s.id)
  removeSource(doc, y, a)
  expect(sourcesOf(y).map((s) => s.media)).toEqual(['m'])
})

it('changes the same source on several fields, but keeps what each says itself', () => {
  const doc = new Y.Doc(), a = doc.getMap<unknown>('a'), b = doc.getMap<unknown>('b')
  const at = { page: 1, rects: [[1, 2, 3, 4] as [number, number, number, number]] }
  const copies = [{ y: a, id: addSource(doc, 'u', a, { media: 'm', words: 'Mira', at }) }, { y: b, id: addSource(doc, 'u', b, { media: 'm', words: 'Sommer', at }) }]
  const was = sourcesOf(a)[0]
  // the marked rectangles belong to the old words
  expect(tidySource({ ...was, words: 'Mira S.' }, was)).toEqual({ media: 'm', words: 'Mira S.', at: { page: 1 } })
  editSource(doc, copies, was, tidySource({ ...was, words: 'Mira S.', text: 'Urkunde' }, was))
  expect([a, b].map((y) => sourcesOf(y)[0])).toMatchObject([{ words: 'Mira S.', text: 'Urkunde' }, { words: 'Sommer', text: 'Urkunde' }])
  // another file: the old words are not in it
  editSource(doc, copies, sourcesOf(a)[0], { media: 'n' })
  expect([a, b].map((y) => [sourcesOf(y)[0].media, sourcesOf(y)[0].words, sourcesOf(y)[0].by])).toEqual([['n', undefined, 'u'], ['n', undefined, 'u']])
})

describe('the order files are read in', () => {
  const next = (jobs: Record<string, 'study' | 'hear' | 'read' | undefined>, seen: string[] = []) => nextOf(Object.keys(jobs).map((id) => ({ id })), ({ id }) => jobs[id], (id) => (seen.includes(id) ? 2 : 0))?.id
  it('takes what is on screen first', () => {
    expect(next({ voice: 'hear', letter: 'read', note: 'read' }, ['note'])).toBe('note')
    expect(next({ voice: 'hear', letter: 'read', table: 'study' }, ['letter', 'table'])).toBe('table')
  })
  it('takes sounds and tables before the texts, which nobody sees', () => {
    expect(next({ done: undefined, letter: 'read', voice: 'hear', table: 'study' })).toBe('voice')
    expect(next({ letter: 'read', table: 'study' })).toBe('table')
  })
  it('takes the texts from the top when nothing else is left', () => {
    expect(next({ done: undefined, letter: 'read', note: 'read' })).toBe('letter')
    expect(next({ done: undefined })).toBeUndefined()
  })
})
