import * as Y from 'yjs'
import { withCopy } from '../model/copies'
import { uid } from '../model/ids'
import { applyPatch, isLost, PREVIEW_SIZES, PART_BYTES, type MediaPatch, type Media, type ExifTag, type MediaTextRow, type MediaCreate } from '../model/media'
import { failed, refused, type SendError } from '../model/sendError'
import { isTemporary, isReadable } from '../model/transfer'
import type { Held } from './homes'
import { mayDrop, SERVERS } from './kinds'
import { contentOf, isNewer, SYNCED, BULK, type Synced } from './media'
import { fromBase64 } from './mediaText'
import type { Link } from './peerLink'
import { JSON_TYPE, entryOf, isBig, type PeersHost, type Out, type Kind, type PeerState, type Waiting, type WaitingChange, type Fault } from './peerTypes'
import type { UsageRow } from './usage'

/** A row of the database takes 2 MB; more letters (up to three bytes each) or bytes than this do not wait in the outbox themselves. */
const LONG = 600_000
const LARGEST = Math.max(...PREVIEW_SIZES)

/** What the other servers do not have yet. */
export class Outbox {
  private host: PeersHost
  links: Link[] = []
  /** being sent: what is changed now needs a row of its own */
  private busy = new Set<number>()
  private stages = new Map<string, 'sending'>()
  private timer?: ReturnType<typeof setTimeout>
  private wait = 2000
  private stopped = false

  constructor(host: PeersHost) {
    this.host = host
    host.sql.exec(`CREATE TABLE IF NOT EXISTS outbox (n INTEGER PRIMARY KEY AUTOINCREMENT, peer TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', data BLOB, at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, fault TEXT)`)
    host.sql.exec(`CREATE INDEX IF NOT EXISTS outbox_id ON outbox (id)`)
  }
  stop() {
    this.stopped = true
    clearTimeout(this.timer)
  }

  private rows = (where: string, ...args: (string | number)[]) => this.host.sql.exec<Out>(`SELECT * FROM outbox WHERE ${where} ORDER BY n`, ...args).toArray()
  private some = (most: number, where: string, ...args: (string | number)[]) => this.host.sql.exec<Out>(`SELECT * FROM outbox WHERE ${where} ORDER BY n LIMIT ${most}`, ...args).toArray()
  of = (peer: string, kind: Kind) => this.rows('peer = ? AND kind = ?', peer, kind)
  has = (id: string) => this.host.sql.exec('SELECT 1 FROM outbox WHERE id = ? LIMIT 1', id).toArray().length > 0
  private remove = (r: Out) => void this.host.sql.exec('DELETE FROM outbox WHERE n = ?', r.n)

  /** For every other server, or for all `but` one, or `only` one. */
  add(kind: Kind, id: string, data: string | Uint8Array | null = null, detail = '', at = Date.now(), { but, only }: { but?: string; only?: string } = {}) {
    const { sql } = this.host
    // too much for a row: when it is sent, all there is of the text then goes
    if ((kind === 'text' || kind === 'parts') && data && data.length > LONG) data = null
    for (const { row, may } of this.links) {
      // as soon as it may, everything goes there at once
      if (!may || row.id === but || (only && row.id !== only)) continue
      const waiting = this.rows('peer = ? AND id = ?', row.id, id).filter((r) => !this.busy.has(r.n))
      const last = waiting.at(-1), same = waiting.filter((r) => r.kind === kind && r.detail === detail)
      if (kind === 'patch' && last?.kind === 'patch') {
        // typing: only the last of the same fields is sent
        const a = JSON.parse(last.data as string) as MediaPatch, b = JSON.parse(data as string) as MediaPatch
        if (!a.links && !b.links && a.deleted === undefined && b.deleted === undefined && a.by === b.by) {
          sql.exec('UPDATE outbox SET data = ?, at = ? WHERE n = ?', JSON.stringify({ ...b, props: { ...a.props, ...b.props } }), at, last.n)
          continue
        }
      } else if (kind === 'text' && same.length) {
        const r = same.at(-1)!
        const both = r.data && data ? Y.mergeUpdates([new Uint8Array(r.data as ArrayBuffer), data as Uint8Array]) : null
        sql.exec('UPDATE outbox SET data = ? WHERE n = ?', both && both.length <= LONG ? both : null, r.n)
        continue
      } else if (!['create', 'patch', 'text', 'usage'].includes(kind)) same.forEach(this.remove)
      sql.exec('INSERT INTO outbox (peer, kind, id, detail, data, at) VALUES (?, ?, ?, ?, ?, ?)', row.id, kind, id, detail, data, at)
    }
    this.host.changed()
    this.soon()
  }

