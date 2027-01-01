import { askedMakers, asShown, docKind, isNote, isPicture, isVideo, openFaces, sortTime, takenAt, type Media } from '../model/media'
import { originalsIn, spare } from '../model/copies'
import { COLOR_LABELS, labelIds } from '../model/mediaLabels'
import { FAR, stays, type Counts, type Find, type Found, type More, type Piles, type PilesOf, type Rest, type Years } from '../model/mediaFar'
import { pilesOf, scopeKey, type GuidePhotos, type Pile, type PileType } from '../model/piles'
import { guessMakers, makerGroups, traitsOf, type MakerGroup, type MakersOf, type MakerTraits } from '../model/makers'
import { parseGeo } from '../model/places'
import { isShot } from '../model/screenshots'
import { fold } from '../model/text'
import { MediaStacks } from './mediaStacks'
import type { Seen, Sql, SqlValue } from './ports'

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
 * - find_about: for the stacks (src/model/piles.ts), also of files: when and where, what kind of file, what it is called and what is
 *               known of it (`aboutText`). Only from when somebody asks for stacks, and brought up to date by itself: a cloud
 *               pays for every row that is read or written, so this one has no index and is all that is read for them.
 * - find_maker: what tells who probably took it (src/model/makers.ts), in the same way only from when somebody asks.
 *
 * And which photos belong together: mediaStacks.ts.
 */

/** Counts up when something else is written into the tables. */
const VERSION = 6
/** Since this one the tables of mediaStacks.ts are the same: comparing all photos again would take minutes. */
const STACKS_SINCE = 5
const PAGE = 500
/** The same for `find_about` alone. */
const ABOUT = 2
/** and for `find_maker`: when `traitsOf` says something else */
const MAKER = 1

type Host = { sql: Sql; transaction: <T>(f: () => T) => T; rows: (where: string, ...args: SqlValue[]) => Media[]; /** the recipes and guides with their photos */ guides: (labels?: string[]) => GuidePhotos[]; /** who and what is mentioned in which text */ mentions: () => { thing: string; media: string }[] }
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

/** 2: its day is known, 1: only its year or month, 0: nothing. */
const datedOf = (m: Media) => (takenAt(m).length < 10 ? Number(!!takenAt(m)) : 2)
/** What its stacks are made and named by, a tag in each line (src/model/pileUnits.ts); `auto:` is a label nobody gave by hand, `of:` what it is the transcript of. */
function aboutText(m: Media) {
  const out = [...m.links.filter((l) => l.thing).map((l) => `on:${l.thing}`), ...(m.props.madeBy ?? []).map((id) => `by:${id}`)]
  for (const [id, by] of labelIds(m)) if (!COLOR_LABELS.has(id)) out.push(`${by === '' ? 'label' : 'auto'}:${id}`)
  if (m.props.transcriptOf) out.push(`of:${m.props.transcriptOf}`)
  return [...new Set(out)].join('\n')
}
const typeOf = (m: Media): PileType | '' => (isNote(m) || m.props.fact ? '' : isShot(m) ? 'shot' : docKind(m))

