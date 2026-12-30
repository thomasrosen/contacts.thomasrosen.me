import * as Y from 'yjs'
import type { MediaTextRow, TextPart } from '../model/media'
import { FIELD, mentionsIn, seedUpdate, textIn, type TextVersion } from '../model/writtenText'
import type { MediaHost } from './media'
import type { Sql } from './ports'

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
 *
 * What does not fit into one row goes on in media_text_more, in order.
 */

/** SQLite here takes 2 MB in one row: so many bytes go into one, */
const ROW = 1_800_000
/** and so many letters, which can be three bytes each. */
const ROW_LETTERS = 600_000
/** Longer ones are not taken: a cloud has little memory, and each text goes through it as a whole. */
const MAX = 12_000_000, MAX_READ = 20_000_000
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

/** What was read, as rows of whole parts. */
function dataRows(parts: TextPart[]): string[] {
  const out: string[] = []
  let now: string[] = [], size = 0
  for (const p of parts) {
    const one = JSON.stringify(p)
    if (now.length && size + one.length > ROW_LETTERS) {
      out.push(`[${now.join(',')}]`)
      now = []
      size = 0
    }
    now.push(one)
    size += one.length + 1
  }
  return [...out, `[${now.join(',')}]`]
}
const stateRows = (state: Uint8Array) => Array.from({ length: Math.max(1, Math.ceil(state.byteLength / ROW)) }, (_, i) => state.slice(i * ROW, (i + 1) * ROW))
function letterRows(text: string) {
  const out: string[] = []
  for (let at = 0; at < text.length || !out.length; at += out.at(-1)!.length) {
    // not in the middle of a letter
    const cut = /[\uD800-\uDBFF]/.test(text[at + ROW_LETTERS - 1] ?? '') ? 1 : 0
    out.push(text.slice(at, at + ROW_LETTERS - cut))
  }
  return out
}

/** The rest of what is too long for a row. */
class More {
  private sql: Sql
  constructor(sql: Sql) {
    this.sql = sql
    sql.exec(`CREATE TABLE IF NOT EXISTS media_text_more (what TEXT NOT NULL, id TEXT NOT NULL, n INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (what, id, n))`)
  }
  /** Keeps all but the first piece, which it gives back. */
  put<T extends string | Uint8Array>(what: 'data' | 'state' | 'version', id: string | number, pieces: T[]): T {
    this.sql.exec('DELETE FROM media_text_more WHERE what = ? AND id = ?', what, String(id))
    for (let n = 1; n < pieces.length; n++) this.sql.exec('INSERT INTO media_text_more (what, id, n, data) VALUES (?, ?, ?, ?)', what, String(id), n, pieces[n])
    return pieces[0]
  }
  get = <T extends string | ArrayBuffer>(what: 'data' | 'state' | 'version', id: string | number) => this.sql.exec<{ data: T }>('SELECT data FROM media_text_more WHERE what = ? AND id = ? ORDER BY n', what, String(id)).toArray().map((r) => r.data)
  drop = (what: 'data' | 'state' | 'version', id: string | number) => void this.sql.exec('DELETE FROM media_text_more WHERE what = ? AND id = ?', what, String(id))
}

type Known = { media: string; seq: number; by: string; parts: TextPart[] | null; state: Uint8Array | null; at: number | null; who: string | null }

export class MediaTexts {
  private host: MediaHost
  private more: More
  constructor(host: MediaHost) {
    this.host = host
    this.more = new More(host.sql)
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
      for (const { media, state } of host.sql.exec<{ media: string; state: ArrayBuffer }>('SELECT media, state FROM media_text WHERE state IS NOT NULL').toArray()) this.mentioned(media, textIn(this.stateOf(media, state)))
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
    const { sql } = this.host, first = 'SELECT media FROM media_text WHERE state IS NULL AND data LIKE ? LIMIT 300', rest = `SELECT DISTINCT m.id AS media FROM media_text_more m JOIN media_text t ON t.media = m.id WHERE m.what = 'data' AND t.state IS NULL AND m.data LIKE ? LIMIT 300`
    return [...new Set(parts.flatMap((w) => [first, rest].flatMap((q) => sql.exec<{ media: string }>(q, `%${w}%`).toArray().map((r) => r.media))))]
  }
  mentions = () => this.host.sql.exec<{ thing: string; media: string }>('SELECT thing, media FROM media_mentions').toArray()

