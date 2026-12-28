import { watch, type FSWatcher } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Sql } from '../server/ports'
import { sumsOf, type ArchiveFiles, type DiskRow, type Sums } from './files'

/*
 * Keeps up with what happens in the folder: new files, moved and renamed ones, those that are gone.
 * The whole folder is looked through at the start, when something moved in it, and every hour; a file
 * that looks as it did (place, size, time) is not read again.
 *
 * A file is recognised by its checksum. So one that turns up elsewhere is the same one, and a second
 * copy adds nothing. That something is gone is only believed when the whole folder was looked
 * through without a mistake and the disk is still there.
 */

/** a file somebody is still copying: only touched after it was left alone for so long */
const SETTLED = 4000
const AFTER = 1500
const HOURLY = 60 * 60_000
/** some disks know the time only to two seconds */
const SAME_TIME = 2001

const SKIPPED_DIRS = /\.(app|photoslibrary|photolibrary|aplibrary|lrdata|lrlibrary|migratedphotolibrary)$|^(\$RECYCLE\.BIN|System Volume Information|#recycle|@eaDir)$/i
const SKIPPED = /^(\.|~\$)|^(Thumbs\.db|desktop\.ini|Icon\r)$|\.(aae|xmp|tmp|part|partial|crdownload|download)$/i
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
  /** the disk is there, and it is the right one */
  there: () => boolean
  /** Whether everything of the address book is known here; before that a file could seem new that isn't. */
  ready: () => boolean
  /** A file nobody knows: gives the ID of its new entry. */
  fresh: (path: string, sums: Sums, mtime: number) => Promise<string>
  /** Files of these entries are here, or are not any more. */
  found: (list: { id: string; hash: string; size: number }[]) => void
  lost: (ids: string[]) => void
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
    for (let dir = dirs.pop(); dir !== undefined; dir = dirs.pop()) {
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
      const entry = sql.exec<{ id: string; written: number }>(`SELECT id, props LIKE '%"written":true%' AS written FROM media WHERE hash = ? AND purged = 0`, hash).toArray()[0]
      if (entry) {
        remember(entry.id)
        if (!entry.written) this.found([{ media: entry.id, hash, size }])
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
