import { askedMakers, asShown, isPicture, isVideo, openFaces, sortTime, takenAt, type Media } from '../model/media'
import { originalsIn, spare } from '../model/copies'
import { labelIds } from '../model/mediaLabels'
import { FAR, stays, type Counts, type Find, type Found, type Piles, type PilesOf, type Rest, type Years } from '../model/mediaFar'
import { pilesOf, type GuidePhotos, type Pile } from '../model/piles'
import { parseGeo } from '../model/places'
import { fold } from '../model/text'
import { MediaStacks } from './mediaStacks'
import type { Sql, SqlValue } from './ports'

/*
 * Finds photos and videos without having all of them in memory: a page only holds the newest ones and
 * asks for the others here (src/model/mediaStore.ts). Documents and pictures of maps are not looked for,
 * they are always there.
 *
 * Two tables that can be made again at any time from the entries. They are brought up to date whenever
 * somebody asks, so a server nobody asks (the cloud) never has them.
 *
 * - find_media: when it was taken and where, its size, its words
 * - find_tags:  what it is found by: `on:` who is on it, `by:` who made it, `ask:maker` when that is still asked, `label:` and `hand:` its
 *               labels (all, and those given by hand), `unnamed`, `todo:picture`, `todo:stream`. Only
 *               of those that are not in the trash. `as:somebody/nickname`: by which one they are on it. `faces:`, `video-faces:` and `unseen`: see `tagsOf`.
 *
 * And which photos belong together: mediaStacks.ts.
 */

/** Counts up when something else is written into the tables. */
const VERSION = 6
/** Since this one the tables of mediaStacks.ts are the same: comparing all photos again would take minutes. */
const STACKS_SINCE = 5
const PAGE = 500

type Host = { sql: Sql; transaction: <T>(f: () => T) => T; rows: (where: string, ...args: SqlValue[]) => Media[]; /** the recipes and guides with their photos */ guides: () => GuidePhotos[] }
type Row = { id: string; at: number; w: number | null; h: number | null; ok: number; n: number; lng: number; lat: number }
/** Spots on it nobody said yet who or what it is (as `unnamedIn`, model/unnamed.ts). */
const unnamedOn = (m: Media) => openFaces(m).length + m.links.filter((l) => !l.thing && l.shape).length
/** Whether two long texts are the same, in a few signs. */
function hashOf(s: string) {
  let a = 0x811c9dc5, b = 5381
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193)
    b = (Math.imul(b, 33) + c) | 0
  }
  return `${s.length.toString(36)}.${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`
}

function tagsOf(m: Media): string[] {
  const out = [...m.links.filter((l) => l.thing).map((l) => `on:${l.thing}`), ...(m.props.madeBy ?? []).map((id) => `by:${id}`)]
  for (const [id, by] of labelIds(m)) out.push(`label:${id}`, ...(by === '' ? [`hand:${id}`] : []))
  for (const l of m.links) if (l.thing && l.as) out.push(`as:${l.thing}/${l.as}`)
  if (askedMakers(m).length) out.push('ask:maker')
  if (unnamedOn(m)) out.push('unnamed')
  if (m.ready && (m.preview === 'client' || m.preview === 'wait' || (m.preview === 'self' && !m.w) || (m.preview === 'none' && isVideo(m)))) out.push('todo:picture')
  if (m.ready && isVideo(m) && m.props.video?.stream === undefined) out.push('todo:stream')
  // by which version somebody looked for faces, and whether at the rest: devices look for what is left (faceScan.ts)
  if (m.ready) out.push(`${isVideo(m) ? 'video-faces' : 'faces'}:${m.props.faces ? (m.props.facesBy ?? 1) : 0}`, ...(m.props.seenBy ? [] : ['unseen']))
  if (m.ready && isPicture(m) && !m.props.dhash && (m.preview === 'ok' || m.preview === 'self')) out.push('unprinted')
  if (spare(m)) out.push('copies')
  return [...new Set(out)]
}

export class MediaFind {
  private host: Host
  private made = false
  readonly stacks: MediaStacks
  constructor(host: Host) {
    this.host = host
    this.stacks = new MediaStacks({ sql: host.sql, transaction: host.transaction, entries: (ids) => this.entries(ids) })
  }