  /** Puts one among the versions, as said at some time. */
  addVersion(id: string, text: string, by: string, at: number) {
    const { sql } = this.host, rows = letterRows(text)
    sql.exec('INSERT INTO media_text_history (media, at, by, text) VALUES (?, ?, ?, ?)', id, at, by, rows[0])
    if (rows.length > 1) this.more.put('version', sql.exec<{ n: number }>('SELECT MAX(n) AS n FROM media_text_history').toArray()[0].n, rows)
  }
  /** Who wrote it and when, where that is known better. */
  writtenBy(id: string, by: string, at: number) {
    this.host.sql.exec('UPDATE media_text SET at = ?, who = ? WHERE media = ?', at, by, id)
  }
  seqOf = (id: string) => this.host.sql.exec<{ seq: number }>('SELECT seq FROM media_text WHERE media = ?', id).toArray()[0]?.seq ?? 0

  /** counts up with every change */
  last = () => this.host.sql.exec<{ n: number }>('SELECT COALESCE(MAX(seq), 0) AS n FROM media_text').toArray()[0].n
  private stateOf(id: string, first: ArrayBuffer): Uint8Array {
    const all = first.byteLength < ROW ? [first] : [first, ...this.more.get<ArrayBuffer>('state', id)]
    if (all.length === 1) return new Uint8Array(first)
    const out = new Uint8Array(all.reduce((n, b) => n + b.byteLength, 0))
    let at = 0
    for (const b of all) {
      out.set(new Uint8Array(b), at)
      at += b.byteLength
    }
    return out
  }
  /** Everything there is of a text, from all its rows. */
  private whole = (r: Row): Known => ({ ...r, parts: r.data === null ? null : [r.data, ...this.more.get<string>('data', r.media)].flatMap((d) => JSON.parse(d) as TextPart[]), state: r.state && this.stateOf(r.media, r.state) })
  private known(id: string): Known | undefined {
    const r = this.host.sql.exec<Row>('SELECT * FROM media_text WHERE media = ?', id).toArray()[0]
    return r && this.whole(r)
  }
  private row = (r: Known): MediaTextRow => ({ media: r.media, seq: r.seq, by: r.by, ...(r.parts ? { parts: r.parts } : {}), ...(r.state ? { state: toBase64(r.state) } : {}) })
  of(id: string): MediaTextRow | undefined {
    const r = this.known(id)
    return r && this.row(r)
  }
  /** As in a backup: without what is so long that all of them together would be too much. It is read in the file again. */
  short(id: string): MediaTextRow | undefined {
    const t = this.of(id)
    if (!t?.parts || !this.more.get('data', id).length) return t
    return t.state ? { ...t, by: '', parts: undefined } : undefined
  }