  // ---------------------------------------------------------------- several servers (`merge`)

  /** An entry is different now: all others hear of it. `gone`: archives that don't have it any more. */
  forward(id: string, but?: string, gone: string[] = []) {
    if (!this.host.merge) return
    for (const { row } of this.links) {
      if (row.id === but) continue
      const before = this.rows(`peer = ? AND id = ? AND kind = 'sync'`, row.id, id).flatMap((r) => (r.data ? (JSON.parse(r.data as string) as string[]) : []))
      const all = [...new Set([...before, ...gone])]
      this.add('sync', id, all.length ? JSON.stringify(all) : null, '', Date.now(), { only: row.id })
    }
  }
  /** Before something that may change these entries; what it gives is called afterwards, and passes on what did. */
  watch(ids: string[], but?: string): () => void {
    const { library } = this.host.book, look = () => ids.map((id) => library.entry(id)), before = look()
    return () => look().forEach((m, i) => {
      const old = before[i]
      if (!m || (m.purged && !old)) return
      const gone = (old?.homes ?? []).filter((h) => !m.homes?.includes(h)), more = (m.homes ?? []).some((h) => !old?.homes?.includes(h))
      if (!old || gone.length || more || contentOf(old) !== contentOf(m) || (m.preview === 'ok' && old.preview !== 'ok')) this.forward(m.id, but, gone)
    })
  }
  /** All there is here is on its way to a server that is new; it only takes what it does not have. */
  everything(peer: string) {
    const { sql } = this.host, now = Date.now()
    const all = (kind: Kind, from: string) => sql.exec(`INSERT INTO outbox (peer, kind, id, detail, data, at) SELECT ?, ?, ${from}`, peer, kind)
    all('sync', `id, '', NULL, ${now} FROM media WHERE purged = 0 ORDER BY seq`)
    all('photo', `id, '', NULL, ${now} FROM photos`)
    all('geo', `key, '', NULL, ${now} FROM geo`)
    const rows = sql.exec<{ thing: string; who: string; views: number; changes: number; at: number }>('SELECT thing, who, views, changes, at FROM usage').toArray().map((r): UsageRow => [r.thing, r.who, r.views, r.changes, r.at])
    for (let i = 0; i < rows.length; i += 2000) this.add('counts', crypto.randomUUID(), JSON.stringify(rows.slice(i, i + 2000)), '', now, { only: peer })
    this.host.changed()
    this.soon()
  }
  /** Files that got another ID because the other server knew them already: what names them is changed once, for many. */
  async renames() {
    if (!this.host.merge) return
    const { sql, book } = this.host, all = sql.exec<{ old: string; now: string }>('SELECT old, now FROM renamed').toArray()
    if (!all.length) return
    const ids = new Map(all.map((r) => [r.old, r.now]))
    // a -> b -> c
    for (const [old] of ids) for (let to = ids.get(ids.get(old)!); to && to !== old; to = ids.get(to)) ids.set(old, to)
    const touched = sql.exec<{ id: string }>('SELECT id FROM media WHERE purged = 0 AND EXISTS (SELECT 1 FROM renamed WHERE instr(media.props, renamed.old)) UNION SELECT media AS id FROM media_mentions WHERE thing IN (SELECT old FROM renamed)').toArray().map((r) => r.id)
    const done = this.watch(touched)
    await book.renamed(ids)
    done()
    // a text is no part of the entry
    for (const id of touched) this.forward(id)
    for (const old of ids.keys()) sql.exec('DELETE FROM renamed WHERE old = ?', old)
  }
  private rename = (old: string, now: string) => this.host.merge && this.host.sql.exec('INSERT OR REPLACE INTO renamed (old, now) VALUES (?, ?)', old, now)

