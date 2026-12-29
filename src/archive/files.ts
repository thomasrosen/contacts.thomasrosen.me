import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, openAsBlob, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { mkdir, open, readFile, rename, rm, stat, statfs } from 'node:fs/promises'
import { basename, dirname, extname, join, posix } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeStream } from 'node:stream/web'
import type { PeersHost } from '../server/peerTypes'
import { WrongFile, type FileStore, type Sql } from '../server/ports'
import { differsInside, takenAt, type Media, type MediaProps } from '../model/media'
import { OWN } from './config'
import { MOST, type Bucket } from './r2'

/*
 * The files of an archive: a folder somebody else uses, too. The originals lie in it under their own
 * names, in folders by date; which is which stands in the table `disk`. A file is known by its
 * checksum, not by its place, so it can be moved and renamed (scan.ts finds it again).
 *
 * This server never deletes or changes an original, whoever asks for it. It only moves them, into the folder
 * of their month, and one of several that are the same, which somebody deleted in the app, to `.contacts/deleted`. What it makes itself (previews, small versions of videos) is in `.contacts`.
 *
 * As a cloud (`kind: relay`) it is different: originals it is sent are copies of its own, below `.contacts/originals`
 * or in a bucket (r2.ts), and only those it may delete again. Whatever it is set to, it finds what is in any of them.
 */

/** files up to this size have the checksum of all of it as their hash (`fileHash`, mediaFile.ts) */
const WHOLE = 256 * 1024 * 1024
const HEAD = 8 * 1024 * 1024
/** never filled up further than this */
const SPARE = 2_000_000_000
/** some disks know the time only to two seconds */
export const SAME_TIME = 2001

export type Sums = { size: number; /** SHA-256 of the whole file */ sum: string; /** as entries have it */ hash: string }
/** Reads a file from the first to the last byte. */
export async function sumsOf(path: string): Promise<Sums> {
  const whole = createHash('sha256'), { size } = await stat(path)
  let n = 0
  for await (const piece of createReadStream(path, { highWaterMark: 1024 * 1024 }) as AsyncIterable<Buffer>) {
    whole.update(piece)
    n += piece.byteLength
  }
  if (n !== size) throw new Error(`changed while it was read: ${path}`)
  const sum = whole.digest('hex')
  if (size <= WHOLE) return { size, sum, hash: sum }
  const ends = createHash('sha256'), file = await open(path)
  try {
    const part = Buffer.alloc(HEAD)
    for (const at of [0, size - HEAD]) {
      await file.read(part, 0, HEAD, at)
      ends.update(part)
    }
  } finally {
    await file.close()
  }
  return { size, sum, hash: `${size}-${ends.digest('hex')}` }
}

/** `path`: from the folder on. `gone`: when it was not found any more. */
export type DiskRow = { path: string; size: number; mtime: number; ino: string; sum: string; hash: string; media: string; gone: number | null }
type Entry = { name: string; mime: string; hash: string; size: number; props: string; created_at: number }

/** IDs tell capitals apart, the disks of a Mac don't. */
const safe = (key: string) => key.replace(/[A-Z]/g, (c) => `^${c.toLowerCase()}`)
/** Folders with hundreds of thousands of files are slow. */
const placeOf = (key: string) => {
  const parts = safe(key).split('/'), name = parts.pop()!
  return join(...parts, name.replace(/\^/g, '').slice(0, 2), name)
}
/** Anything that can be the name of a file on every kind of disk. */
export const nameFor = (name: string) => {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '_').replace(/[. ]+$/, ''), ext = extname(clean).slice(0, 20)
  return `${basename(clean, extname(clean)).slice(0, 120) || 'Datei'}${ext}`
}
/** Where a file belongs: "2023/2023-07", or "2023" when no more is known. When it was taken, else when it was added. */
export function dirOf(props: MediaProps, createdAt: number): string {
  const day = /^\d{4}(-\d\d)?/.exec(takenAt({ props } as Media))?.[0] ?? new Date(createdAt).toISOString().slice(0, 7)
  return day.length === 4 ? day : `${day.slice(0, 4)}/${day}`
}
/** What other programs write next to a photo, under the same name. */
const BESIDE = ['.AAE', '.aae', '.xmp', '.XMP']
const kindOf = (head: Uint8Array) => (head[0] === 0xff && head[1] === 0xd8 ? 'image/jpeg' : String.fromCharCode(...head.slice(8, 12)) === 'WEBP' ? 'image/webp' : undefined)
const web = (s: Readable) => Readable.toWeb(s) as unknown as ReadableStream

