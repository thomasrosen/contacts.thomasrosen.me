import * as Y from 'yjs'
import type { MediaTextRow, TextPart } from '../model/media'
import { FIELD, mentionsIn, seedUpdate, textIn, type TextVersion } from '../model/writtenText'
import type { MediaHost } from './media'

/*
 * Text that belongs to a file of the library: what was read in a PDF or picture, what was said in
 * a recording, or a text written in the app. In a table of its own, because it can be long and the
 * entries are sent as a whole again and again.
 *
 * - `data`:  text a device read, as JSON (TextPart[]); reading it again replaces it
 * - `state`: a text people edit, as Yjs update; changes are merged, so two can write at once
 *
 * media_mentions says who and what is mentioned where (`@{ID}`), to be found at once.
 * media_text_history has what such a text said before: one version for each time somebody sat
 * down to write in it.
 */

/** SQLite here takes 2 MB in one row. */
const MAX = 1_800_000
/** so much is sent at once; the device asks for the rest */
const PAGE_BYTES = 2_000_000
/** more is not sent around, only that there is something new */
const LIVE_BYTES = 200_000
/** Whoever goes on within this time still writes the same version. */
const SITTING = 10 * 60_000
/** so much of it is kept per text, the newest */
const VERSIONS = 200, VERSION_BYTES = 5_000_000

type Row = { media: string; seq: number; by: string; data: string | null; state: ArrayBuffer | null; at: number | null; who: string | null }

export const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
export const toBase64 = (b: Uint8Array) => {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
const bytesEqual = (a: Uint8Array | null, b: Uint8Array | null) => a === b || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]))
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } })

