import { applyPatch, asShown, asStored, cropSquare, docKind, hasPreview, isVideo, MAX_SERVER_PREVIEW, mediaKind, onlyFound, PREVIEW_SIZES, TRASH_DAYS, type ExifTag, type Media, type MediaCreate, type MediaLink, type MediaPatch, type MediaProps, type PreviewSize, type PreviewState } from '../src/model/media'
import type { Library } from '../src/api'
import { isId, isShortId, uid } from '../src/model/ids'
import { displayName } from '../src/model/ops'
import * as Y from 'yjs'
import { getRoots, type YThing } from '../src/model/schema'
import { backupsToKeep, DAY } from './backups'
import { linkedName } from '../src/model/facts'
import { changeOf, decode, isPlain, keepMarks, marksIn, markText, MAX_WRITTEN, mentionsIn, transcriptText, withoutMarks } from '../src/model/writtenText'
import { fromBase64, MediaTexts } from './mediaText'
import { factsTable, matchFacts } from './facts'
import { matchNotes, notesTable, type Origin } from './notes'

/*
 * The library of photos and files (see src/model/media.ts): entries in tables of the Durable
 * Object, files in the R2 bucket: the original as `<id>`, its previews as `preview/<px>/<id>`, the
 * small version of a video as `stream/<id>`. Texts and simple tables are no files: what they say is
 * in media_text (props.written, see src/model/writtenText.ts).
 *
 * - media:         one row per file, free props as JSON
 * - media_links:   who or what is in it, optionally where
 * - media_exif:    every tag of the file, sent only when somebody opens the list
 * - media_text:    what is written, read or said in a file, see mediaText.ts
 * - media_uploads: files that arrive in parts and are not complete yet
 * Every change gives the entry the next `seq`; a device asks for everything after the last one it
 * knows, and gets changes made meanwhile over its open connection.
 */

type Row = {
  id: string
  seq: number
  name: string
  mime: string
  size: number
  hash: string
  w: number | null
  h: number | null
  ready: number
  preview: PreviewState
  props: string
  created_at: number
  created_by: string
  updated_at: number
  updated_by: string
  deleted_at: number | null
  purged: number
}
type LinkRow = { id: string; media: string; thing: string; shape: string | null; identity: string | null }
type Part = { partNumber: number; etag: string }

const PAGE = 500
/** what Cloudflare stores without charge (R2, all buckets of the account together) */
const BUCKET_FREE = 10_000_000_000
const BACKUPS = 'backup/media/'
/** files of texts that are in the database now */
const MOVED = 'moved/'
/** a picture up to this size is its own preview (the profile pictures from before the library) */
const SELF_PREVIEW = 60_000
/** pictures taken over into the library per request */
const ADOPT_BATCH = 200
/** shown by the browser itself; everything else is only offered as a download */
const INLINE = /^(image\/(jpeg|png|webp|gif|avif|heic|heif|bmp|tiff)|video\/|audio\/|application\/pdf$)/
const IMMUTABLE = 'private, max-age=31536000, immutable'

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
const fail = (status: number, text: string) => new Response(text, { status })
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
const streamKey = (id: string) => `stream/${id}`
const previewKey = (id: string, size: PreviewSize) => `preview/${size}/${id}`

export type MediaHost = {
  sql: SqlStorage
  bucket: R2Bucket
  images: ImagesBinding
  transaction: <T>(f: () => T) => T
  /** somebody changed an entry (for the counts, usage.ts) */
  changed: (id: string, by: string) => void
  /** to every connected device */
  broadcast: (data: unknown) => void
  /** a note or fact was written, thrown away or brought back: the address book has to hear of it; `writing`: a fact, which is read anew each time, so not in the middle of a word */
  noted: (writing?: boolean) => void
}

export class MediaLibrary {
  private host: MediaHost
  private texts: MediaTexts
  constructor(host: MediaHost) {
    this.host = host
    const { sql } = host
    sql.exec(`CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, hash TEXT NOT NULL,
      w INTEGER, h INTEGER, ready INTEGER NOT NULL DEFAULT 0, preview TEXT NOT NULL DEFAULT 'wait', props TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL, created_by TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL, deleted_at INTEGER, purged INTEGER NOT NULL DEFAULT 0)`)
    sql.exec(`CREATE INDEX IF NOT EXISTS media_seq ON media (seq)`)
    sql.exec(`CREATE INDEX IF NOT EXISTS media_hash ON media (hash)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS media_links (id TEXT PRIMARY KEY, media TEXT NOT NULL, thing TEXT NOT NULL, shape TEXT)`)
    sql.exec(`CREATE INDEX IF NOT EXISTS media_links_media ON media_links (media)`)
    if (!sql.exec<{ name: string }>(`PRAGMA table_info(media_links)`).toArray().some((c) => c.name === 'identity')) sql.exec(`ALTER TABLE media_links ADD COLUMN identity TEXT`)
    // how much the previews take in the bucket (for the statistics)
    sql.exec(`CREATE TABLE IF NOT EXISTS media_previews (media TEXT NOT NULL, px INTEGER NOT NULL, size INTEGER NOT NULL, PRIMARY KEY (media, px))`)
    sql.exec(`CREATE TABLE IF NOT EXISTS media_exif (media TEXT PRIMARY KEY, data TEXT NOT NULL)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS media_uploads (media TEXT PRIMARY KEY, upload TEXT NOT NULL, parts TEXT NOT NULL DEFAULT '[]')`)
    this.texts = new MediaTexts(host)
    notesTable(sql)
    factsTable(sql)
  }

  // ---------------------------------------------------------------- entries

