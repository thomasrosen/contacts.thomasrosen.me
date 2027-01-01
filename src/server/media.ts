import { applyPatch, areasOfFile, AT_ONCE_OF, asShown, asStored, cropSquare, differsInside, docKind, hasPreview, isLost, isVideo, onlyFound, PREVIEW_SIZES, TRASH_DAYS, wholeSum, type ExifTag, type Media, type MediaCreate, type MediaLink, type MediaPatch, type MediaProps, type MediaTextRow, type PreviewSize, type PreviewState, type Shape } from '../model/media'
import { ApiError, type Library } from '../api'
import { withCopy } from '../model/copies'
import { isId, isShortId, uid } from '../model/ids'
import { isAreaId, MAIN, ownAreaId, type Right } from '../model/areas/scope'
import { areasOf, areasOfEntry, displayName, getThing, liveEntry } from '../model/ops'
import * as Y from 'yjs'
import { getRoots, type YThing } from '../model/schema'
import { backupsToKeep, DAY } from './backups'
import { linkedName } from '../model/facts'
import { changeOf, decode, isPlain, keepMarks, marksIn, markText, MAX_WRITTEN, mentionsIn, withoutMarks } from '../model/writtenText'
import { transcriptText } from '../model/transcript'
import { fromBase64, MediaTexts } from './mediaText'
import { factsTable, matchFacts } from './facts'
import type { Find, Many, PilesOf, Similar } from '../model/mediaFar'
import { guideLabel, labelId } from '../model/mediaLabels'
import type { MakersOf } from '../model/makers'
import type { GuidePhotos } from '../model/piles'
import { Homes, type ServerInfo } from './homes'
import { MediaFind } from './mediaFind'
import { matchNotes, notesTable, type Origin } from './notes'
import { pack, unpack, type Packed } from './pack'
import type { ServerKind } from './kinds'
import { withIds, type NewIds } from './join'
import { rangeOf, WrongFile, type FileStore, type Part, type Seen, type Sql, type SqlValue } from './ports'

/*
 * The library of photos and files (see src/model/media.ts): entries in tables of the database,
 * files in a store of their own (at Cloudflare an R2 bucket): the original as `<id>`, its previews
 * as `preview/<px>/<id>`, the small version of a video as `stream/<id>`. The previews are made by
 * the devices, which can read far more kinds of files; here they are only kept. Texts and simple tables are no files: what they say is
 * in media_text (props.written, see src/model/writtenText.ts).
 *
 * - media:         one row per file, free props as JSON
 * - media_links:   who or what is in it, optionally where
 * - media_exif:    every tag of the file, sent only when somebody opens the list
 * - media_text:    what is written, read or said in a file, see mediaText.ts
 * - media_uploads: files that arrive in parts and are not complete yet
 * Every change gives the entry the next `seq`; a device asks for everything after the last one it
 * knows, and gets changes made meanwhile over its open connection.
 *
 * Every entry lies in areas (`props.areas`, src/model/areas): an account gets only those in an area it may
 * read, with their files, previews, texts and stacks, and changes only where it may write (`Viewer`). An entry
 * that left what somebody sees is told to their devices as `hidden`: only its id, and never as deleted, so that
 * no server deletes for all what only one may not see any more.
 */

/**
 * Who asks, where it is an account that does not see everything. Servers, this computer itself and whoever may
 * everything are asked for without one.
 */
export type Viewer = { person: string; /** the areas they may read */ reads: string[]; may: (area: string, right: Right) => boolean }
export type { Seen }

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
  homes: string | null
  away: number
}
/** how the areas of an entry stand in the database: each between spaces, so that one is found without reading the props */
const areasColumn = (m: Media) => (m.props.areas?.length ? ` ${m.props.areas.join(' ')} ` : null)
type LinkRow = { id: string; media: string; thing: string; shape: string | null; identity: string | null }

const PAGE = 500
/** the most new entries in one request */
export const BULK = 100
/** How much is sent. A browser does not let a page say `content-length`, so its own server gets `x-length`. */
const lengthOf = (request: Request) => Number(request.headers.get('content-length') ?? request.headers.get('x-length'))
const BACKUPS = 'backup/media/'
/** The documents of notes and facts. There is an index of them, so that finding them does not read every photo. */
const NOTED = `(props LIKE '%"noteOf":%' OR props LIKE '%"fact":true%')`
/** files of texts that are in the database now */
const MOVED = 'moved/'
/** a picture up to this size is its own preview (the profile pictures from before the library) */
const SELF_PREVIEW = 60_000
/** pictures taken over into the library per request */
const ADOPT_BATCH = 200
/** the most an action gets of a file */
const MOST = 20_000_000
/** so many previews are read at the same time (Cloudflare allows six) */
const AT_ONCE = 6
/** shown by the browser itself; everything else is only offered as a download */
const INLINE = /^(image\/(jpeg|png|webp|gif|avif|heic|heif|bmp|tiff)|video\/|audio\/|application\/pdf$)/
const MAX_PREVIEW = 1_500_000
const IMMUTABLE = 'private, max-age=31536000, immutable'

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
const fail = (status: number, text: string) => new Response(text, { status })
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
const streamKey = (id: string) => `stream/${id}`
const previewKey = (id: string, size: PreviewSize) => `preview/${size}/${id}`

/** The same text for the same things, in whatever order they stand. */
const canon = (x: unknown): string => JSON.stringify(x, (_, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v))
/** What is the same of an entry on every server; the rest says what the server itself has of it. */
export const contentOf = (m: Media): string =>
  canon([m.name, m.mime, m.hash, m.props, [...m.links].sort((a, b) => (a.id < b.id ? -1 : 1)), m.createdAt, m.createdBy, m.updatedAt, m.updatedBy, m.deletedAt ?? 0, !!m.purged])
/** Of two servers that have it differently everybody takes the same one. What was deleted for good since stays so. */
export const isNewer = (a: Media, b: Media) => (a.updatedAt !== b.updatedAt ? a.updatedAt > b.updatedAt : !a.purged !== !b.purged ? !!a.purged : contentOf(a) > contentOf(b))
/** An entry on its way to another server, with everything that belongs to it but files. `gone`: archives that lost it. */
export type Synced = { entry: Media; exif?: ExifTag[]; text?: MediaTextRow; gone?: string[] }
export const SYNCED = 50