  /** How an entry is here after another server said how it is there. */
  private joined(peer: string, m: Media): Media {
    const { library } = this.host.book, link = this.links.find((l) => l.row.id === peer)!, first = link.row.met < 2, /** what is newer here was not said there */ untold = link.row.ok < 2
    const waiting = this.rows('peer = ? AND id = ?', peer, m.id), has = (kind: Kind) => waiting.some((r) => r.kind === kind)
    const there = waiting.reduce((x, r) => (r.kind === 'patch' ? applyPatch(x, JSON.parse(r.data as string) as MediaPatch, r.at) : x), m)
    let own = library.entry(m.id), best = there
    if (first && !own && !m.purged && this.links.every((l) => l === link || !l.row.met)) {
      // the same file under two IDs: theirs stays, with what is known here
      const same = library.sameFile(m)
      if (same) {
        this.host.files.became?.(same.id, m.id)
        this.rename(same.id, m.id)
        this.host.sql.exec('DELETE FROM outbox WHERE id = ?', same.id)
        const links = same.links.filter((l) => !m.links.some((x) => x.thing === l.thing)), copies = withCopy(m, { name: same.name, at: same.createdAt, by: same.createdBy }, uid()) ?? m.props.copies, props = { ...same.props, ...m.props, ...(copies ? { copies } : {}) }
        best = { ...m, props, links: [...m.links, ...links], preview: m.preview === 'ok' ? 'ok' : m.preview, homes: [...new Set([...(m.homes ?? []), ...(same.homes ?? [])])] }
        if (contentOf(best) !== contentOf(m)) best.updatedAt = Math.max(m.updatedAt, same.updatedAt) + 1
        library.forget(same.id)
        return { ...best, ready: m.ready || same.ready, away: m.ready ? m.away : same.away }
      }
    }
    if (own?.purged) own = undefined
    // with several servers one may still say what another one changed since: it is told
    const late = !!own && !first && !untold && this.links.length > 1 && !['create', 'patch', 'sync'].some((k) => has(k as Kind)) && isNewer(own, there)
    if (late) this.add('sync', m.id, null, '', Date.now(), { only: peer })
    if (late) best = own!
    else if (own && (first || untold || has('sync'))) {
      const mine = isNewer(own, there)
      best = mine ? own : there
      if (first) {
        // nothing gets lost that only one of them had
        const other = mine ? there : own, links = other.links.filter((l) => !best.links.some((x) => x.id === l.id))
        if (links.length || (best.deletedAt && !other.deletedAt)) best = { ...best, links: [...best.links, ...links], deletedAt: other.deletedAt && best.deletedAt, updatedAt: Math.max(own.updatedAt, m.updatedAt) + 1 }
        if (!best.deletedAt) delete best.deletedAt
      }
    }
    const lost = has('gone') ? this.host.archive?.id : undefined, homes = [...new Set([...(m.homes ?? []), ...(waiting.length || first || untold ? (own?.homes ?? []) : [])])].filter((h) => h !== lost)
    const only = this.links.length === 1, mine = !!own?.ready && (has('file') || !m.ready || (!only && !own.away))
    return {
      ...best,
      size: best.props.written ? best.size : mine ? own!.size : m.size,
      ready: mine || m.ready,
      away: mine ? own!.away : m.away,
      homes: homes.length ? homes : undefined,
      preview: m.preview === 'ok' || !own ? m.preview : own.preview,
      w: m.w ?? own?.w,
      h: m.h ?? own?.h,
    }
  }
  private takeJoined(peer: string, entries: Media[]) {
    const { library } = this.host.book, { sql } = this.host
    const done = this.watch(entries.map((m) => m.id), peer)
    for (const m of entries) {
      const own = library.entry(m.id)
      if (m.purged) {
        // changed here since, and not in the trash: it goes there again
        if (own && !own.purged && !own.deletedAt && isNewer(own, m) && this.has(m.id)) continue
        sql.exec('DELETE FROM outbox WHERE id = ?', m.id)
        library.take([{ entry: m }])
      } else library.take([{ entry: this.joined(peer, m) }])
    }
    done()
  }

