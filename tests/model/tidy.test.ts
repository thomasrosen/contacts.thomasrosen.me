import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, test } from 'vitest'
import { seedUpdate, textIn } from '@/model/writtenText'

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
  library = new MediaLibrary({ sql, bucket, images: {}, transaction: (f: Any) => f(), changed: () => {}, broadcast: () => {} })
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