  private rows(where: string, ...args: SqlStorageValue[]): Media[] {
    const { sql } = this.host
    const rows = sql.exec<Row>(`SELECT * FROM media ${where}`, ...args).toArray()
    if (!rows.length) return []
    const links = new Map<string, MediaLink[]>()
    const add = (l: LinkRow) => {
      const list = links.get(l.media) ?? []
      list.push({ id: l.id, thing: l.thing, ...(l.shape ? { shape: JSON.parse(l.shape) } : {}), ...(l.identity ? { as: l.identity } : {}) })
      links.set(l.media, list)
    }
    // SQLite takes at most 100 values in one statement here
    for (let i = 0; i < rows.length; i += 90) {
      const ids = rows.slice(i, i + 90).map((r) => r.id)
      for (const l of sql.exec<LinkRow>(`SELECT id, media, thing, shape, identity FROM media_links WHERE media IN (${ids.map(() => '?').join(',')}) ORDER BY rowid`, ...ids)) add(l)
    }
    return rows.map((r) => ({
      id: r.id,
      seq: r.seq,
      name: r.name,
      mime: r.mime,
      size: r.size,
      hash: r.hash,
      ...(r.w && r.h ? { w: r.w, h: r.h } : {}),
      ready: !!r.ready,
      preview: r.preview,
      props: JSON.parse(r.props) as MediaProps,
      links: links.get(r.id) ?? [],
      createdAt: r.created_at,
      createdBy: r.created_by,
      updatedAt: r.updated_at,
      updatedBy: r.updated_by,
      ...(r.deleted_at ? { deletedAt: r.deleted_at } : {}),
      ...(r.purged ? { purged: true } : {}),
    }))
  }
  private get(id: string): Media | undefined {
    return this.rows('WHERE id = ?', id)[0]
  }

  /** For a new entry. */
  private newId = () => uid((id) => !!this.get(id))

  /** Stores an entry with the next number and tells everybody. */
  private save(m: Media): Media {
    const { sql } = this.host
    this.host.transaction(() => {
      m = { ...m, seq: sql.exec<{ n: number }>('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM media').toArray()[0].n }
      sql.exec(
        `INSERT INTO media (id, seq, name, mime, size, hash, w, h, ready, preview, props, created_at, created_by, updated_at, updated_by, deleted_at, purged)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET seq = excluded.seq, name = excluded.name, mime = excluded.mime, size = excluded.size, hash = excluded.hash, w = excluded.w, h = excluded.h,
           ready = excluded.ready, preview = excluded.preview, props = excluded.props, updated_at = excluded.updated_at, updated_by = excluded.updated_by, deleted_at = excluded.deleted_at, purged = excluded.purged`,
        m.id, m.seq, m.name, m.mime, m.size, m.hash, m.w ?? null, m.h ?? null, m.ready ? 1 : 0, m.preview, JSON.stringify(m.props), m.createdAt, m.createdBy, m.updatedAt, m.updatedBy, m.deletedAt ?? null, m.purged ? 1 : 0,
      )
      // a device can't see every link there is: one with the ID of another file's gets a new one
      const elsewhere = (id: string) => sql.exec('SELECT 1 FROM media_links WHERE id = ? AND media != ?', id, m.id).toArray().length > 0
      if (m.links.some((l) => elsewhere(l.id))) m = { ...m, links: m.links.map((l) => (elsewhere(l.id) ? { ...l, id: uid(elsewhere) } : l)) }
      const known = new Set(sql.exec<{ id: string }>('SELECT id FROM media_links WHERE media = ?', m.id).toArray().map((l) => l.id))
      for (const l of m.links) {
        known.delete(l.id)
        sql.exec('INSERT INTO media_links (id, media, thing, shape, identity) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET thing = excluded.thing, shape = excluded.shape, identity = excluded.identity', l.id, m.id, l.thing, l.shape ? JSON.stringify(l.shape) : null, l.as ? String(l.as).slice(0, 100) : null)
      }
      for (const id of known) sql.exec('DELETE FROM media_links WHERE id = ?', id)
    })
    this.host.broadcast({ media: [m] })
    return m
  }
  /** Changes made while something else was waited for are kept: always starts from what is stored now. */
  private change(id: string, f: (m: Media) => Media): Media | undefined {
    const m = this.get(id)
    return m && !m.purged ? this.save(f(m)) : undefined
  }

  private create(id: string, c: MediaCreate): Media {
    const { sql } = this.host
    const m = this.save({
      id,
      seq: 0,
      name: String(c.name).slice(0, 500),
      mime: String(c.mime).slice(0, 200) || 'application/octet-stream',
      size: Number(c.size) || 0,
      hash: String(c.hash),
      w: c.w,
      h: c.h,
      ready: false,
      preview: hasPreview(c) ? 'wait' : 'none',
      props: c.props ?? {},
      links: c.links ?? [],
      createdAt: Number(c.at) || Date.now(),
      createdBy: String(c.by ?? ''),
      updatedAt: Date.now(),
      updatedBy: String(c.by ?? ''),
    })
    if (c.exif?.length) sql.exec('INSERT OR REPLACE INTO media_exif (media, data) VALUES (?, ?)', id, JSON.stringify(c.exif))
    const made = typeof c.text === 'string' && isPlain(m) ? this.writtenIn(id, c.text.slice(0, MAX_WRITTEN)) : m
    return this.unfold(made) ?? made
  }
  /** A note that came with a file (`props.note`: what cameras and older versions write) becomes a document of its own on it. */
  private unfold(m: Media | undefined): Media | undefined {
    if (m?.props.note === undefined) return m
    const text = String(m.props.note), said = text.trim() && !m.props.comment
    if (said) this.create(this.newId(), { by: m.createdBy, at: m.createdAt, name: 'Notiz.md', mime: 'text/markdown', size: 0, hash: crypto.randomUUID(), text, props: { comment: { on: m.id } }, links: [] })
    return this.change(m.id, (x) => ({ ...x, props: { ...x.props, note: undefined } }))
  }