  /** What another server gets of an entry. */
  private async synced(r: Out): Promise<Synced | undefined> {
    const { library } = this.host.book, m = library.entry(r.id)
    if (!m) return undefined
    const gone = r.data ? { gone: JSON.parse(r.data as string) as string[] } : {}
    if (m.purged) return { entry: m, ...gone }
    // a file that is still to come from here, not from an archive
    const entry = { ...m, ready: m.ready && !(await this.sends(m)) }, text = library.texts.of(m.id)
    let exif: string | undefined = library.exif(m.id)
    if (exif === undefined && !m.props.written) for (const l of this.links) exif ??= await l.server.request(`/media/${m.id}/exif`).then((x): Promise<string | undefined> => x.text(), () => undefined)
    return { entry, ...gone, ...(exif && exif !== '[]' ? { exif: JSON.parse(exif) as ExifTag[] } : {}), ...(text?.parts || text?.state ? { text } : {}) }
  }
  /** Whether others get the original from here: all from a cloud, from an archive only a tiny picture that is its own preview. */
  private sends = async (m: Media) => m.ready && !m.props.written && (!this.host.archive || m.preview === 'self') && !!(await this.host.files.blob(m.id))
  private async sendSynced(link: Link, many: Out[]) {
    const list: Synced[] = [], sent: Out[] = []
    let bytes = 0
    for (const r of many) {
      const x = await this.synced(r)
      sent.push(r)
      if (x) list.push(x)
      if ((bytes += JSON.stringify(x?.text ?? '').length) > 2_000_000) break
    }
    const { entries } = list.length ? ((await (await link.server.request('/media/sync', { method: 'POST', body: JSON.stringify({ entries: list }), headers: JSON_TYPE })).json()) as { entries: Media[] }) : { entries: [] }
    sent.forEach(this.remove)
    const only = { only: link.row.id }, { library } = this.host.book
    this.take(link.row.id, entries)
    for (const there of entries) {
      const m = library.entry(there.id)
      if (!m || m.purged || there.purged) continue
      if ((!there.ready || isLost(there)) && (await this.sends(m))) this.add('file', m.id, null, '', Date.now(), only)
      if (m.preview !== 'ok' || ['ok', 'self', 'none'].includes(there.preview)) continue
      for (const px of PREVIEW_SIZES) this.add('preview', m.id, JSON.stringify({ w: m.w, h: m.h }), String(px), Date.now(), only)
      if (m.props.video?.stream) this.add('stream', m.id, null, '', Date.now(), only)
    }
  }
  /** Here, or else from another server: it goes on from one to the next. */
  private async anywhere(id: string, what: string): Promise<Blob | null> {
    const here = await this.host.files.blob(this.host.book.library.keyOf(id, what))
    if (here || !this.host.merge) return here
    let away: unknown
    for (const l of this.links) {
      try {
        return await (await l.server.request(`/media/${id}/${what}`)).blob()
      } catch (err) {
        if (isTemporary(err as SendError)) away = err
      }
    }
    if (away) throw away
    return null
  }

  // ---------------------------------------------------------------- entries that come from another server

