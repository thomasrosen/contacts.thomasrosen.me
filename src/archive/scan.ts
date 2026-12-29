import { watch, type FSWatcher } from 'node:fs'
import { readdir, rm, rmdir, stat } from 'node:fs/promises'
import { join, posix } from 'node:path'
import { copiesOnDisk, sameName } from '../model/copies'
import { uid } from '../model/ids'
import { differsInside, type Copy, type Media, type MediaProps } from '../model/media'
import type { Sql } from '../server/ports'
import { dirOf, nameFor, SAME_TIME, sumsOf, type ArchiveFiles, type DiskRow, type Sums } from './files'

/*
 * Keeps up with what happens in the folder: new files, moved and renamed ones, those that are gone.
 * The whole folder is looked through at the start, when something moved in it, and every hour; a file
 * that looks as it did (place, size, time) is not read again.
 *
 * A file is recognised by its checksum. So one that turns up elsewhere is the same one, and a second
 * copy adds nothing. That something is gone is only believed when the whole folder was looked
 * through without a mistake and the disk is still there.
 *
 * Every known file is then put into the folder of its month (`sorted`; not in a home folder), also when its date is changed later, and folders with nothing left in them go. What is
 * skipped here stays where it is, and with it the folder around it.
 */

/** a file somebody is still copying: only touched after it was left alone for so long */
const SETTLED = 4000
const AFTER = 1500
const HOURLY = 60 * 60_000
/** A folder goes only when nothing happened in it for so long: somebody may just be copying into it. */
const quiet = () => Number(process.env.CONTACTS_QUIET) || 60_000
/** so many are looked at before others get their turn */
const AT_ONCE = 100