export type MediaHost = {
  sql: Sql
  /** Whether this server makes entries of its own out of others (notes in a file or text); of all servers only one does, or there would be two of each. */
  leads?: boolean
  /** what this server is (kinds.ts) */
  kind?: ServerKind
  copies?: number
  /** whether it deletes originals an archive has, see homes.ts */
  files: FileStore
  /** cuts a square out of a picture (pixels), turned clockwise by `turn`: a JPEG */
  cut: (picture: Uint8Array, square: (w: number, h: number) => { x: number; y: number; side: number }, turn: number) => Promise<Uint8Array>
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
  readonly texts: MediaTexts
  private finder: MediaFind
  readonly homes: Homes
  constructor(host: MediaHost) {
    this.host = host
    this.finder = new MediaFind({ sql: host.sql, transaction: host.transaction, rows: (where, ...args) => this.rows(where, ...args), guides: (labels) => this.guides(labels), mentions: () => this.texts.mentions() })
    const { sql } = host
    sql.exec(`CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, hash TEXT NOT NULL,
      w INTEGER, h INTEGER, ready INTEGER NOT NULL DEFAULT 0, preview TEXT NOT NULL DEFAULT 'wait', props TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL, created_by TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL, deleted_at INTEGER, purged INTEGER NOT NULL DEFAULT 0)`)
    sql.exec(`CREATE INDEX IF NOT EXISTS media_seq ON media (seq)`)
    sql.exec(`CREATE INDEX IF NOT EXISTS media_hash ON media (hash)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS media_links (id TEXT PRIMARY KEY, media TEXT NOT NULL, thing TEXT NOT NULL, shape TEXT)`)
    sql.exec(`CREATE INDEX IF NOT EXISTS media_links_media ON media_links (media)`)
    if (!sql.exec<{ name: string }>(`PRAGMA table_info(media_links)`).toArray().some((c) => c.name === 'identity')) sql.exec(`ALTER TABLE media_links ADD COLUMN identity TEXT`)
    // where else the original is, see homes.ts
    if (!sql.exec<{ name: string }>(`PRAGMA table_info(media)`).toArray().some((c) => c.name === 'homes')) {
      sql.exec(`ALTER TABLE media ADD COLUMN homes TEXT`)
      sql.exec(`ALTER TABLE media ADD COLUMN away INTEGER NOT NULL DEFAULT 0`)
    }
    // the areas it lies in (NULL: the first one), and the change with which it last left one
    if (!sql.exec<{ name: string }>(`PRAGMA table_info(media)`).toArray().some((c) => c.name === 'areas')) {
      sql.exec(`ALTER TABLE media ADD COLUMN areas TEXT`)
      sql.exec(`ALTER TABLE media ADD COLUMN narrowed INTEGER NOT NULL DEFAULT 0`)
    }
    // Cloudflare counts every row that is read, and stops the server for the day when it was too many
    sql.exec(`CREATE INDEX IF NOT EXISTS media_noted ON media (seq, id) WHERE ${NOTED}`)
    this.homes = new Homes({ sql, files: host.files, kind: host.kind, copies: host.copies, transaction: host.transaction, get: (id) => this.get(id), change: (id, f) => this.change(id, f) })
    // how much the previews take in the bucket (for the statistics)
    sql.exec(`CREATE TABLE IF NOT EXISTS media_previews (media TEXT NOT NULL, px INTEGER NOT NULL, size INTEGER NOT NULL, PRIMARY KEY (media, px))`)
    sql.exec(`CREATE TABLE IF NOT EXISTS media_exif (media TEXT PRIMARY KEY, data TEXT NOT NULL)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS media_uploads (media TEXT PRIMARY KEY, upload TEXT NOT NULL, parts TEXT NOT NULL DEFAULT '[]')`)
    this.texts = new MediaTexts(host)
    notesTable(sql)
    factsTable(sql)
  }

  // ---------------------------------------------------------------- entries

  private rows(where: string, ...args: SqlValue[]): Media[] {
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
      ...(r.homes ? { homes: JSON.parse(r.homes) as string[] } : {}),
      ...(r.away ? { away: true as const } : {}),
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

  /** A number that changes with every entry and every text. */
  lastChange(): string {
    return ['media', 'media_text'].map((t) => this.host.sql.exec<{ n: number }>(`SELECT COALESCE(MAX(seq), 0) AS n FROM ${t}`).toArray()[0].n).join(' ')
  }
  private many(seen?: Seen): Many {
    const n = (q: string, ...args: SqlValue[]) => this.host.sql.exec<{ n: number }>(q, ...args).toArray()[0].n, only = seen ? [`AND ${seen.sql}`, ...seen.args] as const : ([''] as const)
    const entries = n(`SELECT COUNT(*) AS n FROM media WHERE purged = 0 ${only[0]}`, ...only.slice(1))
    return { entries, until: n('SELECT COALESCE(MAX(seq), 0) AS n FROM media'), ids: entries + n(`SELECT COUNT(*) AS n FROM media_links WHERE media IN (SELECT id FROM media WHERE purged = 0 ${only[0]})`, ...only.slice(1)) }
  }

  /** For a new entry. */
  private newId = () => uid((id) => !!this.get(id))

  /** Stores an entry with the next number and tells everybody. */
  private save(m: Media): Media {
    const { sql } = this.host
    this.host.transaction(() => {
      m = { ...m, seq: sql.exec<{ n: number }>('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM media').toArray()[0].n }
      const was = sql.exec<{ areas: string | null; narrowed: number }>('SELECT areas, narrowed FROM media WHERE id = ?', m.id).toArray()[0], now = areasOfFile(m)
      // it left an area: whoever saw it only there is told that it is hidden now
      const left = !!was && (was.areas?.trim().split(' ') ?? [MAIN]).some((a) => !now.includes(a))
      if (left) this.left.add(m.id)
      sql.exec(
        `INSERT INTO media (id, seq, name, mime, size, hash, w, h, ready, preview, props, created_at, created_by, updated_at, updated_by, deleted_at, purged, homes, away, areas, narrowed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET seq = excluded.seq, name = excluded.name, mime = excluded.mime, size = excluded.size, hash = excluded.hash, w = excluded.w, h = excluded.h,
           ready = excluded.ready, preview = excluded.preview, props = excluded.props, updated_at = excluded.updated_at, updated_by = excluded.updated_by, deleted_at = excluded.deleted_at, purged = excluded.purged, homes = excluded.homes, away = excluded.away,
           areas = excluded.areas, narrowed = excluded.narrowed`,
        m.id, m.seq, m.name, m.mime, m.size, m.hash, m.w ?? null, m.h ?? null, m.ready ? 1 : 0, m.preview, JSON.stringify(m.props), m.createdAt, m.createdBy, m.updatedAt, m.updatedBy, m.deletedAt ?? null, m.purged ? 1 : 0, m.homes?.length ? JSON.stringify(m.homes) : null, m.away ? 1 : 0,
        areasColumn(m), left ? m.seq : (was?.narrowed ?? 0),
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
    if (this.together) this.together.push(m)
    else this.tell([m])
    return m
  }
  /** changes that are told in one message at the end */
  private together?: Media[]
  /** entries that left an area with their last change */
  private left = new Set<string>()
  /** `left`: those of them that are in fewer areas than before. */
  private tell(list: Media[]) {
    const left = list.filter((m) => this.left.delete(m.id)).map((m) => m.id)
    this.host.broadcast({ media: list, ...(left.length ? { left } : {}) })
  }

  // ---- who sees and changes what (src/model/areas)

  sees = (v: Viewer | undefined, m: Media | undefined): m is Media => !!m && (!v || areasOfFile(m).some((a) => v.reads.includes(a)))
  /** Whether somebody may change it: with the right to write in one of its areas. */
  private writes = (v: Viewer | undefined, m: Media) => !v || areasOfFile(m).some((a) => v.may(a, 'write'))
  /** Out of an area takes only who moderates it, and everybody what they added themselves. */
  private takesOut = (v: Viewer | undefined, m: Media, areas = areasOfFile(m)) => !v || (!!m.createdBy && m.createdBy === v.person) || areas.every((a) => v.may(a, 'moderate'))
  /** What a viewer sees, for questions to the database (the table `media`) and about single entries. */
  seen(v: Viewer): Seen {
    const { sql } = this.host, reads = JSON.stringify(v.reads), known = new Map<string, boolean>()
    return {
      sql: `(${v.reads.includes(MAIN) ? 'areas IS NULL OR ' : ''}EXISTS (SELECT 1 FROM json_each(?) AS seen WHERE instr(areas, ' ' || seen.value || ' ') > 0))`,
      args: [reads],
      key: [...v.reads].sort().join(' '),
      has: (id) => {
        if (!known.has(id)) known.set(id, sql.exec<{ areas: string | null }>('SELECT areas FROM media WHERE id = ?', id).toArray().some((r) => (r.areas?.trim().split(' ') ?? [MAIN]).some((a) => v.reads.includes(a))))
        return known.get(id)!
      },
    }
  }
  /**
   * The areas of something new. Whoever names none puts it into the first one, or into their own where they
   * may not write there. undefined: one of them is not theirs to write in, or is no area.
   */
  private areasFor(v: Viewer | undefined, asked: unknown): string[] | undefined {
    const areas = Array.isArray(asked) ? [...new Set(asked as unknown[])] : []
    if (!areas.every(isAreaId) || areas.length > 50) return undefined
    if (!v) return areas
    if (!areas.length) {
      const own = ownAreaId(v.person)
      return v.may(MAIN, 'write') ? [] : own && v.may(own, 'write') ? [own] : undefined
    }
    return areas.every((a) => v.may(a, 'write')) ? areas : undefined
  }
  /** Whether somebody may bring a whole entry as another server has it: every change in it has to be theirs to make. */
  private maySync(v: Viewer, m: Media): boolean {
    const own = this.get(m.id)
    if (!own || own.purged) return m.purged ? !!own : areasOfFile(m).every((a) => v.may(a, 'write'))
    if (!this.sees(v, own) || !this.writes(v, own)) return false
    if (m.purged || (m.deletedAt && !own.deletedAt)) return this.takesOut(v, own)
    const was = areasOfFile(own), now = areasOfFile(m)
    return now.filter((a) => !was.includes(a)).every((a) => v.may(a, 'write')) && this.takesOut(v, own, was.filter((a) => !now.includes(a)))
  }
  /** Why somebody may not make this change; undefined: they may. */
  private refusesPatch(v: Viewer | undefined, m: Media, p: MediaPatch): string | undefined {
    const { add = [], out = [] } = p.areas ?? {}
    if (![...add, ...out].every(isAreaId)) return 'No area'
    // in no area nobody would find it again
    const stays = p.areas && ![...areasOfFile(m), ...add].some((a) => !out.includes(a)) ? 'It has to stay in one area' : undefined
    if (!v) return stays
    // what devices find by themselves (faces, colours, text) everybody may say who sees it
    if (onlyFound(p)) return undefined
    if (!this.writes(v, m)) return 'Only to be read'
    if (!add.every((a) => v.may(a, 'write'))) return 'Not an area to write in'
    if (!this.takesOut(v, m, out)) return 'Only who moderates an area takes out of it what others added'
    // into the trash it goes out of all its areas
    if (p.deleted === true && !this.takesOut(v, m)) return 'Only who moderates its areas deletes what others added'
    return stays
  }

  // ---- entries as another server has them (peers.ts)

  /** `here`: what this server has that the other one does not have yet, by entry. */
  take(list: { entry: Media; here?: { file: boolean; preview: boolean } }[]) {
    const all: Media[] = (this.together = [])
    try {
      this.host.transaction(() => {
        for (const { entry, here } of list) this.takeOne(entry, here)
      })
    } finally {
      this.together = undefined
    }
    if (all.length) this.tell(all)
  }
  private takeOne(m: Media, here?: { file: boolean; preview: boolean }) {
    const own = this.get(m.id)
    if (m.purged) return void (own && !own.purged && this.forget(m.id))
    const next: Media = { ...m, seq: own?.seq ?? 0, ...(own && here?.file ? { ready: own.ready, size: own.size, homes: own.homes, away: own.away } : {}), ...(own && here?.preview ? { preview: own.preview, w: own.w, h: own.h } : {}) }
    if (!own || JSON.stringify(own) !== JSON.stringify(next)) this.save(next)
  }
  /**
   * Entries another server has differently (peers.ts): the newer one counts. Gives how they are here now.
   * No file comes with them: whoever sends them says next what it has.
   */
  sync(list: Synced[]): Media[] {
    const { sql } = this.host, all: Media[] = (this.together = [])
    try {
      return this.host.transaction(() =>
        list.map(({ entry: m, exif, text, gone = [] }) => {
          const own = this.get(m.id)
          if (m.purged) {
            // an original that is only here is not deleted because of what another server says
            if (own && !own.purged && !isNewer(own, m) && (own.deletedAt || !own.ready || own.away || own.props.written)) this.forget(m.id)
            return this.get(m.id) ?? m
          }
          if (own?.purged && !isNewer(m, own)) return own
          const known = own?.purged ? undefined : own, best = known && !isNewer(m, known) ? known : m
          const homes = [...new Set([...(known?.homes ?? []).filter((h) => !gone.includes(h)), ...(m.homes ?? [])])], elsewhere = m.ready && !m.props.written
          const next: Media = {
            ...best,
            seq: known?.seq ?? 0,
            size: best.props.written ? best.size : known?.ready ? known.size : m.size,
            ready: !!known?.ready || m.ready,
            away: known?.ready ? known.away : elsewhere || undefined,
            homes: homes.length ? homes : undefined,
            preview: known ? known.preview : ['none', 'self'].includes(m.preview) ? m.preview : m.ready ? 'client' : 'wait',
            w: known?.w ?? m.w,
            h: known?.h ?? m.h,
          }
          if (!own || canon(own) !== canon(next)) this.save(next)
          if (exif?.length && !this.exif(m.id)) sql.exec('INSERT OR REPLACE INTO media_exif (media, data) VALUES (?, ?)', m.id, JSON.stringify(exif))
          if (text) this.texts.take({ ...text, media: m.id }, { parts: !text.parts, text: true })
          if (next.props.noteOf || next.props.fact) this.host.noted()
          return this.get(m.id)!
        }),
      )
    } finally {
      this.together = undefined
      if (all.length) this.tell(all)
    }
  }
  /** Another entry of the same file. A text is none: it may have been written on since. */
  sameFile = (m: Media): Media | undefined => (m.props.written || m.hash.length < 64 ? undefined : this.rows(`WHERE hash = ? AND id != ? AND purged = 0 AND props NOT LIKE '%"written":true%'`, m.hash, m.id).find((x) => !differsInside(m, x)))
  /** Recipes and instructions with the photos in them, or they were taken from; `labels`: those that make a text one, an app before 1.38.0 does not say. */
  private guides(labels = [labelId('recipe'), labelId('howto')]): GuidePhotos[] {
    const is = new Map(labels.map((id) => [id, 'recipe' as const])), by = new Map<string, string[]>()
    for (const { thing, media } of this.host.sql.exec<{ thing: string; media: string }>(`SELECT x.thing, x.media FROM media_mentions x CROSS JOIN media m ON m.id = x.thing WHERE m.purged = 0 AND m.deleted_at IS NULL`)) by.set(media, [...(by.get(media) ?? []), thing])
    return [...by].flatMap(([id, ids]) => {
      const m = ids.length > 1 ? this.get(id) : undefined, text = m && !m.deletedAt && !m.purged && guideLabel(m, is) && this.texts.written(id)
      return text ? [{ id, name: m.props.title || /^#\s+(.+)$/m.exec(text)?.[1].trim() || '', ids }] : []
    })
  }
  /** Entries and texts that name a file by the ID it had before. */
  renamed(ids: NewIds) {
    for (const [old] of ids) for (const m of this.rows('WHERE purged = 0 AND props LIKE ?', `%${old}%`)) {
      const props = withIds(m.props, ids)
      if (props !== m.props) this.change(m.id, (x) => ({ ...x, props: withIds(x.props, ids), updatedAt: Date.now() }))
    }
    for (const { media } of this.texts.mentions().filter((x) => ids.has(x.thing))) {
      const text = this.texts.written(media)
      if (text !== undefined) this.rewrite(media, withIds(text, ids), this.get(media)?.updatedBy ?? '')
    }
  }

  /** Gone for good: only its number stays, and where it was, so that everybody who had it hears of it. */
  forget(id: string) {
    const m = this.get(id), { sql, files } = this.host
    if (!m) return
    void files.delete(this.keysOf(id)).catch((err) => console.error('delete', id, err))
    sql.exec('DELETE FROM media_exif WHERE media = ?', id)
    sql.exec('DELETE FROM media_previews WHERE media = ?', id)
    this.texts.drop(id)
    this.save({ ...m, purged: true, props: m.props.areas ? { areas: m.props.areas } : {}, links: [], name: '', hash: '' })
  }
  /**
   * Not for this device to see any more, says the server it is signed in to: they go from here with their files.
   * No other server hears of that from here (outbox.ts), so nothing is deleted for those who still see it.
   */
  hide(ids: string[]) {
    const all: Media[] = (this.together = [])
    try {
      this.host.transaction(() => {
        for (const id of ids) if (this.get(id) && !this.get(id)!.purged) this.forget(id)
      })
    } finally {
      this.together = undefined
      if (all.length) this.tell(all)
    }
  }
  /** The entries here that lie in none of these areas. */
  outside = (areas: string[]) =>
    this.host.sql.exec<{ id: string }>(`SELECT id FROM media WHERE purged = 0 AND NOT (${areas.includes(MAIN) ? 'areas IS NULL OR ' : ''}EXISTS (SELECT 1 FROM json_each(?) AS a WHERE instr(areas, ' ' || a.value || ' ') > 0))`, JSON.stringify(areas)).toArray().map((r) => r.id)
  private keysOf = (id: string) => [id, streamKey(id), ...PREVIEW_SIZES.map((s) => previewKey(id, s))]
  entry = (id: string) => this.get(id)
  /** Under which name a file of an entry is kept: "original", "stream" or the size of a preview. */
  keyOf(id: string, what: string): string {
    const size = Number(what) as PreviewSize
    return what === 'stream' ? streamKey(id) : PREVIEW_SIZES.includes(size) && this.get(id)?.preview !== 'self' ? previewKey(id, size) : id
  }
  /** What stands in the file; undefined: it is not known here. */
  exif = (id: string) => this.host.sql.exec<{ data: string }>('SELECT data FROM media_exif WHERE media = ?', id).toArray()[0]?.data
  keepExif = (id: string, data: string) => void this.host.sql.exec('INSERT OR REPLACE INTO media_exif (media, data) VALUES (?, ?)', id, data)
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
    if (m?.props.note === undefined || this.host.leads === false) return m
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
    // the document of a note or fact lies where the note or the fact is, and goes along when that changes
    for (const m of this.rows(`WHERE purged = 0 AND (props LIKE '%"noteOf":%' OR props LIKE '%"fact":true%')`)) {
      const areas = (m.props.noteOf ? ((t) => areasOfEntry(t, liveEntry(t, m.id) ?? m.id))(getThing(doc, m.props.noteOf)) : areasOf(getThing(doc, m.id))).sort()
      if (areas.length && areas.join() !== [...areasOfFile(m)].sort().join()) this.change(m.id, (x) => ({ ...x, props: { ...x.props, areas } }))
    }
  }
  /** What tells whether the document of a note or fact may have changed since. */
  noteState = () => {
    const n = (q: string) => this.host.sql.exec<{ n: number }>(q).toArray()[0].n
    return `${n(`SELECT COALESCE(MAX(seq), 0) AS n FROM media_text WHERE media IN (SELECT id FROM media WHERE ${NOTED})`)} ${n(`SELECT COALESCE(MAX(seq), 0) AS n FROM media WHERE ${NOTED}`)}`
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
  private newMarks(since: number) {
    for (const { props, updatedBy } of this.rows(`WHERE seq > ? AND purged = 0 AND props LIKE '%"mark":%'`, since)) {
      const { on, mark } = props.comment ?? {}, old = `<!--${mark}-->`, text = on && mark ? this.texts.written(on) : undefined
      if (on && mark && text?.includes(old)) this.rewrite(on, text.replace(old, markText(mark)), updatedBy)
    }
  }
  /** A text has arrived, which is kept in the database. */
  private writtenIn(id: string, text: string): Media {
    const m = this.get(id), by = m?.createdBy ?? ''
    this.texts.seed(id, text, by)
    // exported from here once: what the notes in it say is in their signs
    const back = m && this.host.leads !== false && docKind(m) === 'text' ? marksIn(this.texts.written(id) ?? '') : undefined
    if (back?.notes.length) {
      this.rewrite(id, back.text, by)
      for (const n of back.notes) this.create(this.newId(), { by, at: Date.now(), name: 'Notiz.md', mime: 'text/markdown', size: 0, hash: crypto.randomUUID(), text: n.text, props: { comment: { on: id, mark: n.mark } }, links: [] })
    }
    return this.change(id, (m) => ({ ...m, ready: true, size: new TextEncoder().encode(text).byteLength, props: { ...m.props, written: true } }))!
  }

  /**
   * Texts that still lie in the bucket as files move into the database, and what was written below
   * a recording becomes a document of its own. The files stay in the bucket under `moved/`.
   * True: there is more to do. `since`, `texts`: only what changed after these numbers (`lastChange`).
   */
  async tidy(since = 0, texts = 0): Promise<boolean> {
    const { files } = this.host
    for (const m of this.rows(`WHERE seq > ? AND purged = 0 AND props LIKE '%"note":%'`, since)) this.unfold(m)
    this.newMarks(since)
    const all = this.rows(`WHERE seq > ? AND purged = 0 AND ready = 1 AND size <= ${MAX_WRITTEN} AND props NOT LIKE '%"written":true%' AND (mime LIKE 'text/%' OR name LIKE '%.md' OR name LIKE '%.markdown' OR name LIKE '%.txt' OR name LIKE '%.csv' OR name LIKE '%.tsv' OR name LIKE '%.tab')`, since).filter(isPlain)
    for (const m of all.slice(0, 50)) {
      const file = await files.get(m.id)
      if (!file && this.texts.written(m.id) === undefined) continue
      const data = file ? await file.arrayBuffer() : undefined
      if (data) await files.put(MOVED + m.id, data, m.mime)
      this.texts.seed(m.id, data ? decode(new Uint8Array(data)) : '', m.createdBy)
      this.save({ ...(this.get(m.id) ?? m), props: { ...(this.get(m.id) ?? m).props, written: true } })
      await files.delete([m.id])
    }
    // the text or its recording may have come last; CROSS JOIN: begins with the few that are new
    const spoken = this.host.sql.exec<{ media: string }>(
      `SELECT t.media FROM media_text t CROSS JOIN media m ON m.id = t.media WHERE t.seq > ? AND (t.state IS NOT NULL OR t.data IS NOT NULL) AND m.purged = 0 AND (m.mime LIKE 'audio/%' OR m.mime LIKE 'video/%')
       UNION ALL SELECT t.media FROM media m CROSS JOIN media_text t ON t.media = m.id WHERE m.seq > ? AND (t.state IS NOT NULL OR t.data IS NOT NULL) AND m.purged = 0 AND (m.mime LIKE 'audio/%' OR m.mime LIKE 'video/%')`,
      texts, since,
    ).toArray()
    for (const media of new Set(spoken.map((r) => r.media))) {
      const text = this.texts.written(media) || transcriptText(this.texts.of(media)?.parts ?? []), m = this.get(media)
      if (m && text?.trim()) this.create(this.newId(), { by: m.createdBy, at: m.createdAt, name: 'Transkript.md', mime: 'text/markdown', size: 0, hash: crypto.randomUUID(), text, props: { transcriptOf: media, ...(m.props.madeBy ? { madeBy: m.props.madeBy } : {}), ...(m.props.madeWith ? { madeWith: m.props.madeWith } : {}), ...(m.props.dates ? { dates: m.props.dates } : {}) }, links: m.links.map((l) => ({ ...l, id: uid() })) })
      this.texts.drop(media)
    }
    return all.length > 50
  }

  /** The file is there. Its previews come from the device that sent it, else from any other that can read it (`mend` in src/model/mediaMend.ts). */
  private arrived = (id: string, size: number) => this.change(id, (m) => ({ ...m, ready: true, away: undefined, size, preview: m.preview === 'wait' ? 'client' : m.preview }))!

  /** `px` 0: the small version of a video. */
  private previewStored(id: string, px: PreviewSize | 0, size: number) {
    this.host.sql.exec('INSERT OR REPLACE INTO media_previews (media, px, size) VALUES (?, ?, ?)', id, px, size)
  }

  private async serve(request: Request, id: string, what: string): Promise<Response> {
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
    const range = preview ? undefined : rangeOf(request.headers.get('range'))
    const file = await this.host.files.get(preview ? previewKey(id, size) : stream ? streamKey(id) : id, range)
    if (!file) return fail(404, 'Not found')
    // previews made in a browser can be JPEG
    const mime = preview ? (file.type ?? 'image/webp') : stream ? 'video/mp4' : m.mime
    const headers = new Headers({ 'content-type': mime, 'cache-control': IMMUTABLE, etag: file.etag, 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff', 'content-security-policy': "sandbox; default-src 'none'" })
    if (!preview) {
      const asked = new URL(request.url).searchParams, inline = INLINE.test(mime) && !asked.has('download'), name = m.props.copies?.find((x) => x.id === asked.get('copy'))?.name ?? m.name
      headers.set('content-disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`)
      if (range) {
        const from = 'suffix' in range ? Math.max(0, file.size - range.suffix) : range.offset
        const length = Math.min('suffix' in range ? range.suffix : (range.length ?? Infinity), file.size - from)
        headers.set('content-range', `bytes ${from}-${from + length - 1}/${file.size}`)
        headers.set('content-length', String(length))
        return new Response(file.body, { status: 206, headers })
      }
    }
    headers.set('content-length', String(file.size))
    return new Response(file.body, { headers })
  }

  // ---------------------------------------------------------------- requests: /media…

  /** `v`: who asks, where it is an account that does not see everything. */
  async request(request: Request, path: string, v?: Viewer): Promise<Response> {
    const { sql, files } = this.host
    const url = new URL(request.url), { method } = request, seen = v && this.seen(v)
    // `only`: just what lies in these areas, for a device that may see them since a moment ago
    const only = (url.searchParams.get('only') ?? '').split(',').filter(isAreaId), within = only.length ? [`AND EXISTS (SELECT 1 FROM json_each(?) AS o WHERE (areas IS NULL AND o.value = '${MAIN}') OR instr(areas, ' ' || o.value || ' ') > 0)`, JSON.stringify(only)] : ['']
    if (path === '/media' && method === 'GET') {
      const since = Number(url.searchParams.get('since') ?? 0) || 0
      // a device that has nothing yet needs none of those that are gone
      const rows = this.rows(`WHERE seq > ? ${since ? '' : 'AND purged = 0'} ${within[0]} ORDER BY seq LIMIT ${PAGE}`, since, ...within.slice(1))
      const last = sql.exec<{ n: number }>('SELECT COALESCE(MAX(seq), 0) AS n FROM media').toArray()[0].n
      const more = rows.length === PAGE, until = more ? rows[rows.length - 1].seq : last
      // what left an area since, and is in none any more that this one sees
      const hidden = seen && since && !only.length ? sql.exec<{ id: string }>(`SELECT id FROM media WHERE seq > ? AND seq <= ? AND narrowed > ? AND NOT ${seen.sql}`, since, until, since, ...seen.args).toArray().map((r) => r.id) : []
      return json({ entries: rows.filter((m) => this.sees(v, m)), until, more, ...(hidden.length ? { hidden } : {}), sees: v ? v.reads : null })
    }
    if (path === '/media/many') return json(this.many(seen))
    if (path.startsWith('/media/find')) {
      await this.finder.ready()
      if (path === '/media/find' && method === 'POST') return json(this.finder.find((await request.json()) as Find, seen))
      if (path === '/media/find/slim' && method === 'POST') return json(this.finder.slimList((await request.json()) as Find, seen))
      if (path === '/media/find/more' && method === 'POST') return json(this.finder.more((await request.json()) as Find, seen))
      if (path === '/media/find/counts') return json(this.finder.counts(url.searchParams.get('of') ?? '', method === 'POST' ? ((await request.json()) as Find) : undefined, seen))
      if (path === '/media/find/stacks' && method === 'POST') {
        const { front = [], known } = (await request.json()) as { front?: string[]; known?: string }
        return json(this.finder.stacks.stacks(front, known, seen))
      }
      if (path === '/media/find/piles' && method === 'POST') return json(await this.finder.piles((await request.json()) as PilesOf, seen))
      if (path === '/media/find/similar' && method === 'POST') return json(this.finder.stacks.similar((await request.json()) as Similar, seen))
      if (path === '/media/find/makers' && method === 'POST') return json(await this.finder.makers((await request.json()) as MakersOf, seen))
      if (path === '/media/find/dates') return json(await this.finder.stacks.dated(seen))
      if (path === '/media/find/years') return json(this.finder.years(seen))
      if (path === '/media/find/rest') return json(this.finder.rest(url.searchParams.get('after') ?? '', seen))
      return fail(404, 'Not found')
    }
    const elsewhere = await this.homes.request(request, path, seen?.has)
    if (elsewhere) return elsewhere
    if (path === '/media/sync' && method === 'POST') {
      const { entries = [], servers = [] } = (await request.json()) as { entries?: Synced[]; servers?: ServerInfo[] }
      if (!Array.isArray(entries) || entries.length > SYNCED || !entries.every(({ entry: m }) => m && isId(m.id) && (m.purged || (m.name && m.hash && m.props && Array.isArray(m.links))))) return fail(400, 'Bad list')
      for (const s of servers) if (s.id && s.name && ['archive', 'relay', 'device'].includes(s.kind) && Number.isFinite(s.seenAt)) this.homes.heard({ ...s, seenAt: Math.min(s.seenAt, Date.now()) })
      // whole entries of somebody who may not everything: only where they may make each change in them; the rest is answered as it is here
      const [ok, no] = v ? [entries.filter((e) => this.maySync(v, e.entry)), entries.filter((e) => !this.maySync(v, e.entry))] : [entries, []]
      return json({ entries: [...this.sync(v ? ok.map((e) => ({ ...e, entry: { ...e.entry, ...(this.get(e.entry.id) ? {} : { createdBy: v.person }) } })) : ok), ...no.flatMap((e) => (this.sees(v, this.get(e.entry.id)) ? [this.get(e.entry.id)!] : []))] })
    }
    // which of these are here, and not for whoever asks to see
    if (path === '/media/hidden' && method === 'POST') {
      const ids = (await request.json()) as string[]
      if (!Array.isArray(ids) || ids.length > PAGE || !ids.every((x) => typeof x === 'string' && isId(x))) return fail(400, 'Bad list')
      return json({
        hidden: ids.filter((x) => {
          const m = this.get(x)
          return !!v && !!m && !m.purged && !this.sees(v, m)
        }),
      })
    }
    if (path === '/media/bulk' && method === 'POST') return this.bulk((await request.json()) as (MediaCreate & { id: string })[], v)
    if (path === '/media/texts' && method === 'GET') {
      const among = only.length ? new Set(sql.exec<{ id: string }>(`SELECT id FROM media WHERE purged = 0 ${within[0]}`, ...within.slice(1)).toArray().map((r) => r.id)) : undefined
      return json(this.texts.since(Number(url.searchParams.get('since') ?? 0) || 0, seen || among ? (id) => (!seen || seen.has(id)) && (!among || among.has(id)) : undefined))
    }
    if (path === '/media/previews' && method === 'PUT') return this.takePreviews(await request.arrayBuffer(), seen)
    if (path === '/media/previews' && method === 'POST') return this.previews(Number(url.searchParams.get('size') ?? 64), (await request.json()) as string[], seen)
    const [, id, what, n] = path.match(/^\/media\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?$/) ?? []
    if (!id || !isId(id)) return fail(400, 'Bad id')

    if (!what && method === 'POST') {
      const made = this.arrives(id, (await request.json()) as MediaCreate, v)
      return typeof made === 'number' ? fail(made, made === 409 ? 'Another file has this id' : made === 403 ? 'Not an area to write in' : 'Bad entry') : json({ entry: made })
    }
    // what somebody does not see is not there for them
    const m = this.get(id)
    if (v && (!this.sees(v, m) || m.purged)) return fail(404, 'Not found')
    if (!what && method === 'PATCH') {
      const patch = { ...((await request.json()) as MediaPatch), ...(v ? { by: v.person } : {}) }
      if (!m || m.purged) return fail(404, 'Not found')
      const no = this.refusesPatch(v, m, patch)
      if (no) return fail(/area$/.test(no) ? 400 : 403, no)
      const now = this.unfold(this.change(id, (x) => applyPatch(x, patch, Date.now())))
      if (now?.props.noteOf || now?.props.fact) this.host.noted()
      if (now && !onlyFound(patch)) this.host.changed(id, String(patch.by ?? '').slice(0, 60))
      return now ? json({ entry: now }) : fail(404, 'Not found')
    }
    if (what === 'exif' && method === 'GET') {
      const row = sql.exec<{ data: string }>('SELECT data FROM media_exif WHERE media = ?', id).toArray()[0]
      return new Response(row?.data ?? '[]', { headers: { 'content-type': 'application/json' } })
    }
    if (what && !n && method === 'GET' && what !== 'parts' && what !== 'text' && what !== 'history') return this.serve(request, id, what)

    if (!m || m.purged) return fail(404, 'Not found')
    if (what === 'history' && method === 'GET') return json({ versions: this.texts.history(id) })
    // what is read in a file devices find by themselves; writing in it, sending it and what follows only who may change it
    const found = (what === 'text' && method === 'PUT') || what === 'preview' || (what === 'parts' && url.searchParams.get('of') === 'stream')
    if (v && method !== 'GET' && !found && !this.writes(v, m)) return fail(403, 'Only to be read')
    if (what === 'text' && !n) {
      const res = await this.texts.request(request, id)
      if (method === 'POST' && res.ok) this.wrote(id, v?.person ?? (url.searchParams.get('by') ?? '').slice(0, 60))
      if (method === 'POST' && (m.props.noteOf || m.props.fact)) this.host.noted(!!m.props.fact)
      return res
    }
    // the whole file in one go
    if (what === 'file' && method === 'PUT') {
      if (m.ready && !isLost(m)) return json({ entry: m })
      const length = lengthOf(request)
      if (isPlain(m) && m.size <= MAX_WRITTEN && (length || m.size === 0)) {
        const data = await request.arrayBuffer()
        if (data.byteLength <= MAX_WRITTEN) return json({ entry: this.writtenIn(id, decode(new Uint8Array(data))) })
      }
      if (!request.body || !length) return fail(411, 'Length required')
      try {
        // the device deletes its own file after this: what is kept has to be exactly that one
        const file = await files.receive(id, request.body, length, m.mime, wholeSum(m))
        return json({ entry: this.arrived(id, file.size) })
      } catch (err) {
        if (!(err instanceof WrongFile)) throw err
        console.error('file', id, err)
        return fail(409, 'This is not the file it was said to be')
      }
    }
    // a big file in parts: what is there already, one part, the end; `of=stream`: the small version of a video, made in a browser
    if (what === 'parts') {
      const small = url.searchParams.get('of') === 'stream'
      if (small && !isVideo(m)) return fail(400, 'Not a video')
      // an entry from another server says how big it is before it is here
      if (small ? m.props.video?.stream !== undefined && (!m.props.video.stream || !!(await files.get(streamKey(id), { offset: 0, length: 1 }))) : m.ready && !isLost(m)) return json({ entry: m, parts: [] })
      const key = small ? streamKey(id) : id
      // two devices may make it at once, and their parts don't go together
      const row = small ? `${key}#${url.searchParams.get('run')}` : id
      let up = sql.exec<{ upload: string; parts: string }>('SELECT upload, parts FROM media_uploads WHERE media = ?', row).toArray()[0]
      if (!up) {
        const upload = await files.startParts(key, small ? 'video/mp4' : m.mime)
        sql.exec('INSERT OR IGNORE INTO media_uploads (media, upload) VALUES (?, ?)', row, upload)
        up = { upload, parts: '[]' }
      }
      const parts = () => JSON.parse(sql.exec<{ parts: string }>('SELECT parts FROM media_uploads WHERE media = ?', row).toArray()[0]?.parts ?? '[]') as Part[]
      if (!n && method === 'GET') return json({ parts: parts().map((p) => p.partNumber) })
      if (n && method === 'PUT') {
        const length = lengthOf(request)
        if (!request.body || !length) return fail(411, 'Length required')
        try {
          const part = await files.putPart(key, up.upload, Number(n), request.body, length)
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
        const file = await files.endParts(key, up.upload, parts().sort((a, b) => a.partNumber - b.partNumber))
        sql.exec('DELETE FROM media_uploads WHERE media = ?', row)
        if (!small && file.size !== m.size) {
          // a part is missing: from the beginning
          await files.delete([key])
          return fail(409, 'This is not the whole file')
        }
        if (!small) return json({ entry: this.arrived(id, file.size) })
        this.previewStored(id, 0, file.size)
        return json({ entry: this.change(id, (x) => ({ ...x, props: { ...x.props, video: { seconds: 0, ...x.props.video, stream: file.size } } })) })
      }
    }
    // a preview, made on a device
    if (what === 'preview' && n && method === 'PUT') {
      const size = Number(n) as PreviewSize
      const type = request.headers.get('content-type') ?? ''
      if (!PREVIEW_SIZES.includes(size) || !/^image\/(webp|jpeg)$/.test(type)) return fail(400, 'Bad preview')
      const data = await request.arrayBuffer()
      if (data.byteLength > MAX_PREVIEW) return fail(413, 'Too large')
      return json({ entry: await this.takePreview(id, size, data, type, Number(url.searchParams.get('w')), Number(url.searchParams.get('h'))) })
    }
    return fail(404, 'Not found')
  }

  /** A new entry from a device or another server; the known one if the same file is here. A number: refused. */
  private arrives(id: string, c: MediaCreate, v?: Viewer): Media | number {
    if (!c.name || !c.hash) return 400
    const areas = this.areasFor(v, c.props?.areas)
    if (!areas) return 403
    // who it is from says the account, not the device
    if (v) c = { ...c, by: v.person }
    c = { ...c, props: { ...c.props, areas: areas.length ? areas : undefined } }
    const known = this.get(id)
    // two devices that were offline came upon the same short ID: this file stays where it is, it must not take the place of the other
    if (known && !known.purged && ((known.hash !== c.hash && isShortId(id)) || !this.sees(v, known))) return 409
    if (known) return known
    // the same file again: only what is in it is added, and it lies in the areas of both. What somebody may not change stays as it is, and theirs becomes one of its own
    const same = this.rows('WHERE hash = ? AND purged = 0', c.hash).find((x) => !differsInside(c, x) && this.writes(v, x))
    if (same) {
      const links = (c.links ?? []).filter((l) => !same.links.some((x) => x.thing === l.thing)), copies = isLost(same) ? undefined : withCopy(same, c, uid())
      const add = (areas.length ? areas : v ? [MAIN] : []).filter((a) => !areasOfFile(same).includes(a))
      return links.length || same.deletedAt || copies || add.length ? this.change(same.id, (m) => applyPatch(m, { by: c.by, links, ...(copies ? { props: { copies } } : {}), ...(add.length ? { areas: { add } } : {}), deleted: false }, Date.now()))! : same
    }
    if (c.props?.noteOf || c.props?.fact) this.host.noted()
    return this.create(id, c)
  }
  /** Many new entries at once, from an archive that reads a folder. */
  private bulk(list: (MediaCreate & { id: string })[], v?: Viewer): Response {
    if (!Array.isArray(list) || list.length > BULK || !list.every((c) => isId(c.id))) return fail(400, 'Bad list')
    const all: Media[] = (this.together = [])
    try {
      return json({ entries: this.host.transaction(() => list.map(({ id, ...c }) => this.arrives(id, c, v))) })
    } finally {
      this.together = undefined
      if (all.length) this.tell(all)
    }
  }

  private async takePreview(id: string, size: PreviewSize, data: ArrayBuffer | Uint8Array, type: string, w: number, h: number) {
    await this.host.files.put(previewKey(id, size), data, type)
    this.previewStored(id, size, data.byteLength)
    // the biggest is sent last
    return size === 1600 ? this.change(id, (x) => ({ ...x, preview: 'ok', ...(w && h ? { w, h } : {}) })) : this.get(id)
  }
  /** Made here, and stored already. */
  previewsMade = (id: string, w: number, h: number) => void this.change(id, (x) => ({ ...x, preview: 'ok', w, h }))
  /** Previews of several pictures at once, from an archive: each named "id/size/width/height", the biggest of a picture last. Gives the pictures that have all now. */
  private async takePreviews(all: ArrayBuffer, seen?: Seen): Promise<Response> {
    const by = new Map<string, Packed[]>(), done: string[] = []
    for (const p of unpack(all)) by.set(p.id.split('/')[0], [...(by.get(p.id.split('/')[0]) ?? []), p])
    const left = [...by]
    const lane = async () => {
      for (let next = left.pop(); next; next = left.pop()) {
        const [id, mine] = next, m = this.get(id)
        if (!m || m.purged || seen?.has(id) === false) continue
        for (const { id: name, type, data } of mine) {
          const [, px, w, h] = name.split('/').map(Number)
          if (!PREVIEW_SIZES.includes(px as PreviewSize) || !/^image\/(webp|jpeg)$/.test(type) || data.byteLength > MAX_PREVIEW) continue
          await this.takePreview(id, px as PreviewSize, data, type, w, h)
          if (px === 1600) done.push(id)
        }
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, lane))
    return json({ done })
  }

  /** Previews of many pictures in one answer. Those that are missing are left out. */
  private async previews(size: number, ids: string[], seen?: Seen): Promise<Response> {
    const most = AT_ONCE_OF[size as PreviewSize] ?? 0
    if (!Array.isArray(ids) || ids.length > most || !ids.every((id) => typeof id === 'string' && isId(id))) return fail(400, 'Bad list')
    const found: Packed[] = [], left = [...new Set(ids)]
    const lane = async () => {
      for (let id = left.pop(); id; id = left.pop()) {
        const file = this.get(id)?.preview === 'ok' && seen?.has(id) !== false ? await this.host.files.get(previewKey(id, size as PreviewSize)) : null
        if (file) found.push({ id, type: file.type ?? 'image/webp', data: new Uint8Array(await file.arrayBuffer()) })
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, lane))
    return new Response(pack(found), { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' } })
  }

  // ---------------------------------------------------------------- for the actions (src/api)

  /** The library as the actions see it: positions as in the picture people see. `store`: keeps a profile picture. */
  /** `v`: the person the key acts as, where they don't see everything: only what lies in their areas, changed only where they may. */
  port(by: string, store: (data: Uint8Array, mime: string) => string | null, v?: Viewer): Library {
    const seen = v && this.seen(v)
    const there = (id: string) => {
      const m = this.get(id)
      if (!m || m.purged || !this.sees(v, m)) throw new Error(`no media ${id}`)
      return m
    }
    const mine = (m: Media) => {
      if (!this.writes(v, m)) throw new ApiError('permission', `"${m.props.title || m.name}" lies in areas you may only read.`)
      return m
    }
    return {
      all: () => this.rows('WHERE purged = 0').filter((m) => this.sees(v, m)).map(asShown),
      change: async (id, patch) => {
        const m = there(id), stored = { ...asStored(patch, m), by }, no = this.refusesPatch(v, m, stored)
        if (no) throw new ApiError(/area$/.test(no) ? 'input' : 'permission', `${no}.`)
        const out = this.change(id, (x) => applyPatch(x, stored, Date.now()))
        this.host.changed(id, by)
        return asShown(out!)
      },
      add: async ({ name, mime, data, props, links }) => {
        const areas = this.areasFor(v, props?.areas)
        if (!areas) throw new ApiError('permission', 'One of these areas is not there, or you may not write in it.')
        props = { ...props, areas: areas.length ? areas : undefined }
        // the same words can be said twice: only files are known by what is in them
        const hash = props?.comment || props?.transcriptOf ? crypto.randomUUID() : hex(await crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>))
        // the same file is there: it lies in the areas of both then; what somebody may only read stays as it is
        const same = this.rows('WHERE hash = ? AND purged = 0', hash).find((x) => this.writes(v, x))
        if (same) {
          const more = links.filter((l) => !same.links.some((x) => x.thing === l.thing)), copies = isLost(same) ? undefined : withCopy(same, { name, at: Date.now(), by }, uid())
          const add = (areas.length ? areas : v ? [MAIN] : []).filter((a) => !areasOfFile(same).includes(a))
          if (isLost(same)) {
            await this.host.files.put(same.id, data, same.mime)
            this.arrived(same.id, data.byteLength)
          }
          return asShown(more.length || same.deletedAt || copies || add.length ? this.change(same.id, (m) => applyPatch(m, { by, links: more, ...(copies ? { props: { copies } } : {}), ...(add.length ? { areas: { add } } : {}), deleted: false }, Date.now()))! : this.get(same.id)!)
        }
        const id = this.newId(), plain = isPlain({ name, mime }) && data.byteLength <= MAX_WRITTEN
        if (plain) {
          const m = this.create(id, { by, at: Date.now(), name, mime, size: data.byteLength, hash, props, links, text: decode(data) })
          this.host.changed(id, by)
          return asShown(m)
        }
        await this.host.files.put(id, data, mime)
        this.create(id, { by, at: Date.now(), name, mime, size: data.byteLength, hash, props, links })
        this.host.changed(id, by)
        return asShown(this.arrived(id, data.byteLength))
      },
      text: async (id) => {
        if (seen?.has(id) === false) return null
        const row = this.texts.of(id)
        if (!row?.state) return row?.parts ?? null
        const doc = new Y.Doc()
        Y.applyUpdate(doc, fromBase64(row.state))
        const text = doc.getText('text').toString()
        doc.destroy()
        return [{ text }]
      },
      dated: async () => (await this.finder.ready(), this.finder.stacks.dated(seen)),
      piles: async (q) => (await this.finder.ready(), (await this.finder.piles(q, seen)).items!),
      mentions: async () => this.texts.mentions().filter((x) => !seen || seen.has(x.media)),
      reading: async (words) => this.texts.reading(words).filter((id) => !seen || seen.has(id)),
      versions: async (id) => this.texts.history(there(id).id),
      write: async (id, text) => {
        mine(there(id))
        const no = this.rewrite(id, text, by)
        if (no) throw new Error(await no.text())
        this.wrote(id, by, true)
        if (this.get(id)?.props.noteOf || this.get(id)?.props.fact) this.host.noted()
      },
      exif: async (id) => JSON.parse(this.host.sql.exec<{ data: string }>('SELECT data FROM media_exif WHERE media = ?', there(id).id).toArray()[0]?.data ?? '[]') as ExifTag[],
      data: async (m, size) => {
        there(m.id)
        if (size === 'original' && m.props.written) return { mime: m.mime, data: new TextEncoder().encode(this.texts.written(m.id) ?? '') }
        const preview = size !== 'original' && there(m.id).preview === 'ok'
        // no device has made a preview yet: the file itself, if it is a picture everybody can read
        if (size !== 'original' && !preview && !/^image\/(jpeg|png|webp|gif)$/.test(m.mime)) return null
        const file = await this.host.files.get(preview ? previewKey(m.id, size) : m.id)
        return file && file.size <= MOST ? { mime: preview ? (file.type ?? 'image/webp') : m.mime, data: new Uint8Array(await file.arrayBuffer()) } : null
      },
      cut: async (shown, at) => {
        const m = there(shown.id), file = await this.host.files.get(m.preview === 'ok' ? previewKey(m.id, 1600) : m.id)
        if (!file || file.size > MOST) throw new Error('no picture to cut from')
        // where it is in the picture as it is stored
        const spot = at && asStored({ by, links: [{ id: '', thing: '', shape: { t: 'circle', ...at } }] }, m).links![0], shape: Shape | undefined = spot && 'shape' in spot ? spot.shape : undefined
        const square = (w: number, h: number) => (shape ? cropSquare(shape, w, h) : { x: (w - Math.min(w, h)) / 2, y: (h - Math.min(w, h)) / 2, side: Math.min(w, h) })
        const id = store(await this.host.cut(new Uint8Array(await file.arrayBuffer()), square, m.props.edits?.turn ?? 0), 'image/jpeg')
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
              await this.host.files.put(x.id, b.data, b.mime)
              this.create(x.id, { by: x.by, at: x.at, name: `${displayName(x.thing)}.${b.mime.split('/')[1]}`, mime: b.mime, size: b.data.byteLength, hash, props: x.source ? { source: x.source } : {}, links: [{ id: uid(), thing: x.thingId }] })
              this.change(x.id, (m) => ({ ...m, ready: true, preview: b.data.byteLength <= SELF_PREVIEW ? 'self' : 'client' }))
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
    const file = m && !m.purged ? await this.host.files.get(id) : null
    return file && m ? new Response(file.body, { headers: { 'content-type': m.mime, 'cache-control': IMMUTABLE } }) : undefined
  }

  // ---------------------------------------------------------------- once a day

  async daily(gzip: (data: Uint8Array<ArrayBuffer>) => Promise<Uint8Array>) {
    const { sql, files } = this.host
    for (const m of this.rows('WHERE purged = 0 AND deleted_at < ?', Date.now() - TRASH_DAYS * DAY)) {
      await files.delete([m.id, streamKey(m.id), ...PREVIEW_SIZES.map((s) => previewKey(m.id, s))])
      sql.exec('DELETE FROM media_exif WHERE media = ?', m.id)
      sql.exec('DELETE FROM media_previews WHERE media = ?', m.id)
      this.texts.drop(m.id)
      this.save({ ...m, purged: true, props: m.props.areas ? { areas: m.props.areas } : {}, links: [], name: '', hash: '' })
    }
    // pictures that once stood with the documents: only the kind of file says where something is shown now
    for (const m of this.rows(`WHERE purged = 0 AND props LIKE '%"doc":true%'`)) {
      const { doc, ...props } = m.props as MediaProps & { doc?: boolean }
      if (doc) this.save({ ...m, props })
    }
    // the server used to make the previews: what it did not get to is left to the devices
    for (const m of this.rows(`WHERE purged = 0 AND ready = 1 AND preview = 'wait' LIMIT 500`)) this.save({ ...m, preview: 'client' })
    await this.backup(gzip)
  }

  /** All entries as one gzip'd JSON in the bucket, thinned out like the copies of the document. */
  async backup(gzip: (data: Uint8Array<ArrayBuffer>) => Promise<Uint8Array>) {
    const { sql, files } = this.host
    // both only count up: the sum tells whether anything changed
    const last = sql.exec<{ n: number }>('SELECT COALESCE(MAX(seq), 0) AS n FROM media').toArray()[0].n + this.texts.last()
    if (!last) return
    const known: { id: number; created_at: number; key: string; seq: number }[] = []
    for (const key of await files.list(BACKUPS)) {
      const [, at, seq] = key.match(/(\d+)-(\d+)\.json\.gz$/) ?? []
      if (at) known.push({ id: Number(at), created_at: Number(at), key, seq: Number(seq) })
    }
    if (!known.some((b) => b.seq === last)) {
      const lines: string[] = []
      for (let since = 0; ; ) {
        const entries = this.rows(`WHERE seq > ? AND purged = 0 ORDER BY seq LIMIT ${PAGE}`, since)
        if (!entries.length) break
        for (const e of entries) {
          const exif = sql.exec<{ data: string }>('SELECT data FROM media_exif WHERE media = ?', e.id).toArray()[0]?.data
          const text = this.texts.short(e.id)
          lines.push(`${JSON.stringify(e).slice(0, -1)}${exif ? `,"exif":${exif}` : ''}${text ? `,"text":${JSON.stringify(text)}` : ''}}`)
        }
        since = entries[entries.length - 1].seq
      }
      const now = Date.now(), key = `${BACKUPS}${now}-${last}.json.gz`
      await files.put(key, await gzip(new TextEncoder().encode(`[${lines.join(',\n')}]`)))
      known.push({ id: now, created_at: now, key, seq: last })
    }
    const keep = backupsToKeep(known, Date.now())
    const old = known.filter((b) => !keep.has(b.id)).map((b) => b.key)
    if (old.length) await files.delete(old)
  }

  /** All entries, also those that are gone, and their links: what has an ID. At least so many, 0 only for none: counting them would read them all. */
  count = () => this.host.sql.exec<{ n: number }>('SELECT (SELECT COALESCE(MAX(rowid), 0) FROM media) + (SELECT COALESCE(MAX(rowid), 0) FROM media_links) AS n').toArray()[0].n

  stats() {
    const { sql } = this.host
    // all in one go: every row that is read counts. Originals only an archive has take no room here
    const { away, videos, ...all } = sql.exec<{ n: number; pictures: number; bytes: number; away: number; videos: number }>(
      `SELECT COALESCE(SUM(ready), 0) AS n, COALESCE(SUM(ready = 1 AND mime LIKE 'image/%'), 0) AS pictures, COALESCE(SUM(ready * size), 0) AS bytes, COALESCE(SUM(ready * away * size), 0) AS away,
         COALESCE(SUM(CASE WHEN props LIKE '%"stream":%' THEN json_extract(props, '$.video.stream') END), 0) AS videos FROM media WHERE purged = 0`,
    ).toArray()[0], originals = all.bytes - away
    const previews = sql.exec<{ bytes: number }>('SELECT COALESCE(SUM(size), 0) AS bytes FROM media_previews').toArray()[0].bytes + videos
    return { ...all, originals, previews, bytes: originals + previews }
  }
}