  /** Somebody wrote in the text of an entry; said once a minute, not with every letter. */
  private wrote(id: string, by: string, now = false) {
    const m = this.get(id)
    if (!m || (!now && m.updatedBy === by && Date.now() - m.updatedAt < 60_000)) return
    this.change(id, (x) => ({ ...x, updatedAt: Date.now(), updatedBy: by, ...(x.props.written ? { size: new TextEncoder().encode(this.texts.written(id) ?? '').byteLength } : {}) }))
    if (by) this.host.changed(id, by)
  }

  /** Brings the notes and facts of the address book and their documents together, see notes.ts and facts.ts. */
  matchNotes(doc: Y.Doc) {
    const file = (id: string) => this.get(id), named = (id: string) => linkedName(doc, id, file)
    /** a document for what the address book says, with its earlier versions */
    const create = (id: string, name: string, props: MediaProps, things: string[], text: string, n: Origin) => {
      this.create(id, { by: n.by, at: n.at, name, mime: 'text/markdown', size: 0, hash: id, text, props: { ...props, ...(n.by ? { madeBy: [n.by] } : {}) }, links: things.map((thing) => ({ id: uid(), thing })) })
      for (const h of n.before) if (h.value?.trim() && h.value !== text) this.texts.addVersion(id, h.value, h.by ?? '', h.at ?? n.at)
      this.texts.writtenBy(id, n.changedBy, n.changedAt)
      this.change(id, (m) => ({ ...m, updatedAt: n.changedAt, updatedBy: n.changedBy }))
    }
    const host = {
      sql: this.host.sql,
      seqOf: this.texts.seqOf,
      remember: (id: string, text: string, by: string, at: number) => this.texts.addVersion(id, text, by, at),
      change: (id: string, f: (m: Media) => Media) => void this.change(id, f),
    }
    matchNotes(doc, {
      ...host,
      all: () => this.rows(`WHERE purged = 0 AND props LIKE '%"noteOf":%'`),
      read: (id) => withoutMarks(this.texts.written(id) ?? '', named),
      create: (id, on, text, n) => create(id, 'Notiz.md', { noteOf: on }, [], text, n),
      write: (id, text, by) => {
        // whoever writes signs of their own sees all of them
        this.rewrite(id, mentionsIn(text).length ? text : keepMarks(this.texts.written(id) ?? '', text, named), by)
        this.wrote(id, by, true)
      },
    })
    matchFacts(doc, {
      ...host,
      file,
      all: () => this.rows(`WHERE purged = 0 AND props LIKE '%"fact":true%'`),
      read: (id) => this.texts.written(id) ?? '',
      create: (id, text, things, n) => create(id, 'Fakt.md', { fact: true }, things, text, n),
      write: (id, text, by) => {
        this.rewrite(id, text, by)
        this.wrote(id, by, true)
      },
    })
  }
  /** What tells whether the document of a note or fact may have changed since. */
  noteState = () => {
    const mine = `(props LIKE '%"noteOf":%' OR props LIKE '%"fact":true%')`, n = (q: string) => this.host.sql.exec<{ n: number }>(q).toArray()[0].n
    return `${n(`SELECT COALESCE(MAX(seq), 0) AS n FROM media_text WHERE media IN (SELECT id FROM media WHERE ${mine})`)} ${n(`SELECT COALESCE(MAX(seq), 0) AS n FROM media WHERE ${mine}`)}`
  }

  /** Puts a whole text into it, as one change. */
  private rewrite(id: string, text: string, by: string): Response | undefined {
    const doc = new Y.Doc(), row = this.texts.of(id)
    if (row?.state) Y.applyUpdate(doc, fromBase64(row.state))
    const before = Y.encodeStateVector(doc), now = doc.getText('text')
    doc.transact(() => {
      const { from, to, insert } = changeOf(now.toString(), text)
      now.delete(from, to - from)
      now.insert(from, insert)
    })
    const update = Y.encodeStateAsUpdate(doc, before)
    doc.destroy()
    const done = this.texts.change(id, update, by)
    return typeof done === 'number' ? undefined : done
  }

  // ---------------------------------------------------------------- files

  /** The signs of notes in texts used to be `<!--a1b2c3-->`. One change for each, so that nothing around them moves. */
  private newMarks() {
    for (const { props, updatedBy } of this.rows(`WHERE purged = 0 AND props LIKE '%"mark":%'`)) {
      const { on, mark } = props.comment ?? {}, old = `<!--${mark}-->`, text = on && mark ? this.texts.written(on) : undefined
      if (on && mark && text?.includes(old)) this.rewrite(on, text.replace(old, markText(mark)), updatedBy)
    }
  }
  /** A text has arrived, which is kept in the database. */
  private writtenIn(id: string, text: string): Media {
    const m = this.get(id), by = m?.createdBy ?? ''
    this.texts.seed(id, text, by)
    // exported from here once: what the notes in it say is in their signs
    const back = m && docKind(m) === 'text' ? marksIn(this.texts.written(id) ?? '') : undefined
    if (back?.notes.length) {
      this.rewrite(id, back.text, by)
      for (const n of back.notes) this.create(this.newId(), { by, at: Date.now(), name: 'Notiz.md', mime: 'text/markdown', size: 0, hash: crypto.randomUUID(), text: n.text, props: { comment: { on: id, mark: n.mark } }, links: [] })
    }
    return this.change(id, (m) => ({ ...m, ready: true, size: new TextEncoder().encode(text).byteLength, props: { ...m.props, written: true } }))!
  }