  /** What people wrote in it; undefined: nobody did. */
  written(id: string): string | undefined {
    const state = this.host.sql.exec<Row>('SELECT * FROM media_text WHERE media = ?', id).toArray()[0]?.state
    return state ? textIn(this.stateOf(id, state)) : undefined
  }
  /** What a text begins with; one that is there already stays. */
  seed(id: string, text: string, by: string) {
    if (this.written(id) === undefined) this.change(id, seedUpdate(id, text), by)
  }
  history(id: string): TextVersion[] {
    return this.host.sql.exec<TextVersion>('SELECT n, at, by, text FROM media_text_history WHERE media = ? ORDER BY n DESC', id).toArray().map((v) => (v.text.length < ROW_LETTERS - 1 ? v : { ...v, text: [v.text, ...this.more.get<string>('version', v.n)].join('') }))
  }
  /** Keeps what it said, when somebody else goes on with it, or somebody after a while. */
  private remember(known: Known, by: string, now: number) {
    if (!known.state || !known.at || (known.who === by && now - known.at < SITTING)) return false
    const { sql } = this.host, text = textIn(known.state), last = text && sql.exec<{ n: number; text: string }>('SELECT n, text FROM media_text_history WHERE media = ? ORDER BY n DESC LIMIT 1', known.media).toArray()[0]
    if (!text || (last && [last.text, ...this.more.get<string>('version', last.n)].join('') === text)) return true
    this.addVersion(known.media, text, known.who ?? '', known.at)
    let bytes = 0, count = 0
    for (const v of sql.exec<{ n: number; size: number }>(`SELECT h.n, LENGTH(h.text) + COALESCE((SELECT SUM(LENGTH(m.data)) FROM media_text_more m WHERE m.what = 'version' AND m.id = CAST(h.n AS TEXT)), 0) AS size FROM media_text_history h WHERE h.media = ? ORDER BY h.n DESC`, known.media).toArray())
      // the last one always stays, however long it is
      if (++count > VERSIONS || ((bytes += v.size) > VERSION_BYTES && count > 1)) {
        sql.exec('DELETE FROM media_text_history WHERE n = ?', v.n)
        this.more.drop('version', v.n)
      }
    return true
  }