const SKIPPED_DIRS = /\.(app|photoslibrary|photolibrary|aplibrary|lrdata|lrlibrary|migratedphotolibrary)$|^(\$RECYCLE\.BIN|System Volume Information|#recycle|@eaDir)$/i
const SKIPPED = /^(\.|~\$)|^(Thumbs\.db|desktop\.ini|Icon\r)$|\.(aae|xmp|tmp|part|partial|crdownload|download)$/i
/** Folders that are one document: what is in them is never moved. */
const BUNDLE = /\.(pages|numbers|key|rtfd|graffle|sketch|band|logicx|fcpbundle|imovielibrary|imovieproject|tvlibrary|musiclibrary|theater|cocatalog|cosessiondb|dvdmedia|bundle|framework|plugin|xcodeproj|xcworkspace|playground|scriptd|sparsebundle|backupbundle|lrcat-data)$/i
const inBundle = (path: string) => path.split('/').slice(0, -1).some((d) => BUNDLE.test(d))
/** what Finder and Windows leave in a folder: does not keep it */
const JUNK = /^(\.(_\.)?DS_Store|\.localized|Thumbs\.db|desktop\.ini|Icon\r)$/i
/** "*.log", "Rohdaten" */
const matcher = (names: string[]) => {
  const all = names.map((n) => new RegExp(`^${n.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i'))
  return (name: string) => all.some((r) => r.test(name))
}

export type FolderHost = {
  folder: string
  sql: Sql
  files: ArchiveFiles
  ignore: string[]
  /** everything is put into folders by date */
  sorted: boolean
  /** the disk is there, and it is the right one */
  there: () => boolean
  /** Whether everything of the address book is known here; before that a file could seem new that isn't. */
  ready: () => boolean
  /** A file nobody knows: gives the ID of its new entry. */
  fresh: (path: string, sums: Sums, mtime: number) => Promise<string>
  /** Files of these entries are here, or are not any more. */
  found: (list: { id: string; hash: string; size: number }[]) => void
  lost: (ids: string[]) => void
  /** this server, and how an entry says which originals lie on its disk (copies.ts) */
  id: string
  entry: (id: string) => Media | undefined
  tell: (id: string, copies: Copy[]) => Promise<unknown>
  changed: () => void
}
export type Reading = { /** still to be read */ left: number; done: number; path?: string }

export class Folder {
  private host: FolderHost
  private watcher?: FSWatcher
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private stopped = false
  reading: Reading = { left: 0, done: 0 }
  /** those that could not be read, and why */
  faults = new Map<string, string>()
  /** those that could not be put where they belong, and why */
  stuck = new Map<string, string>()
  /** the folders in it, and when something last happened there, before anything was moved */
  private dirs = new Map<string, number>()
  /** up to which change of the entries everything lies where it belongs */
  private sortedTo?: number
  /** looked through once since the start */
  known = false
  constructor(host: FolderHost) {
    this.host = host
  }

  start() {
    try {
      this.watcher = watch(this.host.folder, { recursive: true }, (_, name) => !(name && /^\.contacts([/\\]|$)/.test(name)) && this.soon())
      this.watcher.on('error', (err) => console.error('watch', err))
    } catch (err) {
      // then only every hour
      console.error('watch', err)
    }
    this.soon(0)
  }
  stop() {
    this.stopped = true
    this.watcher?.close()
    for (const t of this.timers.values()) clearTimeout(t)
  }
  private after(name: string, ms: number, f: () => void) {
    clearTimeout(this.timers.get(name))
    if (!this.stopped) this.timers.set(name, setTimeout(f, ms))
  }
  soon(ms = AFTER) {
    this.after('scan', ms, () => void this.scan())
  }

  private running?: Promise<void>
  private once = false
  scan(): Promise<void> {
    if (this.running) {
      this.once = true
      return this.running
    }
    return (this.running = this.look()
      .then(() => this.sort())
      .then(() => this.doubles())
      .then(() => this.dissolve())
      .catch((err) => {
        console.error('scan', err)
        this.after('again', 30_000, () => this.soon(0))
      })
      .finally(() => {
        this.running = undefined
        this.after('hourly', HOURLY, () => this.soon(0))
        if (this.once) this.soon()
        this.once = false
        this.reading = { left: 0, done: 0 }
        this.host.changed()
      }))
  }

  /** Every file in it, however deep. Throws when a part could not be looked at: then nothing counts as gone. */
  private async *walk(): AsyncGenerator<{ path: string; size: number; mtime: number; ino: string }> {
    const mine = matcher(this.host.ignore), dirs = ['']
    this.dirs.clear()
    for (let dir = dirs.pop(); dir !== undefined; dir = dirs.pop()) {
      if (dir && this.host.sorted) {
        const s = await stat(join(this.host.folder, dir)).catch(() => null)
        if (s) this.dirs.set(dir, Math.max(s.mtimeMs, s.ctimeMs))
      }
      for (const e of await readdir(join(this.host.folder, dir), { withFileTypes: true })) {
        if (SKIPPED.test(e.name) || mine(e.name)) continue
        const path = dir ? `${dir}/${e.name}` : e.name
        if (e.isDirectory()) SKIPPED_DIRS.test(e.name) || dirs.push(path)
        else if (e.isFile()) {
          // it can be gone since it was listed
          const s = await stat(join(this.host.folder, path)).catch(() => null)
          if (s) yield { path, size: s.size, mtime: s.mtimeMs, ino: String(s.ino) }
        }
      }
    }
  }

  private async look() {
    const { host } = this, { sql, files } = host
    if (!host.ready() || !host.there()) return void this.soon(3000)
    const seen = new Set<string>(), news: { path: string; size: number; mtime: number; ino: string }[] = []
    const rows = new Map(files.row('1').map((r) => [r.path, r])), back: DiskRow[] = []
    let late = false
    for await (const f of this.walk()) {
      if (this.stopped) return
      seen.add(f.path)
      const r = rows.get(f.path)
      if (r && r.size === f.size && Math.abs(r.mtime - f.mtime) < SAME_TIME) {
        if (r.gone !== null) back.push(r)
      } else if (Date.now() - f.mtime < SETTLED && f.mtime <= Date.now()) late = true
      else news.push(f)
    }
    if (!host.there()) return void this.soon(3000)
    for (const r of back) sql.exec('UPDATE disk SET gone = NULL WHERE path = ?', r.path)
    this.found(back)

    /** not where it was, by its checksum */
    const away = new Map<string, DiskRow[]>()
    for (const r of rows.values()) if (!seen.has(r.path)) away.set(r.sum, [...(away.get(r.sum) ?? []), r])
    const byNode = new Map([...away.values()].flat().map((r) => [`${r.ino} ${r.size}`, r]))
    this.reading = { left: news.length, done: 0 }
    host.changed()
    let whole = true
    for (const f of news) {
      if (this.stopped) return
      this.reading = { ...this.reading, path: f.path }
      try {
        // only its name or place is another one: nothing to read
        const moved = f.ino !== '0' ? byNode.get(`${f.ino} ${f.size}`) : undefined
        const same = moved && Math.abs(moved.mtime - f.mtime) < 1 ? moved : undefined
        await this.meet(f, same ?? (await this.read(f)), away)
        this.faults.delete(f.path)
      } catch (err) {
        if (!host.there()) return void this.soon(3000)
        whole = false
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') this.once = true
        else {
          console.error('file', f.path, err)
          this.faults.set(f.path, String((err as Error).message ?? err))
        }
      }
      this.reading = { ...this.reading, left: this.reading.left - 1, done: this.reading.done + 1 }
      host.changed()
    }
    if (late) this.after('late', SETTLED, () => this.soon(0))
    // only now, after every new file was compared with them; one that is still being copied may be one of them
    if (!whole || late || !host.there()) return
    const gone: string[] = []
    for (const r of [...away.values()].flat()) {
      if (r.gone !== null || !files.row('path = ? AND gone IS NULL', r.path).length) continue
      sql.exec('UPDATE disk SET gone = ? WHERE path = ?', Date.now(), r.path)
      if (!files.row('media = ? AND gone IS NULL', r.media).length) gone.push(r.media)
    }
    if (gone.length) host.lost([...new Set(gone)])
    this.known = true
  }

  // ---------------------------------------------------------------- where everything belongs

  /** The entries changed, maybe the date of one: only those are looked at. The search does all the others. */
  follow() {
    const { sortedTo, doublesTo } = this
    if (this.running || this.stopped || doublesTo === undefined || this.newest() === doublesTo) return
    this.running = (sortedTo === undefined ? Promise.resolve() : this.sort(sortedTo))
      .then(() => this.doubles(doublesTo))
      .catch((err) => console.error('sort', err))
      .finally(() => {
        this.running = undefined
        if (this.once) this.soon()
        this.once = false
      })
  }
  private newest = () => this.host.sql.exec<{ n: number }>('SELECT COALESCE(MAX(seq), 0) AS n FROM media').toArray()[0].n

  /** Puts what is known into the folder of its month. `since`: only those whose entry changed after that. */
  private async sort(since?: number) {
    const { host } = this, { sql, files } = host
    if (!host.sorted || !host.ready() || !host.there()) return
    const to = this.newest()
    const paths = (since === undefined ? sql.exec<{ path: string }>('SELECT path FROM disk WHERE gone IS NULL') : sql.exec<{ path: string }>('SELECT d.path FROM media m JOIN disk d ON d.media = m.id WHERE m.seq > ? AND d.gone IS NULL', since)).toArray().map((r) => r.path)
    if (since === undefined) this.stuck.clear()
    for (let i = 0; i < paths.length; i += AT_ONCE) {
      if (this.stopped || !host.there()) return
      const some = JSON.stringify(paths.slice(i, i + AT_ONCE))
      for (const r of sql.exec<DiskRow & { props: string | null; created_at: number; purged: number }>('SELECT d.*, m.props, m.created_at, m.purged FROM disk d LEFT JOIN media m ON m.id = d.media WHERE d.gone IS NULL AND d.path IN (SELECT value FROM json_each(?))', some).toArray()) {
        const dir = posix.dirname(r.path)
        if (r.props === null || inBundle(r.path)) continue
        // thrown away in the app: its date is gone with the entry, so where it was sorted to is right
        if (r.purged && /^\d{4}(\/\d{4}-\d\d)?$/.test(dir)) continue
        const right = dirOf(JSON.parse(r.props) as MediaProps, r.created_at)
        if (dir === right) continue
        try {
          // if somebody changed it just now, the next search reads it again first
          files.move(r, right)
          this.stuck.delete(r.path)
        } catch (err) {
          if (!host.there()) return
          console.error('sort', r.path, err)
          this.stuck.set(r.path, String((err as Error).message ?? err))
        }
      }
      await new Promise((r) => setImmediate(r))
    }
    this.sortedTo = to
  }

  private doublesTo?: number
  /** The same file more than once in the folder: the entry names each of them, and those somebody deleted in the app are put aside. `since`: as with `sort`. */
  private async doubles(since?: number) {
    const { host } = this, { sql, files } = host
    if (!this.known || !host.ready() || !host.there()) return
    const to = this.newest(), said = `m.props LIKE '%"copies"%'`
    const ids = since === undefined ? sql.exec<{ id: string }>(`SELECT media AS id FROM disk WHERE gone IS NULL GROUP BY media HAVING COUNT(*) > 1 UNION SELECT id FROM media m WHERE ${said}`) : sql.exec<{ id: string }>(`SELECT id FROM media m WHERE seq > ? AND ${said}`, since)
    for (const { id } of ids.toArray()) {
      if (this.stopped || !host.there()) return
      const m = host.entry(id)
      if (!m || m.purged || m.deletedAt || m.props.written) continue
      const rows = files.row('media = ? AND gone IS NULL ORDER BY path', id), name = (r: DiskRow) => posix.basename(r.path), mine = (m.props.copies ?? []).filter((c) => c.on === host.id)
      const main = rows.find((r) => sameName(name(r), nameFor(m.name))) ?? rows.find((r) => !mine.some((c) => sameName(c.name, name(r)))) ?? rows[0], others = rows.filter((r) => r !== main)
      const { copies, drop } = copiesOnDisk(m, host.id, others.map((r) => ({ name: name(r), at: Math.round(r.mtime) })), uid)
      const gone = new Set<Copy>()
      for (const c of drop) {
        const row = others.find((r) => sameName(name(r), c.name))
        // never the last one, whatever the entry says
        if (main && row && (await files.aside(row, main).catch((err) => void console.error('aside', c.name, err)))) gone.add(c)
      }
      const now = copies.filter((c) => !gone.has(c))
      if (JSON.stringify(now) !== JSON.stringify(m.props.copies ?? [])) await host.tell(id, now)
    }
    this.doublesTo = to
  }

  /** Folders with nothing in them go, the deepest first. */
  private async dissolve() {
    const { host } = this
    if (!host.sorted || !host.ready()) return
    let young = false
    for (const [dir, at] of [...this.dirs].sort(([a], [b]) => b.split('/').length - a.split('/').length)) {
      if (this.stopped || !host.there()) return
      if (inBundle(`${dir}/`)) continue
      const path = join(host.folder, dir), left = await readdir(path).catch(() => null)
      if (!left?.every((name) => JUNK.test(name))) continue
      if (Date.now() - at < quiet()) {
        young = true
        continue
      }
      // fails if something came into it just now, and that is right
      for (const name of left) await rm(join(path, name)).catch(() => {})
      await rmdir(path).catch(() => {})
    }
    if (young) this.after('young', quiet(), () => this.soon(0))
  }

  /** Read whole, and nobody wrote in it meanwhile. */
  private async read(f: { path: string; size: number; mtime: number }): Promise<Sums> {
    const at = join(this.host.folder, f.path), sums = await sumsOf(at), s = await stat(at)
    if (s.mtimeMs !== f.mtime || s.size !== f.size) {
      this.once = true
      throw Object.assign(new Error('changed while it was read'), { code: 'ENOENT' })
    }
    return sums
  }

  private async meet(f: { path: string; size: number; mtime: number; ino: string }, { size, sum, hash }: Sums, away: Map<string, DiskRow[]>) {
    const { sql, files, fresh } = this.host, before = files.row('path = ?', f.path)[0]
    const remember = (media: string, as = hash) => files.note({ ...f, size, sum, hash: as, media })
    // only its time is another one
    if (before?.sum === sum) {
      remember(before.media, before.hash)
      return this.found([before])
    }
    const known = files.row('sum = ?', sum)[0]
    if (known) {
      const old = away.get(sum)?.pop()
      if (old) sql.exec('DELETE FROM disk WHERE path = ?', old.path)
      remember(known.media, known.hash)
      this.found([known])
    } else {
      const entry = sql.exec<{ id: string; props: string }>('SELECT id, props FROM media WHERE hash = ? AND purged = 0', hash).toArray().map(({ id, props }) => ({ id, hash, props: JSON.parse(props) as MediaProps })).find((m) => !differsInside(m, { hash: sum }))
      if (entry) {
        remember(entry.id)
        if (!entry.props.written) this.found([{ media: entry.id, hash, size }])
      } else remember(await fresh(f.path, { size, sum, hash }, f.mtime))
    }
    // something else was in this place before
    if (before && !files.row('media = ? AND gone IS NULL', before.media).length && !away.get(before.sum)?.length) {
      if (!(await files.whereIs(before.media))) this.host.lost([before.media])
    }
  }
  private found(rows: Pick<DiskRow, 'media' | 'hash' | 'size'>[]) {
    if (rows.length) this.host.found(rows.map((r) => ({ id: r.media, hash: r.hash, size: r.size })))
  }
}