/** Only what somebody sees, as a condition on a table of the search. */
const among = (seen: Seen) => `id IN (SELECT id FROM media WHERE ${seen.sql})`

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
    sql.exec('INSERT OR REPLACE INTO find_media (id, at, stays, trash, dated, w, h, ok, lng, lat, n, unnamed, words) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', m.id, at, stay ? 1 : 0, m.deletedAt ? 1 : 0, datedOf(m), w ?? null, h ?? null, m.preview === 'ok' ? 1 : 0, spot?.[0] ?? null, spot?.[1] ?? null, m.links.length, unnamedOn(m), words)
    if (!stay && !m.deletedAt) for (const tag of tagsOf(m)) sql.exec('INSERT INTO find_tags (tag, at, id) VALUES (?, ?, ?)', tag, at, m.id)
  }

  private following = new Map<string, Promise<void>>()
  /** Brings a table that is only there once somebody asked up to date, a part at a time so that others are answered in between. */
  private follow(name: string, version: number, columns: string, put: (m: Media) => void): Promise<void> {
    const before = this.following.get(name)
    if (before) return before
    const run = (async () => {
      const { sql } = this.host, table = `find_${name}`, seq = `${name}-seq`
      if (this.state(name) !== version) {
        sql.exec(`DROP TABLE IF EXISTS ${table}`)
        this.setState(seq, 0)
        this.setState(name, version)
      }
      sql.exec(`CREATE TABLE IF NOT EXISTS ${table} (${columns}) WITHOUT ROWID`)
      for (;;) {
        const list = this.host.rows(`WHERE seq > ? ORDER BY seq LIMIT ${PAGE}`, this.state(seq))
        if (!list.length) return
        this.host.transaction(() => {
          list.forEach(put)
          this.setState(seq, list.at(-1)!.seq)
        })
        if (list.length < PAGE) return
        await new Promise((r) => setTimeout(r))
      }
    })().finally(() => this.following.delete(name))
    this.following.set(name, run)
    return run
  }
  /** Brings `find_about` up to date. */
  private learn(): Promise<void> {
    const { sql } = this.host
    return this.follow('about', ABOUT, 'id TEXT PRIMARY KEY, at INTEGER NOT NULL, dated INTEGER NOT NULL, lng REAL, lat REAL, type TEXT NOT NULL, title TEXT NOT NULL, about TEXT NOT NULL', (m) => {
      const type = m.purged || m.deletedAt ? '' : typeOf(m), spot = m.props.geo ? parseGeo(m.props.geo) : undefined
      if (type) sql.exec('INSERT OR REPLACE INTO find_about (id, at, dated, lng, lat, type, title, about) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', m.id, sortTime(m), datedOf(m), spot?.[0] ?? null, spot?.[1] ?? null, type, m.props.title?.trim() ?? '', aboutText(m))
      else sql.exec('DELETE FROM find_about WHERE id = ?', m.id)
    })
  }

  private guessed?: { of: string; groups: MakerGroup[] }
  /** Who probably took what (src/model/makers.ts), one group for each question. */
  async makers({ now = [] }: MakersOf, seen?: Seen): Promise<MakerGroup[]> {
    const { sql } = this.host
    await this.follow('maker', MAKER, 'id TEXT PRIMARY KEY, data TEXT NOT NULL', (m) => {
      const traits = traitsOf(asShown(m)), data = traits && JSON.stringify(traits)
      if (sql.exec<{ data: string }>('SELECT data FROM find_maker WHERE id = ?', m.id).toArray()[0]?.data === data) return
      this.guessed = undefined
      if (data) sql.exec('INSERT OR REPLACE INTO find_maker (id, data) VALUES (?, ?)', m.id, data)
      else sql.exec('DELETE FROM find_maker WHERE id = ?', m.id)
    })
    const of = JSON.stringify(now)
    // of what only some see nothing is guessed from what the others have
    if (seen) return makerGroups(guessMakers([...sql.exec<{ id: string; data: string }>('SELECT id, data FROM find_maker')].filter((r) => seen.has(r.id)).map((r) => JSON.parse(r.data) as MakerTraits), new Map(now)))
    if (this.guessed?.of !== of) this.guessed = { of, groups: makerGroups(guessMakers([...sql.exec<{ data: string }>('SELECT data FROM find_maker')].map((r) => JSON.parse(r.data) as MakerTraits), new Map(now))) }
    return this.guessed.groups
  }

  /** The conditions of a question, and what stands in them. */
  private where(q: Find, seen?: Seen): { sql: string; args: SqlValue[] } {
    const parts = ['stays = 0', ...(q.ids && q.trash === undefined ? [] : [`trash = ${q.trash ? 1 : 0}`])], args: SqlValue[] = []
    const add = (part: string, ...a: SqlValue[]) => {
      parts.push(part)
      args.push(...a)
    }
    if (seen) add(among(seen), ...seen.args)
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
  private slim(q: Find, most: number, seen?: Seen): Row[] {
    const { sql, args } = this.where(q, seen)
    return this.host.sql.exec<Row>(`SELECT id, at, w, h, ok, n, lng, lat ${sql} ORDER BY at DESC, id LIMIT ?`, ...args, most).toArray()
  }
  private entries(ids: string[]): Media[] {
    const by = new Map<string, Media>()
    for (let i = 0; i < ids.length; i += 90) for (const m of this.host.rows(`WHERE id IN (${ids.slice(i, i + 90).map(() => '?').join(',')})`, ...ids.slice(i, i + 90))) by.set(m.id, m)
    return ids.flatMap((id) => by.get(id) ?? [])
  }

  /** The newest that fit. */
  find(q: Find, seen?: Seen): Found {
    const most = Math.min(q.limit ?? PAGE, FAR), rows = this.slim(q, most + 1, seen), more = rows.length > most
    if (more) rows.pop()
    const last = rows.at(-1), { sql, args } = this.where(q, seen)
    const all = q.count ? this.host.sql.exec<{ n: number; unnamed: number | null }>(`SELECT COUNT(*) AS n, SUM(unnamed) AS unnamed ${sql}`, ...args).toArray()[0] : undefined
    return {
      entries: this.entries(rows.map((r) => r.id)),
      ...(more && last ? { next: [last.at, last.id] } : {}),
      ...(all ? { total: all.n, unnamed: all.unnamed ?? 0 } : {}),
    }
  }
  /** All that fit, only what a grid needs to know (`SLIM`, mediaFar.ts) or a map (also `SPOT`), one after the other. */
  slimList(q: Find, seen?: Seen): (string | number)[] {
    const out: (string | number)[] = []
    for (const r of this.slim(q, 10_000_000, seen)) {
      out.push(r.id, r.at, r.w ?? 0, r.h ?? 0, r.ok)
      if (q.spots) out.push(r.n, r.lng, r.lat)
    }
    return out
  }
  /** Of all that fit what else they can be sorted and grouped by. */
  more(q: Find, seen?: Seen): More {
    const { sql, args } = this.where(q, seen), those = `IN (SELECT id ${sql})`, labels = new Map<string, More['labels'][number]>()
    for (const { tag, id } of this.host.sql.exec<{ tag: string; id: string }>(`SELECT tag, id FROM find_tags WHERE ((tag >= 'label:' AND tag < 'label;') OR (tag >= 'hand:' AND tag < 'hand;')) AND id ${those}`, ...args)) {
      const label = tag.slice(tag.indexOf(':') + 1), row = labels.get(label) ?? [label, [], []]
      labels.set(label, row)
      row[tag.startsWith('hand:') ? 2 : 1].push(id)
    }
    const rows = this.host.sql.exec<{ id: string; name: string; created: number; updated: number }>(`SELECT id, COALESCE(NULLIF(TRIM(props ->> '$.title'), ''), name) AS name, created_at AS created, updated_at AS updated FROM media WHERE id ${those}`, ...args).toArray()
    return { rows: rows.map((r) => [r.id, r.name, r.created, r.updated]), labels: [...labels.values()] }
  }
  /** Of everything found by something that begins like this: how many there are, and the newest one. `q`: only among those that fit (who is on photos together with somebody). */
  counts(begins: string, q?: Find, seen?: Seen): Counts {
    const { sql, args } = q ? this.where(q, seen) : seen ? { sql: `FROM media WHERE ${seen.sql}`, args: seen.args } : { sql: '', args: [] }
    return this.host.sql.exec<{ tag: string; n: number; id: string; at: number }>(`SELECT tag, COUNT(*) AS n, id, MAX(at) AS at FROM find_tags WHERE ${sql ? `id IN (SELECT id ${sql}) AND ` : ''}tag >= ? AND tag < ? GROUP BY tag`, ...args, begins, `${begins}\uffff`).toArray().map((r): Counts[number] => [r.tag.slice(begins.length), r.n, r.id])
  }
  /** The years something was taken in. */
  years(seen?: Seen): Years {
    return this.host.sql.exec<{ y: string }>(`SELECT DISTINCT strftime('%Y', at / 1000, 'unixepoch') AS y FROM find_media WHERE stays = 0 AND trash = 0 AND dated > 0${seen ? ` AND ${among(seen)}` : ''}`, ...(seen?.args ?? [])).toArray().map((r) => Number(r.y)).sort((a, b) => a - b)
  }
  private piled = new Map<string, { of: string; items: (string | Pile)[]; hash: string }>()
  /** Stacks in stacks (src/model/piles.ts), from the biggest on. `known`: what is asked for is only sent if it is something else. */
  async piles({ events, front, labels, now = [], places = [], known, files = false, all: every = false, things = [], by = 'date' }: PilesOf, seen?: Seen): Promise<Piles> {
    await this.learn()
    // whoever sees the same gets the same
    const { sql } = this.host, key = `${scopeKey({ files, all: every, by })}${seen ? ` ${seen.key}` : ''}`, of = JSON.stringify([this.state('about-seq'), this.stacks.state(), front, labels, now, places, events, things])
    if (this.piled.get(key)?.of !== of) {
      type Row = { id: string; at: number; dated: number; lng: number | null; lat: number | null; type: PileType; title: string; about: string }
      const who = new Map(now), all = labels && new Set(labels.all), found = labels && { media: new Set(labels.media), file: new Set(labels.file) }
      const mentioned = new Map<string, string[]>(), linked = new Map<string, string[]>(), pairs: string[][] = [], ids = new Set<string>()
      // a file is of whatever is mentioned in it
      const put = (to: Map<string, string[]>, id: string, tag: string) => (to.get(id)?.push(tag) ?? to.set(id, [tag]))
      const rows = [...sql.exec<Row>(`SELECT id, at, dated, lng, lat, type, title, about FROM find_about${files ? '' : " WHERE type IN ('image', 'video', 'shot')"}`)].filter((r) => !seen || seen.has(r.id))
      for (const r of rows) ids.add(r.id)
      if (files) for (const { thing, media } of this.host.mentions()) if (ids.has(media)) {
        if (!ids.has(thing)) put(mentioned, media, `on:${who.get(thing) ?? thing}`)
        else for (const id of [thing, media]) put(mentioned, id, `file:${media}`)
      }
      // recipes are files: of them only that is said
      const own = new Map(things.filter((t) => ids.has(t.id)).map((t) => [t.id, t.type]))
      const photos = rows.map((r) => {
        const tags: string[] = mentioned.get(r.id) ?? [], use = ['image', 'video', 'shot'].includes(r.type) ? 'media' : 'file'
        for (const t of r.about ? r.about.split('\n') : []) {
          const at = t.indexOf(':'), kind = t.slice(0, at), id = t.slice(at + 1)
          if (kind === 'auto' ? !found || found[use].has(id) : kind === 'label' && (!all || all.has(id))) tags.push(`label:${id}`)
          else if (kind === 'on' || kind === 'by') tags.push(`${kind}:${who.get(id) ?? id}`)
          else if (kind === 'of' && files && ids.has(id)) {
            tags.push(`file:${id}`)
            pairs.push([id, r.id])
          }
          if (kind === 'on') put(linked, who.get(id) ?? id, r.id)
        }
        // files say in the list when they were added, where they say nothing else
        return { id: r.id, at: r.at, day: r.dated === 2 || (!r.dated && (files || use === 'file')), spot: r.lng === null || r.lat === null ? undefined : ([r.lng, r.lat] as [number, number]), type: own.get(r.id) ?? r.type, tags: [...new Set(tags)], title: r.title }
      })
      const items = pilesOf({
        photos: [...photos, ...things.filter((t) => !ids.has(t.id) && t.type !== 'recipe')],
        // a recording and what is said in it are one, but not of one kind
        series: [...this.stacks.series(), ...(by === 'type' ? [] : pairs)].map((ids) => (seen ? ids.filter((id) => seen.has(id)) : ids)),
        events: events.map((e) => ({ ...e, ids: [...(linked.get(e.id) ?? []), ...(every ? (e.ids ?? []) : [])] })),
        // the recipe lies with its photos
        guides: this.host.guides(labels?.guides).filter((g) => !seen || seen.has(g.id)).map((g) => (files ? { ...g, ids: [...g.ids, g.id] } : g)).map((g) => (seen ? { ...g, ids: g.ids.filter((id) => seen.has(id)) } : g)),
        places,
        better: this.stacks.better(front),
        files,
        all: every,
        by,
      })
      // of older ones nobody asks again
      for (const [k, p] of this.piled) if (p.of !== of) this.piled.delete(k)
      this.piled.set(key, { of, items, hash: hashOf(JSON.stringify(items)) })
    }
    const { items, hash } = this.piled.get(key)!
    return known === hash ? { of: hash } : { of: hash, items }
  }
  /** What every page has: all that is no photo, and the pictures of maps. */
  rest(after: string, seen?: Seen): Rest {
    const ids = this.host.sql.exec<{ id: string }>(`SELECT id FROM find_media WHERE stays = 1 AND id > ?${seen ? ` AND ${among(seen)}` : ''} ORDER BY id LIMIT ?`, after, ...(seen?.args ?? []), PAGE).toArray().map((r) => r.id)
    return { entries: this.entries(ids), ...(ids.length === PAGE ? { next: ids.at(-1)! } : {}) }
  }
}