  /**
   * Texts that still lie in the bucket as files move into the database, and what was written below
   * a recording becomes a document of its own. The files stay in the bucket under `moved/`.
   * True: there is more to do.
   */
  async tidy(): Promise<boolean> {
    const { bucket } = this.host
    for (const m of this.rows(`WHERE purged = 0 AND props LIKE '%"note":%'`)) this.unfold(m)
    this.newMarks()
    const all = this.rows(`WHERE purged = 0 AND ready = 1 AND size <= ${MAX_WRITTEN} AND props NOT LIKE '%"written":true%' AND (mime LIKE 'text/%' OR name LIKE '%.md' OR name LIKE '%.markdown' OR name LIKE '%.txt' OR name LIKE '%.csv' OR name LIKE '%.tsv' OR name LIKE '%.tab')`).filter(isPlain)
    for (const m of all.slice(0, 50)) {
      const file = await bucket.get(m.id)
      if (!file && this.texts.written(m.id) === undefined) continue
      const data = file ? await file.arrayBuffer() : undefined
      if (data) await bucket.put(MOVED + m.id, data, { httpMetadata: { contentType: m.mime } })
      this.texts.seed(m.id, data ? decode(new Uint8Array(data)) : '', m.createdBy)
      this.save({ ...(this.get(m.id) ?? m), props: { ...(this.get(m.id) ?? m).props, written: true } })
      await bucket.delete(m.id)
    }
    const spoken = this.host.sql.exec<{ media: string }>(`SELECT media FROM media_text WHERE (state IS NOT NULL OR data IS NOT NULL) AND media IN (SELECT id FROM media WHERE purged = 0 AND (mime LIKE 'audio/%' OR mime LIKE 'video/%'))`).toArray()
    for (const { media } of spoken) {
      const text = this.texts.written(media) || transcriptText(this.texts.of(media)?.parts ?? []), m = this.get(media)
      if (m && text?.trim()) this.create(this.newId(), { by: m.createdBy, at: m.createdAt, name: 'Transkript.md', mime: 'text/markdown', size: 0, hash: crypto.randomUUID(), text, props: { transcriptOf: media, ...(m.props.madeBy ? { madeBy: m.props.madeBy } : {}), ...(m.props.madeWith ? { madeWith: m.props.madeWith } : {}), ...(m.props.dates ? { dates: m.props.dates } : {}) }, links: m.links.map((l) => ({ ...l, id: uid() })) })
      this.texts.drop(media)
    }
    return all.length > 50
  }

  /** The file is in the bucket: make what the devices show of it. */
  private async arrived(id: string, size: number): Promise<Media | undefined> {
    this.change(id, (m) => ({ ...m, ready: true, size }))
    return this.makePreviews(id)
  }

  /** 1600 px from the original, the smaller ones each from the next bigger. What Cloudflare Images can't read is left to a browser. */
  private async makePreviews(id: string) {
    const m = this.get(id)
    if (!m || m.preview === 'ok' || m.preview === 'self' || m.preview === 'none') return m
    const set = (preview: PreviewState, dims?: { w: number; h: number }) => this.change(id, (x) => ({ ...x, preview, ...dims }))
    if (mediaKind(m) !== 'image' || m.size > MAX_SERVER_PREVIEW) return set('client')
    try {
      const { bucket, images } = this.host
      const file = await bucket.get(id)
      if (!file) return m
      const original = await file.arrayBuffer()
      const info = await images.info(new Blob([original]).stream())
      if (!('width' in info)) return set('client')
      let from: ArrayBuffer = original
      let dims = { w: info.width, h: info.height }
      for (const px of [...PREVIEW_SIZES].reverse()) {
        const out = await images.input(new Blob([from]).stream()).transform({ width: px, height: px, fit: 'scale-down' }).output({ format: 'image/webp', quality: px === 64 ? 70 : 78 })
        from = await out.response().arrayBuffer()
        await bucket.put(previewKey(id, px), from, { httpMetadata: { contentType: 'image/webp' } })
        this.previewStored(id, px, from.byteLength)
        if (px === 1600) {
          // the preview is turned upright, the numbers of the original may not be
          const p = await images.info(new Blob([from]).stream())
          if ('width' in p && p.width > p.height !== dims.w > dims.h) dims = { w: dims.h, h: dims.w }
        }
      }
      return set('ok', dims)
    } catch (err) {
      console.error('preview', id, err)
      return set('client')
    }
  }

  /** `px` 0: the small version of a video. */
  private previewStored(id: string, px: PreviewSize | 0, size: number) {
    this.host.sql.exec('INSERT OR REPLACE INTO media_previews (media, px, size) VALUES (?, ?, ?)', id, px, size)
  }