export type ArchiveFiles = FileStore & PeersHost['files'] & {
  /** where the original of an entry lies, if it is there */
  whereIs(id: string): Promise<string | undefined>
  /** Takes a file that was loaded: compares it with its entry and puts it in its place. Throws a `WrongFile`. */
  take(id: string, body: ReadableStream): Promise<Sums>
  has(key: string): boolean
  row(where: string, ...args: (string | number)[]): DiskRow[]
  note(row: Omit<DiskRow, 'gone'>): void
  /** Puts a file into another folder, with what belongs to it. false: it is not as it was last seen, so nothing was done. */
  move(row: DiskRow, dir: string): boolean
  /** Puts one of two files that are the same to the last byte aside (`.contacts/deleted`); both are read once more before. false: one of them is not what it was. */
  aside(row: DiskRow, other: DiskRow): Promise<boolean>
  full(size: number): Promise<boolean>
  /** what this server made itself, in bytes */
  made(): number
}

/** Originals of a cloud: in its own folder, or in the bucket if there is one. */
export type OwnOriginals = { /** new ones go there, not into the folder somebody else uses */ on: boolean; bucket?: Bucket; /** new ones go into the bucket */ toBucket?: boolean }
export const originalsOf = (folder: string) => join(folder, OWN, 'originals')

