import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, test } from 'vitest'
import { piecesOf } from '@/model/longText'
import type { MediaTextRow, TextPart } from '@/model/media'
import { seedUpdate, textIn } from '@/model/writtenText'
import { memoryLibrary } from './library'

/* Texts that are longer than a row of the server's database may be (2 MB): src/server/mediaText.ts, src/model/longText.ts. */

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
const ID = '11111111-1111-4111-8111-111111111111', MOST = 2_000_000
let library: Any, db: DatabaseSync, files: Map<string, Uint8Array>
const all = (q: string, ...a: Any[]) => db.prepare(q).all(...a) as Any[]
/** No row may be larger than the cloud takes. */
const largest = () => Math.max(...['media_text', 'media_text_more', 'media_text_history'].flatMap((t) => all(`SELECT * FROM ${t}`).map((r) => Object.values(r).reduce((n: number, v) => n + (typeof v === 'string' ? new TextEncoder().encode(v).length : v instanceof Uint8Array ? v.length : 8), 0))))
const lines = (n: number, word = 'Zeile') => Array.from({ length: n }, (_, i) => `${word} ${i} mit “Zeichen” 🌙 und mehr`).join('\n')
const bytesOf = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

beforeEach(() => {
  ;({ library, db, files } = memoryLibrary())
  db.prepare("INSERT INTO media (id, seq, name, mime, size, hash, ready, preview, props, created_at, created_by, updated_at, updated_by) VALUES (?, 1, 'a.log', 'text/plain', 9, 'h', 1, 'none', '{}', 5, 'anna', 6, 'ben')").run(ID)
})
const put = (parts: TextPart[]) => library.request(new Request(`https://x/media/${ID}/text`, { method: 'PUT', body: JSON.stringify({ by: 'file', parts }) }), `/media/${ID}/text`) as Promise<Response>
const since = async (n = 0) => (await (await library.request(new Request(`https://x/media/texts?since=${n}`), '/media/texts')).json()) as { texts: MediaTextRow[]; more: boolean }

describe('Was in einer langen Datei steht', () => {
  test('ist ganz da, in Stücken, von denen keines zu groß ist', async () => {
    const text = lines(250_000), parts = piecesOf(text).map((t) => ({ text: t }))
    expect(text.length).toBeGreaterThan(8_000_000)
    expect((await put(parts)).ok).toBe(true)
    expect(largest()).toBeLessThan(MOST)
    expect((await since()).texts[0].parts!.map((p) => p.text).join('\n')).toBe(text)
    expect(library.texts.reading(['249999'])).toEqual([ID])
  })
  test('wird kürzer gelesen: vom Alten bleibt nichts', async () => {
    await put(piecesOf(lines(60_000)).map((t) => ({ text: t })))
    await put([{ text: 'kurz' }])
    expect((await since()).texts[0].parts).toEqual([{ text: 'kurz' }])
    expect(all('SELECT * FROM media_text_more')).toEqual([])
  })
  test('ist mit der Datei weg', async () => {
    await put(piecesOf(lines(60_000)).map((t) => ({ text: t })))
    library.texts.drop(ID)
    expect(all('SELECT * FROM media_text_more')).toEqual([])
  })
  test('steht nicht in den Sicherungen: aus der Datei lässt es sich wieder lesen', async () => {
    await put(piecesOf(lines(100_000)).map((t) => ({ text: t })))
    await library.backup(async (d: Uint8Array) => d)
    const [key] = [...files.keys()].filter((k) => k.endsWith('.json.gz'))
    expect(JSON.parse(new TextDecoder().decode(files.get(key)))[0].text).toBeUndefined()
  })
})

test('Ein geschriebener Text darf lang werden, auch seine früheren Fassungen', async () => {
  const text = lines(100_000), more = `${text}\nund noch etwas`
  expect(library.texts.change(ID, seedUpdate(ID, text), 'anna')).toBeTypeOf('number')
  expect(library.texts.written(ID)).toBe(text)
  expect((library as Any).rewrite(ID, more, 'ben')).toBeUndefined()
  expect(library.texts.written(ID)).toBe(more)
  expect(library.texts.history(ID).map((v: Any) => v.text)).toEqual([text])
  expect(largest()).toBeLessThan(MOST)
  const { texts } = await since()
  expect(textIn(bytesOf(texts[0].state!))).toBe(more)
})

describe('In Stücke geteilt', () => {
  test('am Ende von Zeilen, zusammen wieder dasselbe', () => {
    const text = `${lines(5000)}\n\n`
    const pieces = piecesOf(text, 1000)
    expect(pieces.every((p) => p.length <= 1000)).toBe(true)
    expect(pieces.join('\n')).toBe(text)
  })
  test('eine einzige lange Zeile: nie mitten in einem Wort oder Zeichen', () => {
    const pieces = piecesOf(Array.from({ length: 900 }, (_, i) => `"name${i}":"🌙"`).join(','), 1000)
    expect(pieces.length).toBeGreaterThan(5)
    for (const p of pieces) expect(p).not.toMatch(/^[a-z\d\uDC00-\uDFFF]|[\uD800-\uDBFF]$/)
  })
  test('ohne Ende: hart geteilt, nichts fehlt', () => expect(piecesOf('a'.repeat(2500), 1000).join('')).toBe('a'.repeat(2500)))
})
