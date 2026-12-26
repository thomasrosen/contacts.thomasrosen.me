import * as Y from 'yjs'
import type { MediaTextRow, TextPart } from '../src/model/media'
import type { MediaHost } from './media'

/*
 * Text that belongs to a file of the library: what was read in a PDF or picture, what was said in
 * a recording, or a text written in the app. In a table of its own, because it can be long and the
 * entries are sent as a whole again and again.
 *
 * - `data`:  text a device read, as JSON (TextPart[]); reading it again replaces it
 * - `state`: a text people edit, as Yjs update; changes are merged, so two can write at once
 */

/** SQLite here takes 2 MB in one row. */
const MAX = 1_800_000
/** so much is sent at once; the device asks for the rest */
const PAGE_BYTES = 2_000_000
/** more is not sent around, only that there is something new */
const LIVE_BYTES = 200_000

type Row = { media: string; seq: number; by: string; data: string | null; state: ArrayBuffer | null }

export const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
export const toBase64 = (b: Uint8Array) => {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } })

export class MediaTexts {
  private host: MediaHost
  constructor(host: MediaHost) {
    this.host = host
    host.sql.exec(`CREATE TABLE IF NOT EXISTS media_text (media TEXT PRIMARY KEY, seq INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '', data TEXT, state BLOB)`)
    host.sql.exec(`CREATE INDEX IF NOT EXISTS media_text_seq ON media_text (seq)`)
  }

  /** counts up with every change */
  last = () => this.host.sql.exec<{ n: number }>('SELECT COALESCE(MAX(seq), 0) AS n FROM media_text').toArray()[0].n
  private row = (r: Row): MediaTextRow => ({ media: r.media, seq: r.seq, by: r.by, ...(r.data ? { parts: JSON.parse(r.data) as TextPart[] } : {}), ...(r.state ? { state: toBase64(new Uint8Array(r.state)) } : {}) })
  of(id: string): MediaTextRow | undefined {
    const r = this.host.sql.exec<Row>('SELECT * FROM media_text WHERE media = ?', id).toArray()[0]
    return r && this.row(r)
  }

  since(since: number) {
    const texts: MediaTextRow[] = [], last = this.last()
    let bytes = 0
    for (const r of this.host.sql.exec<Row>('SELECT * FROM media_text WHERE seq > ? ORDER BY seq', since)) {
      texts.push(this.row(r))
      bytes += (r.data?.length ?? 0) + (r.state?.byteLength ?? 0)
      if (bytes > PAGE_BYTES) break
    }
    const until = texts.at(-1)?.seq ?? last
    return { texts, until, more: until < last }
  }

  private store(id: string, by: string, data: string | null, state: Uint8Array | null) {
    const seq = this.last() + 1
    this.host.sql.exec('INSERT INTO media_text (media, seq, by, data, state) VALUES (?, ?, ?, ?, ?) ON CONFLICT(media) DO UPDATE SET seq = excluded.seq, by = excluded.by, data = excluded.data, state = excluded.state', id, seq, by, data, state)
    return seq
  }

  /** PUT: what a device read in it (JSON). POST: a change of a text that is edited (Yjs update). */
  async request(request: Request, id: string): Promise<Response> {
    if (request.method === 'GET') return json({ text: this.of(id) ?? null })
    if (request.method === 'PUT') {
      const { by, parts } = (await request.json()) as { by: string; parts: TextPart[] }
      if (!by || !Array.isArray(parts)) return new Response('Bad text', { status: 400 })
      const kept = [...parts]
      let data = JSON.stringify(kept)
      // the end of a whole book can't be searched
      while (data.length > MAX / 2 && kept.length > 1) {
        kept.length = Math.max(1, Math.floor(kept.length * Math.min(0.95, MAX / 2 / data.length)))
        data = JSON.stringify(kept)
      }
      if (data.length > MAX) return new Response('Too long', { status: 413 })
      const known = this.host.sql.exec<{ state: ArrayBuffer | null }>('SELECT state FROM media_text WHERE media = ?', id).toArray()[0]
      const seq = this.store(id, String(by).slice(0, 60), data, known?.state ? new Uint8Array(known.state) : null)
      const row: MediaTextRow = { media: id, seq, by, parts: kept }
      this.host.broadcast({ mediaText: data.length > LIVE_BYTES ? { media: id, seq, by, more: true } : row })
      return json({ seq })
    }
    if (request.method === 'POST') {
      const update = new Uint8Array(await request.arrayBuffer())
      const known = this.host.sql.exec<Row>('SELECT * FROM media_text WHERE media = ?', id).toArray()[0]
      const doc = new Y.Doc()
      try {
        if (known?.state) Y.applyUpdate(doc, new Uint8Array(known.state))
        Y.applyUpdate(doc, update)
      } catch {
        return new Response('Bad update', { status: 400 })
      }
      const state = Y.encodeStateAsUpdate(doc)
      doc.destroy()
      if (state.byteLength > MAX) return new Response('Too long', { status: 413 })
      const seq = this.store(id, known?.by ?? '', known?.data ?? null, state)
      const row: MediaTextRow = { media: id, seq, by: known?.by ?? '' }
      this.host.broadcast({ mediaText: update.byteLength > LIVE_BYTES ? { ...row, more: true } : { ...row, update: toBase64(update) } })
      return json({ seq })
    }
    return new Response('Not allowed', { status: 405 })
  }

  /** The file is gone for good; the row stays, so that the devices hear of it. */
  drop(id: string) {
    if (this.of(id)) this.store(id, '', null, null)
  }
}