  private make() {
    if (this.made) return
    const { sql } = this.host
    sql.exec('CREATE TABLE IF NOT EXISTS find_state (key TEXT PRIMARY KEY, value INTEGER NOT NULL) WITHOUT ROWID')
    if (this.state('version') !== VERSION) {
      sql.exec('DROP TABLE IF EXISTS find_media')
      sql.exec('DROP TABLE IF EXISTS find_tags')
      if (this.state('version') < STACKS_SINCE) this.stacks.drop()
      this.setState('seq', 0)
      this.setState('version', VERSION)
    }
    sql.exec('CREATE TABLE IF NOT EXISTS find_media (id TEXT PRIMARY KEY, at INTEGER NOT NULL, stays INTEGER NOT NULL, trash INTEGER NOT NULL, dated INTEGER NOT NULL, w INTEGER, h INTEGER, ok INTEGER NOT NULL, lng REAL, lat REAL, n INTEGER NOT NULL, unnamed INTEGER NOT NULL, words TEXT NOT NULL) WITHOUT ROWID')
    sql.exec('CREATE INDEX IF NOT EXISTS find_media_at ON find_media (stays, trash, at DESC, id)')
    sql.exec('CREATE TABLE IF NOT EXISTS find_tags (tag TEXT NOT NULL, at INTEGER NOT NULL, id TEXT NOT NULL, PRIMARY KEY (tag, at, id)) WITHOUT ROWID')
    sql.exec('CREATE INDEX IF NOT EXISTS find_tags_id ON find_tags (id)')
    this.stacks.make()
    this.made = true
  }
  private state = (key: string) => this.host.sql.exec<{ value: number }>('SELECT value FROM find_state WHERE key = ?', key).toArray()[0]?.value ?? 0
  private setState = (key: string, value: number) => void this.host.sql.exec('INSERT OR REPLACE INTO find_state (key, value) VALUES (?, ?)', key, value)

  private catching: Promise<void> | null = null
  /** Reads what changed since the last time, a part at a time so that others are answered in between. */
  ready(): Promise<void> {
    return (this.catching ??= (async () => {
      this.make()
      for (;;) {
        const list = this.host.rows(`WHERE seq > ? ORDER BY seq LIMIT ${PAGE}`, this.state('seq'))
        if (!list.length) return
        this.host.transaction(() => {
          for (const m of list) this.put(m)
          this.setState('seq', list.at(-1)!.seq)
        })
        if (list.length < PAGE) return
        await new Promise((r) => setTimeout(r))
      }
    })().finally(() => (this.catching = null)))
  }
  private put(m: Media) {
    const { sql } = this.host
    sql.exec('DELETE FROM find_tags WHERE id = ?', m.id)
    this.stacks.put(m)
    if (m.purged) return void sql.exec('DELETE FROM find_media WHERE id = ?', m.id)
    const at = sortTime(m), { w, h } = asShown(m), spot = m.props.geo ? parseGeo(m.props.geo) : undefined, stay = stays(m)
    const words = stay ? '' : fold([...originalsIn(m).map((o) => o.name), m.props.title, m.props.camera?.model, m.props.camera?.make].filter(Boolean).join(' \n'))
    sql.exec('INSERT OR REPLACE INTO find_media (id, at, stays, trash, dated, w, h, ok, lng, lat, n, unnamed, words) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', m.id, at, stay ? 1 : 0, m.deletedAt ? 1 : 0, takenAt(m).length < 10 ? Number(!!takenAt(m)) : 2, w ?? null, h ?? null, m.preview === 'ok' ? 1 : 0, spot?.[0] ?? null, spot?.[1] ?? null, m.links.length, unnamedOn(m), words)
    if (!stay && !m.deletedAt) for (const tag of tagsOf(m)) sql.exec('INSERT INTO find_tags (tag, at, id) VALUES (?, ?, ?)', tag, at, m.id)
  }

  /** The conditions of a question, and what stands in them. */
  private where(q: Find): { sql: string; args: SqlValue[] } {
    const parts = ['stays = 0', ...(q.ids && q.trash === undefined ? [] : [`trash = ${q.trash ? 1 : 0}`])], args: SqlValue[] = []
    const add = (part: string, ...a: SqlValue[]) => {
      parts.push(part)
      args.push(...a)
    }
    const tagged = 'id IN (SELECT id FROM find_tags WHERE tag IN (SELECT value FROM json_each(?)))'
    for (const any of q.tags ?? []) add(tagged, JSON.stringify(any))
    if (q.without) add(`NOT ${tagged}`, JSON.stringify(q.without))
    if (q.ids) add('id IN (SELECT value FROM json_each(?))', JSON.stringify(q.ids))
    if (q.from !== undefined) add('at >= ?', q.from)
    if (q.to !== undefined) add('at <= ?', q.to)
    if (q.ranges) add('EXISTS (SELECT 1 FROM json_each(?) AS r WHERE at BETWEEN r.value ->> 0 AND r.value ->> 1)', JSON.stringify(q.ranges))
    if (q.dated) add('dated > 0')
    if (q.spots) add('lng IS NOT NULL')
    if (q.box) add('lng BETWEEN ? AND ? AND lat BETWEEN ? AND ?', q.box[0], q.box[2], q.box[1], q.box[3])
    for (const w of q.words ?? []) add('instr(words, ?) > 0', fold(w))
    if (q.before) add('(at < ? OR (at = ? AND id > ?))', q.before[0], q.before[0], q.before[1])
    return { sql: `FROM find_media WHERE ${parts.join(' AND ')}`, args }
  }
  private slim(q: Find, most: number): Row[] {
    const { sql, args } = this.where(q)
    return this.host.sql.exec<Row>(`SELECT id, at, w, h, ok, n, lng, lat ${sql} ORDER BY at DESC, id LIMIT ?`, ...args, most).toArray()
  }
  private entries(ids: string[]): Media[] {
    const by = new Map<string, Media>()
    for (let i = 0; i < ids.length; i += 90) for (const m of this.host.rows(`WHERE id IN (${ids.slice(i, i + 90).map(() => '?').join(',')})`, ...ids.slice(i, i + 90))) by.set(m.id, m)
    return ids.flatMap((id) => by.get(id) ?? [])
  }