  private async serve(request: Request, id: string, what: string): Promise<Response> {
    const { bucket } = this.host
    const m = this.get(id)
    if (!m || m.purged) return fail(404, 'Not found')
    if (what === 'original' && m.props.written) {
      const headers = { 'content-type': `${m.mime.split(';')[0]}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "sandbox; default-src 'none'", 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(m.name)}` }
      return new Response(this.texts.written(id) ?? '', { headers })
    }
    const size = Number(what) as PreviewSize
    const preview = PREVIEW_SIZES.includes(size) && m.preview !== 'self'
    const stream = what === 'stream'
    if (what !== 'original' && !stream && !PREVIEW_SIZES.includes(size)) return fail(404, 'Not found')
    const file = await bucket.get(preview ? previewKey(id, size) : stream ? streamKey(id) : id, preview ? undefined : { range: request.headers })
    if (!file) return fail(404, 'Not found')
    // previews made in a browser can be JPEG
    const mime = preview ? (file.httpMetadata?.contentType ?? 'image/webp') : stream ? 'video/mp4' : m.mime
    const headers = new Headers({ 'content-type': mime, 'cache-control': IMMUTABLE, etag: file.httpEtag, 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff', 'content-security-policy': "sandbox; default-src 'none'" })
    if (!preview) {
      const inline = INLINE.test(mime) && !new URL(request.url).searchParams.has('download')
      headers.set('content-disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(m.name)}`)
      const r = file.range as { offset?: number; length?: number } | undefined
      if (request.headers.has('range') && r) {
        const from = r.offset ?? 0, length = r.length ?? file.size - from
        headers.set('content-range', `bytes ${from}-${from + length - 1}/${file.size}`)
        headers.set('content-length', String(length))
        return new Response(file.body, { status: 206, headers })
      }
    }
    headers.set('content-length', String(file.size))
    return new Response(file.body, { headers })
  }

  // ---------------------------------------------------------------- requests: /media…

  async request(request: Request, path: string): Promise<Response> {
    const { sql, bucket } = this.host
    const url = new URL(request.url), { method } = request
    if (path === '/media' && method === 'GET') {
      const since = Number(url.searchParams.get('since') ?? 0) || 0
      // a device that has nothing yet needs none of those that are gone
      const entries = this.rows(`WHERE seq > ? ${since ? '' : 'AND purged = 0'} ORDER BY seq LIMIT ${PAGE}`, since)
      const last = sql.exec<{ n: number }>('SELECT COALESCE(MAX(seq), 0) AS n FROM media').toArray()[0].n
      const more = entries.length === PAGE
      return json({ entries, until: more ? entries[entries.length - 1].seq : last, more })
    }
    if (path === '/media/texts' && method === 'GET') return json(this.texts.since(Number(url.searchParams.get('since') ?? 0) || 0))
    const [, id, what, n] = path.match(/^\/media\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?$/) ?? []
    if (!id || !isId(id)) return fail(400, 'Bad id')

    if (!what && method === 'POST') {
      const c = (await request.json()) as MediaCreate
      if (!c.name || !c.hash) return fail(400, 'Bad entry')
      const known = this.get(id)
      // two devices that were offline came upon the same short ID: this file stays where it is, it must not take the place of the other
      if (known && !known.purged && known.hash !== c.hash && isShortId(id)) return fail(409, 'Another file has this id')
      if (known) return json({ entry: known })
      // the same file again: only what is in it is added
      const same = this.rows('WHERE hash = ? AND purged = 0 LIMIT 1', c.hash)[0]
      if (same) {
        const links = (c.links ?? []).filter((l) => !same.links.some((x) => x.thing === l.thing))
        return json({ entry: links.length || same.deletedAt ? this.change(same.id, (m) => applyPatch(m, { by: c.by, links, deleted: false }, Date.now())) : same })
      }
      if (c.props?.noteOf || c.props?.fact) this.host.noted()
      return json({ entry: this.create(id, c) })
    }
    if (!what && method === 'PATCH') {
      const patch = (await request.json()) as MediaPatch
      const m = this.unfold(this.change(id, (x) => applyPatch(x, patch, Date.now())))
      if (m?.props.noteOf || m?.props.fact) this.host.noted()
      if (m && !onlyFound(patch)) this.host.changed(id, String(patch.by ?? '').slice(0, 60))
      return m ? json({ entry: m }) : fail(404, 'Not found')
    }
    if (what === 'exif' && method === 'GET') {
      const row = sql.exec<{ data: string }>('SELECT data FROM media_exif WHERE media = ?', id).toArray()[0]
      return new Response(row?.data ?? '[]', { headers: { 'content-type': 'application/json' } })
    }
    // the whole picture for browsers that can't show the original (HEIC outside Safari); kept on the device only
    if (what === 'full' && method === 'GET') {
      const file = await bucket.get(id)
      if (!file || file.size > MAX_SERVER_PREVIEW) return fail(404, 'Not found')
      try {
        const out = await this.host.images.input(file.body).output({ format: 'image/webp', quality: 88 })
        return new Response(await out.response().arrayBuffer(), { headers: { 'content-type': 'image/webp', 'cache-control': IMMUTABLE } })
      } catch (err) {
        console.error('full', id, err)
        return fail(415, 'Not a picture')
      }
    }
    if (what && !n && method === 'GET' && what !== 'parts' && what !== 'text') return this.serve(request, id, what)

    const m = this.get(id)
    if (!m || m.purged) return fail(404, 'Not found')
    if (what === 'history' && method === 'GET') return json({ versions: this.texts.history(id) })
    if (what === 'text' && !n) {
      const res = await this.texts.request(request, id)
      if (method === 'POST' && res.ok) this.wrote(id, (url.searchParams.get('by') ?? '').slice(0, 60))
      if (method === 'POST' && (m.props.noteOf || m.props.fact)) this.host.noted(!!m.props.fact)
      return res
    }
    const meta = { httpMetadata: { contentType: m.mime } }
    // the whole file in one go
    if (what === 'file' && method === 'PUT') {
      if (m.ready) return json({ entry: m })
      const length = Number(request.headers.get('content-length'))
      if (isPlain(m) && m.size <= MAX_WRITTEN && (length || m.size === 0)) {
        const data = await request.arrayBuffer()
        if (data.byteLength <= MAX_WRITTEN) return json({ entry: this.writtenIn(id, decode(new Uint8Array(data))) })
      }
      if (!request.body || !length) return fail(411, 'Length required')
      const fixed = new FixedLengthStream(length)
      const [file] = await Promise.all([bucket.put(id, fixed.readable, meta), request.body.pipeTo(fixed.writable)])
      return json({ entry: await this.arrived(id, file.size) })
    }
    // a big file in parts: what is there already, one part, the end; `of=stream`: the small version of a video, made in a browser
    if (what === 'parts') {
      const small = url.searchParams.get('of') === 'stream'
      if (small && !isVideo(m)) return fail(400, 'Not a video')
      if (small ? m.props.video?.stream !== undefined : m.ready) return json({ entry: m, parts: [] })
      const key = small ? streamKey(id) : id
      // two devices may make it at once, and their parts don't go together
      const row = small ? `${key}#${url.searchParams.get('run')}` : id
      let up = sql.exec<{ upload: string; parts: string }>('SELECT upload, parts FROM media_uploads WHERE media = ?', row).toArray()[0]
      if (!up) {
        const { uploadId } = await bucket.createMultipartUpload(key, small ? { httpMetadata: { contentType: 'video/mp4' } } : meta)
        sql.exec('INSERT OR IGNORE INTO media_uploads (media, upload) VALUES (?, ?)', row, uploadId)
        up = { upload: uploadId, parts: '[]' }
      }
      const parts = () => JSON.parse(sql.exec<{ parts: string }>('SELECT parts FROM media_uploads WHERE media = ?', row).toArray()[0]?.parts ?? '[]') as Part[]
      if (!n && method === 'GET') return json({ parts: parts().map((p) => p.partNumber) })
      const upload = bucket.resumeMultipartUpload(key, up.upload)
      if (n && method === 'PUT') {
        const length = Number(request.headers.get('content-length'))
        if (!request.body || !length) return fail(411, 'Length required')
        const fixed = new FixedLengthStream(length)
        try {
          const [part] = await Promise.all([upload.uploadPart(Number(n), fixed.readable), request.body.pipeTo(fixed.writable)])
          sql.exec('UPDATE media_uploads SET parts = ? WHERE media = ?', JSON.stringify([...parts().filter((p) => p.partNumber !== part.partNumber), part]), row)
          return new Response(null, { status: 204 })
        } catch (err) {
          // R2 gives up unfinished uploads after a week: start again
          console.error('part', id, err)
          sql.exec('DELETE FROM media_uploads WHERE media = ?', row)
          return fail(409, 'Start again')
        }
      }
      if (!n && method === 'POST') {
        const file = await upload.complete(parts().sort((a, b) => a.partNumber - b.partNumber))
        sql.exec('DELETE FROM media_uploads WHERE media = ?', row)
        if (!small) return json({ entry: await this.arrived(id, file.size) })
        this.previewStored(id, 0, file.size)
        return json({ entry: this.change(id, (x) => ({ ...x, props: { ...x.props, video: { seconds: 0, ...x.props.video, stream: file.size } } })) })
      }
    }
    // a preview made in the browser (RAW, very big files)
    if (what === 'preview' && n && method === 'PUT') {
      const size = Number(n) as PreviewSize
      const type = request.headers.get('content-type') ?? ''
      if (!PREVIEW_SIZES.includes(size) || !/^image\/(webp|jpeg)$/.test(type)) return fail(400, 'Bad preview')
      const data = await request.arrayBuffer()
      if (data.byteLength > 1_500_000) return fail(413, 'Too large')
      await bucket.put(previewKey(id, size), data, { httpMetadata: { contentType: type } })
      this.previewStored(id, size, data.byteLength)
      const w = Number(url.searchParams.get('w')), h = Number(url.searchParams.get('h'))
      // the biggest is sent last
      return json({ entry: size === 1600 ? this.change(id, (x) => ({ ...x, preview: 'ok', ...(w && h ? { w, h } : {}) })) : this.get(id) })
    }
    return fail(404, 'Not found')
  }

  // ---------------------------------------------------------------- for the actions (src/api)

  /** The library as the actions see it: positions as in the picture people see. `store`: keeps a profile picture. */
  port(by: string, store: (data: Uint8Array, mime: string) => string | null): Library {
    const there = (id: string) => {
      const m = this.get(id)
      if (!m || m.purged) throw new Error(`no media ${id}`)
      return m
    }
    return {
      all: () => this.rows('WHERE purged = 0').map(asShown),
      change: async (id, patch) => {
        const m = there(id), out = this.change(id, (x) => applyPatch(x, { ...asStored(patch, m), by }, Date.now()))
        this.host.changed(id, by)
        return asShown(out!)
      },
      add: async ({ name, mime, data, props, links }) => {
        // the same words can be said twice: only files are known by what is in them
        const hash = props?.comment || props?.transcriptOf ? crypto.randomUUID() : hex(await crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>))
        const same = this.rows('WHERE hash = ? AND purged = 0 LIMIT 1', hash)[0]
        if (same) {
          const more = links.filter((l) => !same.links.some((x) => x.thing === l.thing))
          return asShown(more.length || same.deletedAt ? this.change(same.id, (m) => applyPatch(m, { by, links: more, deleted: false }, Date.now()))! : same)
        }
        const id = this.newId(), plain = isPlain({ name, mime }) && data.byteLength <= MAX_WRITTEN
        if (plain) {
          const m = this.create(id, { by, at: Date.now(), name, mime, size: data.byteLength, hash, props, links, text: decode(data) })
          this.host.changed(id, by)
          return asShown(m)
        }
        await this.host.bucket.put(id, data as Uint8Array<ArrayBuffer>, { httpMetadata: { contentType: mime } })
        this.create(id, { by, at: Date.now(), name, mime, size: data.byteLength, hash, props, links })
        this.host.changed(id, by)
        return asShown((await this.arrived(id, data.byteLength))!)
      },
      text: async (id) => {
        const row = this.texts.of(id)
        if (!row?.state) return row?.parts ?? null
        const doc = new Y.Doc()
        Y.applyUpdate(doc, fromBase64(row.state))
        const text = doc.getText('text').toString()
        doc.destroy()
        return [{ text }]
      },
      mentions: async () => this.texts.mentions(),
      versions: async (id) => this.texts.history(there(id).id),
      write: async (id, text) => {
        there(id)
        const no = this.rewrite(id, text, by)
        if (no) throw new Error(await no.text())
        this.wrote(id, by, true)
        if (this.get(id)?.props.noteOf || this.get(id)?.props.fact) this.host.noted()
      },
      exif: async (id) => JSON.parse(this.host.sql.exec<{ data: string }>('SELECT data FROM media_exif WHERE media = ?', id).toArray()[0]?.data ?? '[]') as ExifTag[],
      data: async (m, size) => {
        if (size === 'original' && m.props.written) return { mime: m.mime, data: new TextEncoder().encode(this.texts.written(m.id) ?? '') }
        const preview = size !== 'original' && there(m.id).preview !== 'self', file = await this.host.bucket.get(preview ? previewKey(m.id, size) : m.id)
        return file && file.size <= MAX_SERVER_PREVIEW ? { mime: preview ? (file.httpMetadata?.contentType ?? 'image/webp') : m.mime, data: new Uint8Array(await file.arrayBuffer()) } : null
      },
      cut: async (shown, at) => {
        const m = there(shown.id), file = await this.host.bucket.get(m.preview === 'self' ? m.id : previewKey(m.id, 1600))
        if (!file) throw new Error('no picture to cut from')
        const data = await file.arrayBuffer(), info = await this.host.images.info(new Blob([data]).stream())
        if (!('width' in info)) throw new Error('not a picture')
        // where it is in the picture as it is stored
        const spot = at && asStored({ by, links: [{ id: '', thing: '', shape: { t: 'circle', ...at } }] }, m).links![0], shape = spot && 'shape' in spot ? spot.shape : undefined
        const { width: w, height: h } = info, side = Math.min(w, h), c = shape ? cropSquare(shape, w, h) : { x: (w - side) / 2, y: (h - side) / 2, side }
        const turn = m.props.edits?.turn, size = Math.max(1, Math.round(Math.min(512, c.side)))
        let out = this.host.images.input(new Blob([data]).stream()).transform({ trim: { left: Math.round(c.x), top: Math.round(c.y), width: Math.floor(c.side), height: Math.floor(c.side) } })
        if (turn) out = out.transform({ rotate: turn })
        const picture = await (await out.transform({ width: size, height: size, fit: 'cover' }).output({ format: 'image/webp', quality: 74 })).response().arrayBuffer()
        const id = store(new Uint8Array(picture), 'image/webp')
        if (!id) throw new Error('the picture could not be kept')
        return id
      },
    }
  }

  // ---------------------------------------------------------------- profile pictures

  /**
   * The pictures people and organisations had before there was a library: each becomes an entry,
   * linked with whom it shows. The document keeps only the small current one (every device has it
   * offline, and the iPhone gets it), which says in `media` where it is from. Also picks up
   * pictures added later by an older app version or on the iPhone. True: there is more to do.
   */
  async adopt(doc: Y.Doc, blob: (id: string) => { mime: string; data: ArrayBuffer } | undefined): Promise<boolean> {
    const todo = this.toAdopt(doc)
    const batch = todo.slice(0, ADOPT_BATCH)
    const done: typeof batch = []
    for (let i = 0; i < batch.length; i += 6)
      await Promise.all(
        batch.slice(i, i + 6).map(async (x) => {
          const b = blob(x.id)
          if (!b) return void done.push(x) // never arrived on the server
          try {
            const hash = hex(await crypto.subtle.digest('SHA-256', b.data))
            const same = this.get(x.id) ?? this.rows('WHERE hash = ? AND purged = 0 LIMIT 1', hash)[0]
            if (same) {
              if (!same.links.some((l) => l.thing === x.thingId)) this.change(same.id, (m) => applyPatch(m, { by: x.by, links: [{ id: uid(), thing: x.thingId }] }, Date.now()))
              x.media = same.id
            } else {
              await this.host.bucket.put(x.id, b.data, { httpMetadata: { contentType: b.mime } })
              const dims = await this.dims(b.data)
              this.create(x.id, { by: x.by, at: x.at, name: `${displayName(x.thing)}.${b.mime.split('/')[1]}`, mime: b.mime, size: b.data.byteLength, hash, ...dims, props: x.source ? { source: x.source } : {}, links: [{ id: uid(), thing: x.thingId }] })
              this.change(x.id, (m) => ({ ...m, ready: true, preview: b.data.byteLength <= SELF_PREVIEW ? 'self' : 'wait' }))
              if (b.data.byteLength > SELF_PREVIEW) await this.makePreviews(x.id)
              x.media = x.id
            }
            done.push(x)
          } catch (err) {
            console.error('adopt', x.id, err)
          }
        }),
      )
    doc.transact(() => {
      for (const x of done) {
        x.info.set('media', x.media ?? '')
        // only the current one stays with the person; the others are in the library now
        if (x.media && x.thing.get('photo') !== x.id) x.info.set('deletedAt', Date.now())
      }
    })
    return todo.length > batch.length
  }
  /** Width and height; asking costs nothing. */
  private async dims(data: ArrayBuffer): Promise<{ w?: number; h?: number }> {
    try {
      const info = await this.host.images.info(new Blob([data]).stream())
      return 'width' in info ? { w: info.width, h: info.height } : {}
    } catch {
      return {}
    }
  }
  toAdopt(doc: Y.Doc) {
    const out: { thingId: string; thing: YThing; id: string; info: Y.Map<unknown>; at: number; by: string; source?: { service: string; user: string }; media?: string }[] = []
    for (const [thingId, thing] of getRoots(doc).things) {
      const photos = thing.get('photos') as Y.Map<Y.Map<unknown>> | undefined
      for (const [id, info] of photos?.entries() ?? []) {
        if (info.get('deletedAt') || info.get('media') !== undefined || !isId(id)) continue
        const source = info.get('source') as { service: string; user: string } | undefined
        out.push({ thingId, thing, id, info, at: Number(info.get('addedAt')) || Date.now(), by: String(info.get('addedBy') ?? ''), source: source && { service: source.service, user: source.user } })
      }
    }
    return out
  }
  /** The file of a picture whose small copy is gone (an old backup shows it). */
  async original(id: string): Promise<Response | undefined> {
    const m = this.get(id)
    const file = m && !m.purged ? await this.host.bucket.get(id) : null
    return file && m ? new Response(file.body, { headers: { 'content-type': m.mime, 'cache-control': IMMUTABLE } }) : undefined
  }

  // ---------------------------------------------------------------- once a day

  async daily(gzip: (data: Uint8Array) => Promise<Uint8Array>) {
    const { sql, bucket } = this.host
    for (const m of this.rows('WHERE purged = 0 AND deleted_at < ?', Date.now() - TRASH_DAYS * DAY)) {
      await bucket.delete([m.id, streamKey(m.id), ...PREVIEW_SIZES.map((s) => previewKey(m.id, s))])
      sql.exec('DELETE FROM media_exif WHERE media = ?', m.id)
      sql.exec('DELETE FROM media_previews WHERE media = ?', m.id)
      this.texts.drop(m.id)
      this.save({ ...m, purged: true, props: {}, links: [], name: '', hash: '' })
    }
    // pictures that once stood with the documents: only the kind of file says where something is shown now
    for (const m of this.rows(`WHERE purged = 0 AND props LIKE '%"doc":true%'`)) {
      const { doc, ...props } = m.props as MediaProps & { doc?: boolean }
      if (doc) this.save({ ...m, props })
    }
    // previews that were interrupted
    for (const m of this.rows(`WHERE purged = 0 AND ready = 1 AND preview = 'wait' LIMIT 50`)) await this.makePreviews(m.id)
    await this.backup(gzip)
  }

  /** All entries as one gzip'd JSON in the bucket, thinned out like the copies of the document. */
  private async backup(gzip: (data: Uint8Array) => Promise<Uint8Array>) {
    const { sql, bucket } = this.host
    // both only count up: the sum tells whether anything changed
    const last = sql.exec<{ n: number }>('SELECT COALESCE(MAX(seq), 0) AS n FROM media').toArray()[0].n + this.texts.last()
    if (!last) return
    const known: { id: number; created_at: number; key: string; seq: number }[] = []
    let cursor: string | undefined
    do {
      const page = await bucket.list({ prefix: BACKUPS, cursor })
      for (const o of page.objects) {
        const [, at, seq] = o.key.match(/(\d+)-(\d+)\.json\.gz$/) ?? []
        if (at) known.push({ id: Number(at), created_at: Number(at), key: o.key, seq: Number(seq) })
      }
      cursor = page.truncated ? page.cursor : undefined
    } while (cursor)
    if (!known.some((b) => b.seq === last)) {
      const lines: string[] = []
      for (let since = 0; ; ) {
        const entries = this.rows(`WHERE seq > ? AND purged = 0 ORDER BY seq LIMIT ${PAGE}`, since)
        if (!entries.length) break
        for (const e of entries) {
          const exif = sql.exec<{ data: string }>('SELECT data FROM media_exif WHERE media = ?', e.id).toArray()[0]?.data
          const text = this.texts.of(e.id)
          lines.push(`${JSON.stringify(e).slice(0, -1)}${exif ? `,"exif":${exif}` : ''}${text ? `,"text":${JSON.stringify(text)}` : ''}}`)
        }
        since = entries[entries.length - 1].seq
      }
      const now = Date.now(), key = `${BACKUPS}${now}-${last}.json.gz`
      await bucket.put(key, await gzip(new TextEncoder().encode(`[${lines.join(',\n')}]`)))
      known.push({ id: now, created_at: now, key, seq: last })
    }
    const keep = backupsToKeep(known, Date.now())
    const old = known.filter((b) => !keep.has(b.id)).map((b) => b.key)
    if (old.length) await bucket.delete(old)
  }

  /** all entries, also those that are gone, and their links: what has an ID */
  count = () => this.host.sql.exec<{ n: number }>('SELECT (SELECT COUNT(*) FROM media) + (SELECT COUNT(*) FROM media_links) AS n').toArray()[0].n

  stats() {
    const { sql } = this.host
    const all = sql.exec<{ n: number; pictures: number; bytes: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(mime LIKE 'image/%'), 0) AS pictures, COALESCE(SUM(size), 0) AS bytes FROM media WHERE purged = 0 AND ready = 1").toArray()[0]
    const previews = sql.exec<{ bytes: number }>('SELECT COALESCE(SUM(size), 0) AS bytes FROM media_previews').toArray()[0].bytes
    return { ...all, bytes: all.bytes + previews, limitBytes: BUCKET_FREE }
  }
}