/** `kept`: an original was put into the folder that was asked for by a device. */
export function archiveFiles(folder: string, sql: Sql, kept: (id: string, sums: Sums) => void = () => {}, own_: OwnOriginals = { on: false }): ArchiveFiles {
  const own = join(folder, OWN), incoming = join(own, 'incoming')
  sql.exec('CREATE TABLE IF NOT EXISTS disk (path TEXT PRIMARY KEY, size INTEGER NOT NULL, mtime REAL NOT NULL, ino TEXT NOT NULL, sum TEXT NOT NULL, hash TEXT NOT NULL, media TEXT NOT NULL, gone INTEGER)')
  sql.exec('CREATE INDEX IF NOT EXISTS disk_sum ON disk (sum)')
  sql.exec('CREATE INDEX IF NOT EXISTS disk_media ON disk (media)')
  // what this server made itself: counting the files would take minutes
  sql.exec('CREATE TABLE IF NOT EXISTS made (key TEXT PRIMARY KEY, size INTEGER NOT NULL)')
  const count = (key: string, size: number) => void sql.exec('INSERT OR REPLACE INTO made (key, size) VALUES (?, ?)', key, size)
  // what was half here when it stopped; parts of an upload go on
  mkdirSync(incoming, { recursive: true })
  for (const f of readdirSync(incoming)) if (f.endsWith('.half')) rmSync(join(incoming, f), { force: true })

  const row: ArchiveFiles['row'] = (where, ...args) => sql.exec<DiskRow>(`SELECT * FROM disk WHERE ${where}`, ...args).toArray()
  const note: ArchiveFiles['note'] = ({ path, size, mtime, ino, sum, hash, media }) =>
    void sql.exec('INSERT OR REPLACE INTO disk (path, size, mtime, ino, sum, hash, media, gone) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)', path, size, mtime, ino, sum, hash, media)
  const entryOf = (id: string) => sql.exec<Entry>('SELECT name, mime, hash, size, props, created_at FROM media WHERE id = ?', id).toArray()[0]
  const isOriginal = (key: string) => !key.includes('/')
  const whereIs = async (id: string) => {
    for (const r of row('media = ? AND gone IS NULL', id)) {
      const path = join(folder, r.path), s = await stat(path).catch(() => null)
      if (s?.isFile() && s.size === r.size) return path
    }
    return undefined
  }
  const copyOf = (id: string) => join(originalsOf(folder), placeOf(id))
  const pathOf = async (key: string) => (!isOriginal(key) ? join(own, 'files', placeOf(key)) : existsSync(copyOf(key)) ? copyOf(key) : whereIs(key))
  const half = () => join(incoming, `${randomUUID()}.half`)
  const full = async (size: number) => {
    const { bavail, bsize } = await statfs(folder)
    return bavail * bsize < size + SPARE
  }
  /** `flush`: really on the disk before it goes on; what can be made again needs no waiting. */
  const save = async (body: ReadableStream | Uint8Array, flush = true) => {
    const path = half()
    try {
      await pipeline(body instanceof Uint8Array ? Readable.from([body]) : Readable.fromWeb(body as unknown as NodeStream), createWriteStream(path, { flush }))
      return path
    } catch (err) {
      await rm(path, { force: true })
      throw err
    }
  }

  /**
   * Puts a file into a folder, never over another one. Nothing else runs in between: of two with the same name
   * the second would else take the place of the first.
   */
  const place = (from: string, dir: string, name: string, about: Omit<DiskRow, 'gone' | 'path' | 'mtime' | 'ino'>) => {
    const ext = extname(name)
    mkdirSync(join(folder, dir), { recursive: true })
    // also not in the place of one that is only missing at the moment
    const taken = (path: string) => existsSync(join(folder, path)) || row('path = ? AND media != ? AND gone IS NOT NULL', path, about.media).length > 0
    let path = posix.join(dir, name)
    for (let n = 2; taken(path); n++) path = posix.join(dir, `${basename(name, ext)} ${n}${ext}`)
    renameSync(from, join(folder, path))
    const s = statSync(join(folder, path))
    note({ ...about, path, mtime: s.mtimeMs, ino: String(s.ino) })
    return path
  }
  const move: ArchiveFiles['move'] = (r, dir) => {
    const from = join(folder, r.path), s = statSync(from, { throwIfNoEntry: false })
    if (!s?.isFile() || s.size !== r.size || Math.abs(s.mtimeMs - r.mtime) > SAME_TIME) return false
    const { size, sum, hash, media } = r, to = join(folder, place(from, dir, posix.basename(r.path), { size, sum, hash, media }))
    sql.exec('DELETE FROM disk WHERE path = ?', r.path)
    const bare = (path: string) => path.slice(0, path.length - extname(path).length)
    for (const [old, now] of [...BESIDE.map((e) => [bare(from) + e, bare(to) + e]), ...BESIDE.map((e) => [from + e, to + e])]) if (existsSync(old) && !existsSync(now)) renameSync(old, now)
    return true
  }
  const aside: ArchiveFiles['aside'] = async (r, other) => {
    if (r.path === other.path || r.sum !== other.sum) return false
    const from = join(folder, r.path), stays = join(folder, other.path), times = () => [from, stays].map((p) => statSync(p).mtimeMs).join(), before = times()
    for (const path of [stays, from]) if ((await sumsOf(path)).sum !== r.sum) return false
    if (times() !== before) return false
    const dir = join(own, 'deleted'), name = posix.basename(r.path), ext = extname(name)
    mkdirSync(dir, { recursive: true })
    let to = join(dir, name)
    for (let n = 2; existsSync(to); n++) to = join(dir, `${basename(name, ext)} ${n}${ext}`)
    renameSync(from, to)
    sql.exec('DELETE FROM disk WHERE path = ?', r.path)
    return true
  }
  /** Into the folder of the month it was taken in, under its own name. */
  const settle = (id: string, from: string, sums: Sums) => {
    const m = entryOf(id)
    if (!m) throw new WrongFile(`no entry ${id}`)
    place(from, dirOf(JSON.parse(m.props) as MediaProps, m.created_at), nameFor(m.name), { ...sums, media: id })
  }
  const takeFile = async (id: string, path: string): Promise<Sums> => {
    try {
      const m = entryOf(id), sums = await sumsOf(path)
      // what is not a checksum was given by somebody else: at least its size has to be right
      if (!m || (/^(\d+-)?[0-9a-f]{64}$/.test(m.hash) ? m.hash !== sums.hash : m.size !== sums.size)) throw new WrongFile(`not the file of ${id}`)
      if (differsInside({ hash: sums.sum }, { hash: m.hash, props: JSON.parse(m.props) as MediaProps })) throw new WrongFile(`not the file of ${id}`)
      // as entries have it, also if that is none
      const mine = { ...sums, hash: m.hash }
      if (own_.on) {
        if (own_.toBucket && own_.bucket && sums.size <= MOST) await own_.bucket.put(`originals/${id}`, path, sums.size, sums.sum)
        else {
          await mkdir(dirname(copyOf(id)), { recursive: true })
          await rename(path, copyOf(id))
        }
      } else if (!(await whereIs(id))) settle(id, path, mine)
      return mine
    } finally {
      await rm(path, { force: true })
    }
  }

  const store: ArchiveFiles = {
    row,
    note,
    move,
    aside,
    whereIs,
    full,
    made: () => sql.exec<{ n: number }>('SELECT COALESCE(SUM(size), 0) AS n FROM made').toArray()[0].n,
    take: async (id, body) => takeFile(id, await save(body)),
    has: (key) => existsSync(join(own, 'files', placeOf(key))),
    async get(key, range) {
      const path = await pathOf(key), s = path && (await stat(path).catch(() => null))
      if (!path || !s) return isOriginal(key) && own_.bucket ? own_.bucket.get(`originals/${key}`, range) : null
      const start = !range ? 0 : 'suffix' in range ? Math.max(0, s.size - range.suffix) : range.offset
      const end = range && 'offset' in range && range.length ? Math.min(s.size, start + range.length) - 1 : s.size - 1
      let type: string | undefined
      if (!isOriginal(key)) {
        const file = await open(path), head = new Uint8Array(12)
        await file.read(head, 0, 12, 0).finally(() => file.close())
        type = kindOf(head)
      }
      const body = () => createReadStream(path, { start, end: Math.max(start, end) })
      return {
        size: s.size,
        type,
        etag: `"${s.size}-${Math.round(s.mtimeMs)}"`,
        get body() {
          return s.size ? web(body()) : new Blob([]).stream()
        },
        arrayBuffer: async () => new Uint8Array(range ? Buffer.concat(await body().toArray()) : await readFile(path)).buffer as ArrayBuffer,
      }
    },
    async blob(key) {
      const path = await pathOf(key)
      if (!path || !existsSync(path)) {
        const far = isOriginal(key) && own_.bucket ? await store.get(key) : null
        return far && new Blob([await far.arrayBuffer()], { type: entryOf(key)?.mime })
      }
      return openAsBlob(path, { type: isOriginal(key) ? entryOf(key)?.mime : (await store.get(key))?.type })
    },
    async put(key, data) {
      const path = await save(new Uint8Array(data as ArrayBuffer), isOriginal(key))
      if (isOriginal(key)) return void (await takeFile(key, path))
      const to = join(own, 'files', placeOf(key))
      await mkdir(dirname(to), { recursive: true })
      await rename(path, to)
      count(key, data.byteLength)
    },
    async keep(key, blob) {
      if (!isOriginal(key)) return store.put(key, await blob.arrayBuffer())
      kept(key, await store.take(key, blob.stream()))
    },
    // the entry got another id in the cloud, where the same file was already
    became: (id, known) => {
      sql.exec('UPDATE disk SET media = ? WHERE media = ?', known, id)
      if (existsSync(copyOf(id)) && !existsSync(copyOf(known))) {
        mkdirSync(dirname(copyOf(known)), { recursive: true })
        renameSync(copyOf(id), copyOf(known))
      }
    },
    receive: async (key, body) => ({ size: (await store.take(key, body)).size }),
    // originals stay, whatever happens to their entry
    async delete(keys) {
      for (const key of keys) {
        if (isOriginal(key)) {
          // only copies of its own
          if (!own_.on) continue
          await rm(copyOf(key), { force: true })
          await own_.bucket?.delete(`originals/${key}`)
          continue
        }
        await rm(join(own, 'files', placeOf(key)), { force: true })
        sql.exec('DELETE FROM made WHERE key = ?', key)
      }
    },
    list: async () => [],
    async startParts() {
      const upload = randomUUID()
      await mkdir(join(incoming, upload), { recursive: true })
      return upload
    },
    async putPart(_key, upload, n, body) {
      const path = await save(body)
      await rename(path, join(incoming, upload, String(n)))
      return { partNumber: n, etag: String(n) }
    },
    async endParts(key, upload, parts) {
      const path = half(), out = createWriteStream(path, { flush: true })
      for (const p of parts) await pipeline(createReadStream(join(incoming, upload, String(p.partNumber))), out, { end: false })
      await new Promise<void>((done, no) => out.on('error', no).end(done))
      await rm(join(incoming, upload), { recursive: true, force: true })
      if (!isOriginal(key)) {
        const to = join(own, 'files', placeOf(key)), { size } = await stat(path)
        await mkdir(dirname(to), { recursive: true })
        await rename(path, to)
        count(key, size)
        return { size }
      }
      try {
        return { size: (await takeFile(key, path)).size }
      } catch (err) {
        if (!(err instanceof WrongFile)) throw err
        // a size it can't have: the server lets it be sent again
        return { size: -1 }
      }
    },
  }
  return store
}