  /** The newest that fit. */
  find(q: Find): Found {
    const most = Math.min(q.limit ?? PAGE, FAR), rows = this.slim(q, most + 1), more = rows.length > most
    if (more) rows.pop()
    const last = rows.at(-1), { sql, args } = this.where(q)
    const all = q.count ? this.host.sql.exec<{ n: number; unnamed: number | null }>(`SELECT COUNT(*) AS n, SUM(unnamed) AS unnamed ${sql}`, ...args).toArray()[0] : undefined
    return {
      entries: this.entries(rows.map((r) => r.id)),
      ...(more && last ? { next: [last.at, last.id] } : {}),
      ...(all ? { total: all.n, unnamed: all.unnamed ?? 0 } : {}),
    }
  }
  /** All that fit, only what a grid needs to know (`SLIM`, mediaFar.ts) or a map (also `SPOT`), one after the other. */
  slimList(q: Find): (string | number)[] {
    const out: (string | number)[] = []
    for (const r of this.slim(q, 10_000_000)) {
      out.push(r.id, r.at, r.w ?? 0, r.h ?? 0, r.ok)
      if (q.spots) out.push(r.n, r.lng, r.lat)
    }
    return out
  }
  /** Of everything found by something that begins like this: how many there are, and the newest one. `q`: only among those that fit (who is on photos together with somebody). */
  counts(begins: string, q?: Find): Counts {
    const { sql, args } = q ? this.where(q) : { sql: '', args: [] }
    return this.host.sql.exec<{ tag: string; n: number; id: string; at: number }>(`SELECT tag, COUNT(*) AS n, id, MAX(at) AS at FROM find_tags WHERE ${q ? `id IN (SELECT id ${sql}) AND ` : ''}tag >= ? AND tag < ? GROUP BY tag`, ...args, begins, `${begins}\uffff`).toArray().map((r): Counts[number] => [r.tag.slice(begins.length), r.n, r.id])
  }
  /** The years something was taken in. */
  years(): Years {
    return this.host.sql.exec<{ y: string }>(`SELECT DISTINCT strftime('%Y', at / 1000, 'unixepoch') AS y FROM find_media WHERE stays = 0 AND trash = 0 AND dated > 0`).toArray().map((r) => Number(r.y)).sort((a, b) => a - b)
  }
  private piled?: { of: string; items: (string | Pile)[]; hash: string }
  /** Stacks in stacks (src/model/piles.ts), from the biggest on. `known`: what is asked for is only sent if it is something else. */
  piles({ events, front, known }: PilesOf): Piles {
    const { sql } = this.host, of = JSON.stringify([this.state('seq'), this.stacks.state(), front, events])
    if (this.piled?.of !== of) {
      const photos = sql.exec<{ id: string; at: number; dated: number; lng: number | null; lat: number | null }>('SELECT id, at, dated, lng, lat FROM find_media WHERE stays = 0 AND trash = 0').toArray()
      const linked = (id: string) => sql.exec<{ id: string }>('SELECT id FROM find_tags WHERE tag = ?', `on:${id}`).toArray().map((r) => r.id)
      const items = pilesOf({
        photos: photos.map((p) => ({ id: p.id, at: p.at, day: p.dated === 2, spot: p.lng === null || p.lat === null ? undefined : [p.lng, p.lat] })),
        series: this.stacks.series(),
        events: events.map((e) => ({ ...e, ids: linked(e.id) })),
        guides: this.host.guides(),
        better: this.stacks.better(front),
      })
      this.piled = { of, items, hash: hashOf(JSON.stringify(items)) }
    }
    const { items, hash } = this.piled!
    return known === hash ? { of: hash } : { of: hash, items }
  }
  /** What every page has: all that is no photo, and the pictures of maps. */
  rest(after: string): Rest {
    const ids = this.host.sql.exec<{ id: string }>('SELECT id FROM find_media WHERE stays = 1 AND id > ? ORDER BY id LIMIT ?', after, PAGE).toArray().map((r) => r.id)
    return { entries: this.entries(ids), ...(ids.length === PAGE ? { next: ids.at(-1)! } : {}) }
  }
}