export class MediaTexts {
  private host: MediaHost
  constructor(host: MediaHost) {
    this.host = host
    host.sql.exec(`CREATE TABLE IF NOT EXISTS media_text (media TEXT PRIMARY KEY, seq INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '', data TEXT, state BLOB)`)
    host.sql.exec(`CREATE INDEX IF NOT EXISTS media_text_seq ON media_text (seq)`)
    // who wrote in it last, and since when
    if (!host.sql.exec<{ name: string }>(`PRAGMA table_info(media_text)`).toArray().some((c) => c.name === 'who')) {
      host.sql.exec(`ALTER TABLE media_text ADD COLUMN at INTEGER`)
      host.sql.exec(`ALTER TABLE media_text ADD COLUMN who TEXT`)
      host.sql.exec(`UPDATE media_text SET at = (SELECT updated_at FROM media WHERE id = media), who = (SELECT updated_by FROM media WHERE id = media) WHERE state IS NOT NULL`)
    }
    host.sql.exec(`CREATE TABLE IF NOT EXISTS media_text_history (n INTEGER PRIMARY KEY AUTOINCREMENT, media TEXT NOT NULL, at INTEGER NOT NULL, by TEXT NOT NULL, text TEXT NOT NULL)`)
    host.sql.exec(`CREATE INDEX IF NOT EXISTS media_text_history_media ON media_text_history (media, n)`)
    if (!host.sql.exec(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'media_mentions'`).toArray().length) {
      host.sql.exec(`CREATE TABLE media_mentions (thing TEXT NOT NULL, media TEXT NOT NULL, PRIMARY KEY (thing, media)) WITHOUT ROWID`)
      host.sql.exec(`CREATE INDEX media_mentions_media ON media_mentions (media)`)
      for (const { media, state } of host.sql.exec<{ media: string; state: ArrayBuffer }>('SELECT media, state FROM media_text WHERE state IS NOT NULL').toArray()) this.mentioned(media, textIn(new Uint8Array(state)))
    }
  }

  /** Notes down who is mentioned in a text now. */
  private mentioned(id: string, text: string) {
    const { sql } = this.host, now = new Set(mentionsIn(text).flatMap((m) => m.ids))
    for (const { thing } of sql.exec<{ thing: string }>('SELECT thing FROM media_mentions WHERE media = ?', id).toArray()) if (!now.delete(thing)) sql.exec('DELETE FROM media_mentions WHERE media = ? AND thing = ?', id, thing)
    for (const thing of now) sql.exec('INSERT INTO media_mentions (thing, media) VALUES (?, ?)', thing, id)
  }
  /** Where one of these was read. Only their longest part in plain letters is looked for, so there may be too many. */
  reading(words: string[]) {
    const parts = [...new Set(words.map((w) => (w.match(/[a-z0-9]+/gi) ?? []).sort((a, b) => b.length - a.length)[0] ?? ''))].filter((w) => w.length > 1).slice(0, 40)
    return [...new Set(parts.flatMap((w) => this.host.sql.exec<{ media: string }>('SELECT media FROM media_text WHERE state IS NULL AND data LIKE ? LIMIT 300', `%${w}%`).toArray().map((r) => r.media)))]
  }
  mentions = () => this.host.sql.exec<{ thing: string; media: string }>('SELECT thing, media FROM media_mentions').toArray()

  /** Puts one among the versions, as said at some time. */
  addVersion(id: string, text: string, by: string, at: number) {
    this.host.sql.exec('INSERT INTO media_text_history (media, at, by, text) VALUES (?, ?, ?, ?)', id, at, by, text)
  }
  /** Who wrote it and when, where that is known better. */
  writtenBy(id: string, by: string, at: number) {
    this.host.sql.exec('UPDATE media_text SET at = ?, who = ? WHERE media = ?', at, by, id)
  }
  seqOf = (id: string) => this.host.sql.exec<{ seq: number }>('SELECT seq FROM media_text WHERE media = ?', id).toArray()[0]?.seq ?? 0

  /** counts up with every change */
  last = () => this.host.sql.exec<{ n: number }>('SELECT COALESCE(MAX(seq), 0) AS n FROM media_text').toArray()[0].n
  private row = (r: Row): MediaTextRow => ({ media: r.media, seq: r.seq, by: r.by, ...(r.data ? { parts: JSON.parse(r.data) as TextPart[] } : {}), ...(r.state ? { state: toBase64(new Uint8Array(r.state)) } : {}) })
  of(id: string): MediaTextRow | undefined {
    const r = this.host.sql.exec<Row>('SELECT * FROM media_text WHERE media = ?', id).toArray()[0]
    return r && this.row(r)
  }

  /** What people wrote in it; undefined: nobody did. */
  written(id: string): string | undefined {
    const state = this.host.sql.exec<Row>('SELECT * FROM media_text WHERE media = ?', id).toArray()[0]?.state
    return state ? textIn(new Uint8Array(state)) : undefined
  }
  /** What a text begins with; one that is there already stays. */
  seed(id: string, text: string, by: string) {
    if (this.written(id) === undefined) this.change(id, seedUpdate(id, text), by)
  }
  history(id: string): TextVersion[] {
    return this.host.sql.exec<TextVersion>('SELECT n, at, by, text FROM media_text_history WHERE media = ? ORDER BY n DESC', id).toArray()
  }
  /** Keeps what it said, when somebody else goes on with it, or somebody after a while. */
  private remember(known: Row, by: string, now: number) {
    if (!known.state || !known.at || (known.who === by && now - known.at < SITTING)) return false
    const { sql } = this.host, text = textIn(new Uint8Array(known.state))
    if (!text || sql.exec<{ text: string }>('SELECT text FROM media_text_history WHERE media = ? ORDER BY n DESC LIMIT 1', known.media).toArray()[0]?.text === text) return true
    sql.exec('INSERT INTO media_text_history (media, at, by, text) VALUES (?, ?, ?, ?)', known.media, known.at, known.who ?? '', text)
    let bytes = 0, count = 0
    for (const v of sql.exec<{ n: number; size: number }>('SELECT n, LENGTH(text) AS size FROM media_text_history WHERE media = ? ORDER BY n DESC', known.media).toArray())
      if (++count > VERSIONS || (bytes += v.size) > VERSION_BYTES) sql.exec('DELETE FROM media_text_history WHERE n = ?', v.n)
    return true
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
      const seq = this.change(id, new Uint8Array(await request.arrayBuffer()), (new URL(request.url).searchParams.get('by') ?? '').slice(0, 60))
      return typeof seq === 'number' ? json({ seq }) : seq
    }
    return new Response('Not allowed', { status: 405 })
  }

  /** A change of a text that is edited: its number, or why it can't be. */
  change(id: string, update: Uint8Array, by: string): number | Response {
    const { sql } = this.host, known = sql.exec<Row>('SELECT * FROM media_text WHERE media = ?', id).toArray()[0], now = Date.now()
    const doc = new Y.Doc()
    try {
      if (known?.state) Y.applyUpdate(doc, new Uint8Array(known.state))
      Y.applyUpdate(doc, update)
    } catch {
      return new Response('Bad update', { status: 400 })
    }
    const state = Y.encodeStateAsUpdate(doc), text = doc.getText(FIELD).toString()
    doc.destroy()
    if (state.byteLength > MAX) return new Response('Too long', { status: 413 })
    this.mentioned(id, text)
    const fresh = !known?.at || this.remember(known, by, now)
    const seq = this.store(id, known?.by ?? '', known?.data ?? null, state)
    if (fresh) sql.exec('UPDATE media_text SET at = ?, who = ? WHERE media = ?', now, by, id)
    const row: MediaTextRow = { media: id, seq, by: known?.by ?? '' }
    this.host.broadcast({ mediaText: update.byteLength > LIVE_BYTES ? { ...row, more: true } : { ...row, update: toBase64(update) } })
    return seq
  }

  /** A text as another server has it (peers.ts). `own`: what was read in the file here is not there yet. */
  take(t: MediaTextRow, own: { parts: boolean; text: boolean }) {
    const known = this.host.sql.exec<Row>('SELECT * FROM media_text WHERE media = ?', t.media).toArray()[0], sent = t.state ?? t.update
    let state: Uint8Array | null = known?.state ? new Uint8Array(known.state) : null
    if (sent) {
      const doc = new Y.Doc()
      if (state) Y.applyUpdate(doc, state)
      Y.applyUpdate(doc, fromBase64(sent))
      state = Y.encodeStateAsUpdate(doc)
      this.mentioned(t.media, doc.getText(FIELD).toString())
      doc.destroy()
    } else if (!t.by && !t.parts && !own.text && !own.parts) {
      // nothing at all: it is gone, or is kept elsewhere now
      if (known) this.drop(t.media)
      return
    }
    const keeps = own.parts || (!!t.update && !t.parts)
    const by = keeps ? (known?.by ?? '') : t.by, data = keeps || !t.parts ? (known?.data ?? null) : JSON.stringify(t.parts)
    if (known && known.by === by && known.data === data && bytesEqual(known.state && new Uint8Array(known.state), state)) return
    const seq = this.store(t.media, by, data, state), long = (sent?.length ?? 0) + (data?.length ?? 0) > LIVE_BYTES
    this.host.broadcast({ mediaText: long ? { media: t.media, seq, by, more: true } : { media: t.media, seq, by, ...(data ? { parts: JSON.parse(data) as TextPart[] } : {}), ...(sent ? { update: sent } : {}) } })
  }

  /** The file is gone for good; the row stays, so that the devices hear of it. */
  drop(id: string) {
    if (!this.of(id)) return
    const seq = this.store(id, '', null, null)
    this.host.sql.exec('DELETE FROM media_text_history WHERE media = ?', id)
    this.host.sql.exec('DELETE FROM media_mentions WHERE media = ?', id)
    this.host.broadcast({ mediaText: { media: id, seq, by: '' } })
  }
}