  /** `seen`: only the texts of these files (what somebody may see, src/server/media.ts). */
  since(since: number, seen?: (media: string) => boolean) {
    const texts: MediaTextRow[] = [], last = this.last()
    let bytes = 0, full = false
    // one row after the other: all of them together can be very much
    for (const { media } of this.host.sql.exec<{ media: string }>('SELECT media FROM media_text WHERE seq > ? ORDER BY seq', since).toArray()) {
      if (seen && !seen(media)) continue
      const r = this.host.sql.exec<Row>('SELECT * FROM media_text WHERE media = ?', media).toArray()[0], size = (r.data?.length ?? 0) + (r.state?.byteLength ?? 0)
      const more = size < ROW_LETTERS / 2 ? 0 : this.host.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM media_text_more WHERE id = ? AND what IN ('data', 'state')`, media).toArray()[0].n
      bytes += size + more * ROW_LETTERS
      // a very long one goes on its own
      if (texts.length && more && bytes > PAGE_BYTES) {
        full = true
        break
      }
      texts.push(this.row(this.whole(r)))
      if (bytes > PAGE_BYTES) {
        full = true
        break
      }
    }
    // texts that were left out are passed, too
    const until = full ? texts.at(-1)!.seq : last
    return { texts, until, more: until < last }
  }

  /** `undefined`: what is there stays. */
  private store(id: string, by: string, read: string[] | null | undefined, written: Uint8Array | null | undefined) {
    const seq = this.last() + 1, was = read === undefined || written === undefined ? this.host.sql.exec<Row>('SELECT * FROM media_text WHERE media = ?', id).toArray()[0] : undefined
    return this.host.transaction(() => {
      const data = read === undefined ? (was?.data ?? null) : read ? this.more.put('data', id, read) : (this.more.drop('data', id), null)
      const state = written === undefined ? (was?.state ?? null) : written ? this.more.put('state', id, stateRows(written)) : (this.more.drop('state', id), null)
      this.host.sql.exec('INSERT INTO media_text (media, seq, by, data, state) VALUES (?, ?, ?, ?, ?) ON CONFLICT(media) DO UPDATE SET seq = excluded.seq, by = excluded.by, data = excluded.data, state = excluded.state', id, seq, by, data, state)
      return seq
    })
  }

  /** PUT: what a device read in it (JSON). POST: a change of a text that is edited (Yjs update). */
  async request(request: Request, id: string): Promise<Response> {
    if (request.method === 'GET') return json({ text: this.of(id) ?? null })
    if (request.method === 'PUT') {
      const { by, parts } = (await request.json()) as { by: string; parts: TextPart[] }
      if (!by || !Array.isArray(parts)) return new Response('Bad text', { status: 400 })
      const data = dataRows(parts)
      if (data.some((d) => d.length > ROW)) return new Response('Too long', { status: 413 })
      // the end of what is even longer can't be searched
      for (let size = data.reduce((n, d) => n + d.length, 0); size > MAX_READ; ) size -= data.pop()!.length
      const seq = this.store(id, String(by).slice(0, 60), data, undefined)
      this.host.broadcast({ mediaText: data.length > 1 || data[0].length > LIVE_BYTES ? { media: id, seq, by, more: true } : { media: id, seq, by, parts } })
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
    const { sql } = this.host, first = sql.exec<Row>('SELECT * FROM media_text WHERE media = ?', id).toArray()[0], known: Known | undefined = first && { ...first, parts: null, state: first.state && this.stateOf(id, first.state) }, now = Date.now()
    const doc = new Y.Doc()
    try {
      if (known?.state) Y.applyUpdate(doc, known.state)
      Y.applyUpdate(doc, update)
    } catch {
      return new Response('Bad update', { status: 400 })
    }
    const state = Y.encodeStateAsUpdate(doc), text = doc.getText(FIELD).toString()
    doc.destroy()
    if (state.byteLength > MAX) return new Response('Too long', { status: 413 })
    this.mentioned(id, text)
    const fresh = !known?.at || this.remember(known, by, now)
    const seq = this.store(id, known?.by ?? '', undefined, state)
    if (fresh) sql.exec('UPDATE media_text SET at = ?, who = ? WHERE media = ?', now, by, id)
    const row: MediaTextRow = { media: id, seq, by: known?.by ?? '' }
    this.host.broadcast({ mediaText: update.byteLength > LIVE_BYTES ? { ...row, more: true } : { ...row, update: toBase64(update) } })
    return seq
  }

  /** A text as another server has it (peers.ts). `own`: what was read in the file here is not there yet. */
  take(t: MediaTextRow, own: { parts: boolean; text: boolean }) {
    const known = this.known(t.media), sent = t.state ?? t.update
    let state = known?.state ?? null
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
    const by = keeps ? (known?.by ?? '') : t.by, parts = keeps || !t.parts ? (known?.parts ?? null) : t.parts, data = parts && dataRows(parts), was = known?.parts ? dataRows(known.parts) : null
    if (known && known.by === by && was?.length === data?.length && (was ?? []).every((d, i) => d === data![i]) && bytesEqual(known.state, state)) return
    const seq = this.store(t.media, by, data, state), long = (sent?.length ?? 0) + (data ?? []).reduce((n, d) => n + d.length, 0) > LIVE_BYTES
    this.host.broadcast({ mediaText: long ? { media: t.media, seq, by, more: true } : { media: t.media, seq, by, ...(parts ? { parts } : {}), ...(sent ? { update: sent } : {}) } })
  }

  /** The file is gone for good; the row stays, so that the devices hear of it. */
  drop(id: string) {
    if (!this.seqOf(id)) return
    const seq = this.store(id, '', null, null)
    this.host.sql.exec(`DELETE FROM media_text_more WHERE what = 'version' AND id IN (SELECT CAST(n AS TEXT) FROM media_text_history WHERE media = ?)`, id)
    this.host.sql.exec('DELETE FROM media_text_history WHERE media = ?', id)
    this.host.sql.exec('DELETE FROM media_mentions WHERE media = ?', id)
    this.host.broadcast({ mediaText: { media: id, seq, by: '' } })
  }
}