  /** the last number heard of an entry over this connection: an answer that was on its way meanwhile may be older */
  private last = new Map<string, number>()
  /** A new connection: that server may have been set back since. */
  forget = () => this.last.clear()
  /** What is still on its way there stays on top. */
  take(peer: string, all: Media[]) {
    const entries = all.filter((m) => m.seq >= (this.last.get(`${peer}/${m.id}`) ?? 0))
    if (!entries.length) return
    for (const m of entries) this.last.set(`${peer}/${m.id}`, m.seq)
    if (this.last.size > 20_000) for (const k of [...this.last.keys()].slice(0, 10_000)) this.last.delete(k)
    if (this.host.merge) return this.takeJoined(peer, entries)
    const waiting = new Set(this.host.sql.exec<{ id: string }>('SELECT DISTINCT id FROM outbox WHERE peer = ? AND id IN (SELECT value FROM json_each(?))', peer, JSON.stringify(entries.map((m) => m.id))).toArray().map((r) => r.id))
    this.host.book.library.take(
      entries.map((entry) => {
        if (!waiting.has(entry.id)) return { entry }
        // deleted for good: nothing of it is to be sent any more
        if (entry.purged) return this.host.sql.exec('DELETE FROM outbox WHERE id = ?', entry.id), { entry }
        const mine = this.rows('peer = ? AND id = ?', peer, entry.id)
        return {
          entry: mine.reduce((m, r) => (r.kind === 'patch' ? applyPatch(m, JSON.parse(r.data as string) as MediaPatch, r.at) : m), entry),
          here: { file: mine.some((r) => r.kind === 'file' || r.kind === 'held'), preview: mine.some((r) => r.kind === 'preview') },
        }
      }),
    )
  }
  /**
   * Entries the server that is signed in to has, and does not show this account any more: they go from here, and
   * nothing of them is sent there. Not what still has its file to bring there, and nothing on a computer that
   * keeps the files itself: there nothing is deleted because of what another server says.
   */
  hide(ids: string[]) {
    if (this.host.archive || this.host.merge || !ids.length) return
    const { sql } = this.host, waits = new Set(sql.exec<{ id: string }>(`SELECT DISTINCT id FROM outbox WHERE kind IN ('create', 'file', 'held') AND id IN (SELECT value FROM json_each(?))`, JSON.stringify(ids)).toArray().map((r) => r.id))
    const gone = ids.filter((id) => !waits.has(id))
    sql.exec('DELETE FROM outbox WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(gone))
    this.host.book.library.hide(gone)
  }
  takeText(peer: string, t: MediaTextRow) {
    const mine = this.rows('peer = ? AND id = ?', peer, t.media), { texts } = this.host.book.library, before = texts.seqOf(t.media), { merge } = this.host
    const dirty = !!merge && (mine.some((r) => r.kind === 'sync') || this.links.some((l) => l.row.id === peer && (l.row.met < 2 || l.row.ok < 2))), own = dirty ? texts.of(t.media) : undefined
    texts.take(t, { parts: !!own?.parts || mine.some((r) => r.kind === 'parts'), text: dirty || mine.some((r) => r.kind === 'text' || r.kind === 'create') })
    if (merge && texts.seqOf(t.media) !== before) this.forward(t.media, peer)
  }

  // ---------------------------------------------------------------- sending

  soon(ms = 50) {
    if (this.stopped) return
    if (ms === 0) this.wait = 2000
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), ms)
  }
  private running?: Promise<void>
  private once = false
  /** Sends what waits, in order; what does not work is tried again, less and less often. */
  private flush(): Promise<void> {
    if (this.running) {
      this.once = true
      return this.running
    }
    return (this.running = (async () => {
      let all = true
      for (const link of this.links) if (link.connected) all = (await this.small(link)) && all
      if (all) this.wait = 2000
      void this.big()
      if (!all) {
        this.soon(this.wait)
        this.wait = Math.min(this.wait * 2, 120_000)
      }
    })()
      .catch((err) => console.error('outbox', err))
      .finally(() => {
        this.running = undefined
        if (this.once) this.soon()
        this.once = false
      }))
  }

  /** What went wrong with it is written down; true: it may work later. */
  private failed(r: Out, err: unknown): boolean {
    const { status, kind } = err as SendError, later = isTemporary(err as SendError)
    if (!status && !kind) console.error('outbox', r.kind, r.id, err)
    if (!later) this.remove(r)
    else this.host.sql.exec('UPDATE outbox SET tries = tries + 1, fault = ? WHERE n = ?', JSON.stringify({ status, kind }), r.n)
    this.host.changed()
    return later
  }

  /** Everything but files. A problem with one entry doesn't hold up the others. false: not all are sent. */
  private async small(link: Link): Promise<boolean> {
    const held = new Set<string>()
    for (;;) {
      if (this.stopped) return true
      const many = this.next(link, held), r = many[0]
      if (!r) return !held.size
      if (link.outdated && ['held', 'gone'].includes(r.kind)) {
        held.add(r.id)
        continue
      }
      this.busy.add(r.n)
      try {
        if (r.kind === 'sync') {
          await this.sendSynced(link, many)
          this.host.changed()
          continue
        }
        if (many.length > 1) {
          await this.sendMany(link, many)
          this.host.changed()
          continue
        }
        await this.sendSmall(link, r)
        this.remove(r)
        this.host.changed()
      } catch (err) {
        const { status } = err as SendError
        // one of many is the reason: each on its own
        if (many.length > 1 && !isTemporary(err as SendError)) many.forEach((x) => this.alone.add(x.n))
        // what an archive has is said until it was heard
        else if (['held', 'gone'].includes(r.kind) && status && status !== 401) held.add(r.id)
        // there is no entry yet, or none any more
        else if (status === 404 && (r.kind === 'text' || r.kind === 'parts') && this.createAgain(link, r.id)) held.add(r.id)
        else if (this.failed(r, err)) {
          // no connection: it would be the same with all others
          if (!status || status === 401) return false
          held.add(r.id)
        }
      } finally {
        this.busy.delete(r.n)
      }
    }
  }
  /** What goes next; of what an archive says about many files as many as fit in one request. */
  private next({ row: { id: peer }, outdated }: Link, held: Set<string>): Out[] {
    const where = `peer = ? AND kind NOT IN ('preview', 'file', 'stream'${outdated ? `, 'sync', 'counts'` : ''}) AND id NOT IN (SELECT value FROM json_each(?))`, args = [peer, JSON.stringify([...held])]
    const [first] = this.some(1, where, ...args)
    if (first?.kind === 'sync' && !this.alone.has(first.n)) {
      const list = this.some(SYNCED, where, ...args), end = list.findIndex((r) => r.kind !== 'sync' || this.alone.has(r.n))
      return end < 0 ? list : list.slice(0, end)
    }
    if (!first || !this.host.archive || outdated || !['create', 'held', 'gone'].includes(first.kind) || this.alone.has(first.n)) return first ? [first] : []
    const list = this.some(BULK, where, ...args), end = list.findIndex((r) => r.kind !== first.kind || this.alone.has(r.n))
    return end < 0 ? list : list.slice(0, end)
  }
  /** those that were refused among many: once more on their own */
  private alone = new Set<number>()
  private async sendMany({ server, row }: Link, many: Out[]) {
    const say = async <T>(path: string, body: unknown) => (await (await server.request(path, { method: 'POST', body: JSON.stringify(body), headers: JSON_TYPE })).json()) as T
    if (many[0].kind === 'gone') await say('/media/gone', { server: this.host.archive!.id, ids: many.map((r) => r.id) })
    else if (many[0].kind === 'held') this.refusedHere((await say<{ refused: string[] }>('/media/held', { server: this.host.archive!.id, files: many.map(this.heldIn) })).refused)
    else {
      const { entries } = await say<{ entries: (Media | number)[] }>('/media/bulk', many.map((r) => ({ id: r.id, ...(JSON.parse(r.data as string) as MediaCreate) })))
      const taken: Media[] = []
      for (const [i, entry] of entries.entries()) {
        const r = many[i]
        if (typeof entry === 'number') {
          this.alone.add(r.n)
          continue
        }
        this.remove(r)
        if (entry.id !== r.id) await this.becameSame(row.id, r.id, entry)
        taken.push(entry)
      }
      return this.take(row.id, taken)
    }
    many.forEach(this.remove)
  }
  /** the entry can have got another id since */
  private heldIn = (r: Out): Held => ({ ...(JSON.parse(r.data as string) as Held), id: r.id })
  /** That is not the file of the entry there. */
  private refusedHere = (ids: string[]) => ids.length && console.error('held', 'refused', ids.join(' '))

  private async sendSmall({ server, row }: Link, r: Out) {
    const { book, sql } = this.host, at = `/media/${r.id}`
    const send = (path: string, method: string, body: BodyInit, type = 'application/json') => server.request(path, { method, body, headers: { 'content-type': type } })
    switch (r.kind) {
      case 'create':
      case 'patch': {
        const entry = await entryOf(await send(at, r.kind === 'create' ? 'POST' : 'PATCH', r.data as string))
        this.remove(r)
        if (entry.id !== r.id) await this.becameSame(row.id, r.id, entry)
        return this.take(row.id, [entry])
      }
      case 'held':
        return this.refusedHere(((await (await send('/media/held', 'POST', JSON.stringify({ server: this.host.archive!.id, files: [this.heldIn(r)] }))).json()) as { refused: string[] }).refused)
      case 'gone':
        return void (await send('/media/gone', 'POST', JSON.stringify({ server: this.host.archive!.id, ids: [r.id] })))
      case 'text': {
        const all = r.data ? undefined : book.library.texts.of(r.id)?.state, body = r.data ?? (all && fromBase64(all).buffer)
        return void (body && (await send(`${at}/text?by=${encodeURIComponent(r.detail)}`, 'POST', body as ArrayBuffer, 'application/octet-stream')))
      }
      case 'parts': {
        const all = r.data ? undefined : book.library.texts.of(r.id), body = r.data ?? (all?.parts && JSON.stringify({ by: all.by, parts: all.parts }))
        return void (body && (await send(`${at}/text`, 'PUT', body as string)))
      }
      case 'counts':
        return void (await send('/usage', 'POST', JSON.stringify({ most: JSON.parse(r.data as string) as UsageRow[] })))
      case 'usage':
        await send('/usage', 'POST', r.data as string)
        return
      case 'geo': {
        const data = sql.exec<{ data: string }>('SELECT data FROM geo WHERE key = ?', r.id).toArray()[0]?.data
        return void (data && (await send(`/geo/${encodeURIComponent(r.id)}`, 'PUT', data)))
      }
      case 'photo': {
        const res = await book.request(new Request(`https://here/photos/${r.id}`))
        return void (res.ok && (await send(`/photos/${r.id}`, 'PUT', await res.arrayBuffer(), res.headers.get('content-type') ?? 'image/webp')))
      }
    }
  }
  /** That server knows this file already: what was meant for the new entry goes to the known one. */
  private async becameSame(peer: string, id: string, known: Media) {
    const { sql, files, book } = this.host
    // its file never arrived there: this one is sent for it
    if (files.became) files.became(id, known.id)
    else if (known.ready && !isLost(known)) sql.exec(`DELETE FROM outbox WHERE peer = ? AND id = ? AND kind IN ('file', 'preview', 'stream')`, peer, id)
    else {
      const file = await files.blob(id)
      if (file) await files.keep(known.id, file, file.type)
      sql.exec(`DELETE FROM outbox WHERE peer = ? AND id = ? AND kind IN ('preview', 'stream')`, peer, id)
    }
    sql.exec('UPDATE outbox SET id = ? WHERE peer = ? AND id = ?', known.id, peer, id)
    book.library.forget(id)
    if (!this.host.merge) return
    this.rename(id, known.id)
    this.forward(id, peer)
    setTimeout(() => void this.renames().catch((err) => console.error('renames', err)), 500)
  }

  private createdAgain = new Set<string>()
  /** The server has no entry for this (it was refused or got lost): made anew from what is known here, once. */
  private createAgain({ row }: Link, id: string): boolean {
    const m = this.host.book.library.entry(id)
    if (!m || m.purged || this.createdAgain.has(id)) return false
    this.createdAgain.add(id)
    const { props, links, name, mime, size, hash, w, h } = m
    const body: MediaCreate = { by: m.createdBy, at: m.createdAt, name, mime, size, hash, w, h, props, links }
    const before = this.host.sql.exec<{ n: number }>('SELECT MIN(n) AS n FROM outbox').toArray()[0].n - 1
    // before what waits for it
    this.host.sql.exec('INSERT INTO outbox (n, peer, kind, id, data, at) VALUES (?, ?, ?, ?, ?, ?)', before, row.id, 'create', id, JSON.stringify(body), Date.now())
    if (m.deletedAt) this.add('patch', id, JSON.stringify({ by: m.updatedBy, deleted: true } satisfies MediaPatch))
    this.soon()
    return true
  }

  // ---- files

  private lanes?: Promise<void>
  /** What can be sent now: its entry is there, and its previews are all made. */
  private ready({ row }: Link): Out[] {
    if (!this.some(1, `peer = ? AND kind IN ('preview', 'file', 'stream')`, row.id).length) return []
    const rows = this.rows(`peer = ? AND kind IN ('create', 'preview', 'file', 'stream')`, row.id), late = new Set(rows.filter((r) => r.kind === 'create').map((r) => r.id)), previews = new Map<string, Out[]>()
    for (const r of rows) if (r.kind === 'preview') previews.set(r.id, [...(previews.get(r.id) ?? []), r])
    return rows.filter((r) => isBig(r) && !late.has(r.id) && (r.kind !== 'preview' || this.allMade(r.id, previews.get(r.id)!)))
  }
  /** Whether no more previews of it are to come: the largest one is made last. Some may have been sent already before the app was closed. */
  private allMade = (id: string, previews: Out[]) => previews.some((r) => r.detail === String(LARGEST)) || (previews.length > 0 && this.host.book.library.entry(id)?.preview === 'ok')
  private async big() {
    if (this.lanes) return
    let lost = 0, all = true
    const tried = new Set<string>()
    // all that waits is read once and then handed out, not read again for each file: with thousands of them that took longer than sending
    const lists = new Map<Link, string[]>()
    const next = (link: Link) => {
      // those that never failed first
      if (!lists.get(link)?.length) lists.set(link, [...new Set(this.ready(link).sort((a, b) => a.tries - b.tries).map((r) => r.id))].filter((id) => !tried.has(`${link.row.id} ${id}`)).reverse())
      return lists.get(link)!.pop()
    }
    const lane = async (link: Link) => {
      for (let id = next(link); id && lost < LANES && link.connected && !this.stopped; id = next(link)) {
        tried.add(`${link.row.id} ${id}`)
        this.stages.set(id, 'sending')
        this.host.changed()
        try {
          await this.sendFiles(link, id)
        } catch (err) {
          all = false
          if (!(err as SendError).status) lost++
        } finally {
          this.stages.delete(id)
          this.host.changed()
        }
      }
    }
    const run = Promise.all(this.links.filter((l) => l.connected).flatMap((l) => Array.from({ length: LANES }, () => lane(l)))).then(() => {})
    this.lanes = run
    await run.catch((err) => console.error('files', err))
    this.lanes = undefined
    if (this.stopped || !this.links.some((l) => l.connected && this.ready(l).length)) return
    // something new came meanwhile, or something did not work
    if (all) return this.soon()
    this.soon(this.wait)
    this.wait = Math.min(this.wait * 2, 120_000)
  }

  /** Previews first: others see the picture before the whole file is there. */
  private async sendFiles(link: Link, id: string) {
    const mine = (kind: Kind) => this.rows('peer = ? AND id = ? AND kind = ?', link.row.id, id, kind)
    const step = async (r: Out, f: () => Promise<Media | undefined>) => {
      this.busy.add(r.n)
      try {
        const entry = await f()
        this.remove(r)
        if (entry) this.take(link.row.id, [entry])
        this.host.changed()
      } catch (err) {
        // the entry got lost there
        if ((err as SendError).status === 404 && this.createAgain(link, id)) throw err
        // what was refused is gone; the file goes on without its previews
        if (this.failed(r, err)) throw err
        console.error('refused', r.kind, id, (err as SendError).status)
      } finally {
        this.busy.delete(r.n)
      }
    }
    const previews = mine('preview')
    if (this.allMade(id, previews))
      for (const px of PREVIEW_SIZES) {
        const r = previews.find((x) => x.detail === String(px))
        if (!r) continue
        await step(r, async () => {
          const blob = await this.anywhere(id, r.detail), { w, h } = JSON.parse(r.data as string) as { w: number; h: number }
          if (blob) await link.server.put(`/media/${id}/preview/${px}?w=${w}&h=${h}`, blob, blob.type || 'image/webp')
          return undefined
        })
      }
    // not all could be made: another device does it
    else if (mine('file').length) previews.forEach(this.remove)
    for (const r of mine('file')) await step(r, () => this.sendFile(link, id, r))
    for (const r of mine('stream')) await step(r, () => this.sendStream(link, id))
  }

  private async sendFile({ server, row }: Link, id: string, r: Out): Promise<Media> {
    const { files, stays, progress, book } = this.host, m = book.library.entry(id)
    const file = r.data === null ? await files.blob(id) : new Blob([r.data])
    // the browser lost it, or what was in it
    if (!file || (!file.size && m?.size && r.data === null)) throw failed('unreadable')
    const at = (sent: number) => progress(id, Math.min(0.99, sent / Math.max(1, file.size)))
    let entry: Media
    try {
      if (file.size <= PART_BYTES * 2) entry = (JSON.parse(await server.put(`/media/${id}/file`, file, m?.mime || file.type, at)) as { entry: Media }).entry
      else {
        const state = (await (await server.request(`/media/${id}/parts`)).json()) as { parts: number[]; entry?: Media }
        if (state.entry) entry = state.entry
        else {
          const count = Math.ceil(file.size / PART_BYTES)
          for (let n = 1; n <= count; n++) {
            if (state.parts.includes(n)) continue
            const from = (n - 1) * PART_BYTES
            await server.put(`/media/${id}/parts/${n}`, file.slice(from, from + PART_BYTES), 'application/octet-stream', (sent) => at(from + sent))
          }
          entry = await entryOf(await server.request(`/media/${id}/parts`, { method: 'POST' }))
        }
      }
    } catch (err) {
      // a file that can't be read looks like a lost connection
      if ((err as SendError).kind === 'offline' && this.host.online() && !(await isReadable(file))) throw failed('unreadable')
      throw err
    }
    // the last chance to notice that something got lost on the way
    if (!entry.ready || isLost(entry) || (!entry.props.written && entry.size !== file.size)) throw refused(409)
    progress(id, 1)
    // how many others have it whole now
    const elsewhere = this.links.filter((l) => l.row.id === row.id || !this.rows(`peer = ? AND id = ? AND kind = 'file'`, l.row.id, id).length).map((l) => l.row.kind)
    if (r.data === null && mayDrop(SERVERS.device, elsewhere) && !stays(id)) await files.delete([id])
    return entry
  }
  private async sendStream({ server }: Link, id: string): Promise<Media | undefined> {
    const small = await this.anywhere(id, 'stream')
    if (!small) return undefined
    const run = `of=stream&run=${crypto.randomUUID()}`
    for (let n = 1; (n - 1) * PART_BYTES < small.size; n++) await server.put(`/media/${id}/parts/${n}?${run}`, small.slice((n - 1) * PART_BYTES, n * PART_BYTES), 'application/octet-stream')
    return entryOf(await server.request(`/media/${id}/parts?${run}`, { method: 'POST' }))
  }

  state(peer: string): Pick<PeerState, 'files' | 'changes'> {
    const files: Waiting[] = [], changes = new Map<string, WaitingChange>()
    const list = this.host.sql.exec<Out & { bytes: number }>(`SELECT o.n, o.kind, o.id, o.tries, o.fault, COALESCE(LENGTH(o.data), m.size, 0) AS bytes FROM outbox o LEFT JOIN media m ON m.id = o.id WHERE peer = ? AND kind NOT IN ('geo', 'usage', 'counts') ORDER BY n`, peer).toArray()
    for (const r of list) {
      const fault = r.fault ? (JSON.parse(r.fault) as Fault) : undefined
      if (r.kind === 'file') files.push({ id: r.id, size: r.bytes, stage: this.stages.get(r.id) ?? 'waiting', fault, tries: r.tries })
      else {
        const what = ({ text: 'text', parts: 'found', photo: 'photo', stream: 'stream' } as Partial<Record<Kind, WaitingChange['what']>>)[r.kind] ?? 'entry'
        const known = changes.get(`${what} ${r.id}`)
        changes.set(`${what} ${r.id}`, { id: r.id, what, fault: fault ?? known?.fault })
      }
    }
    return { files, changes: [...changes.values()] }
  }
}
/** so many files are sent at once */
export const LANES = 3
