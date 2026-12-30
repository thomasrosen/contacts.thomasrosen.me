import { wholeSum, type Media } from '../model/media'
import { mayDrop, SERVERS, type ServerKind } from './kinds'
import type { FileStore, Sql } from './ports'

/*
 * Where the originals are, besides on this server. An archive (a disk at home) can't be asked: it is
 * often off, and nobody outside reaches it. So it says itself what it has:
 *
 * - `held`: these files lie here whole, their checksum was just compared. The entry names the archive
 *   (`homes`). If the file never was in the cloud, it counts as arrived from now on, but `away`.
 * - `gone`: these are not found here any more. Nothing else changes; the entry stays.
 *
 * Deleting an original in the cloud is only ever started by an archive that has just read its own
 * copy from the disk once more, from the first to the last byte, and says its checksum (`free`). A
 * note from some time ago that it has the file is never enough. And only an archive that is set to it
 * may: `deleteOriginals` in its YAML file, off by default (`frees` here). `videos`: only videos, whose
 * small version stays to be watched.
 *
 * Nobody outside can look into an archive, so it also says how much room it takes (`used`).
 */

/** What takes how much space on a server, in bytes. */
export type Used = {
  originals: number
  /** with the small versions of videos and the profile pictures */
  previews: number
  /** the address book itself */
  contacts: number
  /** the rest of the database: entries and texts of files, addresses */
  data: number
  backups: number
  /** so much it may still take: what is free on the disk, or less if somebody set a limit */
  free?: number
  /** the most it may take, as somebody has set it */
  most?: number
}
const PARTS = ['originals', 'previews', 'contacts', 'data', 'backups', 'free', 'most'] as const
const asUsed = (u: Partial<Used> | undefined) => (u ? (Object.fromEntries(PARTS.flatMap((k) => (Number.isFinite(u[k]) && u[k]! >= 0 ? [[k, Math.round(u[k]!)]] : []))) as Used) : undefined)

/** Whether the cloud may delete originals an archive has: none, all, or only those of videos. */
export type Frees = boolean | 'videos'
export type ServerInfo = { id: string; name: string; kind: ServerKind; seenAt: number; /** the cloud may delete an original as soon as this archive has it */ frees?: Frees; used?: Used; /** the addresses it can be reached at, from this computer or at home */ at?: string[] }
/** `hash`: as in the entry (`fileHash`, mediaFile.ts). */
export type Held = { id: string; hash: string; size: number }
/** `sha256`: of the whole file, read now. */
export type Read = { id: string; sha256: string; size: number }
export type Archived = { /** files with an original */ all: number; bytes: number; /** those no archive has */ missing: number; missingBytes: number; /** those only an archive has */ away: number }

/** so many files in one request */
export const HELD = 500
export const FREE = 50

type HomesHost = {
  sql: Sql
  files: FileStore
  kind?: ServerKind
  /** on so many archives an original has to be before it is deleted here (kinds.ts) */
  copies?: number
  transaction: <T>(f: () => T) => T
  get: (id: string) => Media | undefined
  change: (id: string, f: (m: Media) => Media) => Media | undefined
}

const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } })
const fail = (status: number, text: string) => new Response(text, { status })

const isFilm = (m: Media) => m.mime.startsWith('video/')
/**
 * Whether the cloud can do without the original, whoever else has it: everything that is made from it is there.
 * A video has a small version (0: it is watched from the original itself).
 */
const doneWith = (m: Media) =>
  m.ready && !m.away && !m.purged && !m.deletedAt && !m.props.written && !m.props.sheet && (m.preview === 'ok' || m.preview === 'none') && !(isFilm(m) && !m.props.video?.stream)

export class Homes {
  private host: HomesHost
  constructor(host: HomesHost) {
    this.host = host
    host.sql.exec('CREATE TABLE IF NOT EXISTS servers (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, seen_at INTEGER NOT NULL, frees INTEGER NOT NULL DEFAULT 0, used TEXT, at TEXT)')
    const has = host.sql.exec<{ name: string }>('PRAGMA table_info(servers)').toArray().map((c) => c.name)
    for (const [name, type] of [['frees', 'INTEGER NOT NULL DEFAULT 0'], ['used', 'TEXT'], ['at', 'TEXT']]) if (!has.includes(name)) host.sql.exec(`ALTER TABLE servers ADD COLUMN ${name} ${type}`)
  }

  servers = (): ServerInfo[] => this.host.sql.exec<{ id: string; name: string; kind: ServerKind; seen_at: number; frees: number; used: string | null; at: string | null }>('SELECT * FROM servers ORDER BY name').toArray().map(({ seen_at, frees, used, at, ...s }) => ({ ...s, seenAt: seen_at, ...(frees ? { frees: frees === 2 ? ('videos' as const) : true } : {}), ...(used ? { used: JSON.parse(used) as Used } : {}), ...(at ? { at: JSON.parse(at) as string[] } : {}) }))
  meet({ id, name, kind, frees, used, at: places }: Omit<ServerInfo, 'seenAt'>, at = Date.now()) {
    const where = Array.isArray(places) ? places.filter((p) => typeof p === 'string' && /^https?:\/\/[^/\s]{1,200}$/.test(p)).slice(0, 10) : []
    this.host.sql.exec('INSERT INTO servers (id, name, kind, seen_at, frees, used, at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, kind = excluded.kind, seen_at = excluded.seen_at, frees = excluded.frees, used = excluded.used, at = excluded.at', String(id).slice(0, 60), String(name).slice(0, 100), kind, at, kind !== 'archive' ? 0 : frees === true ? 1 : frees === 'videos' ? 2 : 0, used ? JSON.stringify(asUsed(used)) : null, where.length ? JSON.stringify(where) : null)
  }
  /** Heard from another server: only if it is newer. Whether this one may delete for it, an archive only says itself. */
  heard(s: ServerInfo) {
    const own = this.servers().find((x) => x.id === s.id)
    if (!own || own.seenAt < s.seenAt) this.meet({ ...s, frees: own?.frees }, s.seenAt)
  }
  private archive = (id: string) => this.servers().some((s) => s.id === id && s.kind === 'archive')

  /** Gives those that are not the file of the entry (or have none). */
  held(server: string, files: Held[]): string[] {
    return this.host.transaction(() =>
      files.flatMap(({ id, hash, size }) => {
        const m = this.host.get(id)
        if (!m || m.purged || m.props.written || m.hash !== hash || (m.ready && m.size !== size)) return [id]
        if (m.ready && m.homes?.includes(server)) return []
        this.host.change(id, (x) => ({ ...x, homes: [...(x.homes ?? []).filter((h) => h !== server), server], ...(x.ready ? {} : { ready: true, away: true as const, size, preview: x.preview === 'wait' ? 'client' : x.preview }) }))
        return []
      }),
    )
  }
  gone(server: string, ids: string[]) {
    this.host.transaction(() => {
      for (const id of ids) if (this.host.get(id)?.homes?.includes(server)) this.host.change(id, (m) => ({ ...m, homes: m.homes!.filter((h) => h !== server) }))
    })
  }

  archived(): Archived {
    const { sql } = this.host, none = `(homes IS NULL OR homes = '[]')`
    return sql.exec<Archived>(`SELECT COUNT(*) AS "all", COALESCE(SUM(size), 0) AS bytes, COALESCE(SUM(${none}), 0) AS missing, COALESCE(SUM(CASE WHEN ${none} THEN size ELSE 0 END), 0) AS missingBytes, COALESCE(SUM(away), 0) AS away FROM media WHERE ready = 1 AND purged = 0 AND props NOT LIKE '%"written":true%'`).toArray()[0]
  }

  /** Only the cloud, and only for an archive that says now that it is set to that. */
  private mayFree = (server: string): Frees => (this.host.kind === 'relay' && this.servers().find((s) => s.id === server && s.kind === 'archive')?.frees) || false
  /** What this server would delete if that archive proves that it has it. `unread`: instead those of which nobody knows the checksum of the whole file yet; without it none goes. */
  freeable(server: string, unread = false): string[] {
    const may = this.mayFree(server)
    if (!may) return []
    return this.host.sql.exec<{ id: string }>(`SELECT id FROM media WHERE ready = 1 AND away = 0 AND purged = 0 AND deleted_at IS NULL AND homes LIKE ? ${may === 'videos' ? `AND mime LIKE 'video/%'` : ''} LIMIT 1000`, `%${JSON.stringify(server)}%`).toArray().flatMap(({ id }) => ((m) => (doneWith(m) && !wholeSum(m) === unread ? [id] : []))(this.host.get(id)!)).slice(0, FREE)
  }
  /** Deletes the originals of which that archive has just read exactly the same. Gives those that went. */
  async free(server: string, files: Read[]): Promise<string[]> {
    const may = this.mayFree(server)
    if (!may) return []
    const known = this.servers(), out: string[] = []
    for (const { id, sha256, size } of files) {
      const m = this.host.get(id)
      if (!m || !doneWith(m) || (may === 'videos' && !isFilm(m)) || wholeSum(m) !== sha256 || m.size !== size || !m.homes?.includes(server)) continue
      if (!mayDrop({ ...SERVERS.relay, copies: this.host.copies ?? SERVERS.relay.copies }, m.homes.flatMap((h) => known.find((s) => s.id === h)?.kind ?? []))) continue
      // what is watched from now on has to lie here, not only be said to
      if (isFilm(m) && !(await this.host.files.get(`stream/${id}`, { offset: 0, length: 1 }))) continue
      // said first: if the deleting fails, a file too many is left, never an entry without one
      this.host.change(id, (x) => ({ ...x, away: true }))
      await this.host.files.delete([id])
      out.push(id)
    }
    return out
  }

  /** `seen`: of an account that does not see everything, whether it sees an entry; what it says of others is not taken. */
  async request(request: Request, path: string, seen?: (id: string) => boolean): Promise<Response | undefined> {
    const read = async <T>() => (await request.json()) as T, { method } = request
    if (path === '/media/servers' && method === 'GET') return json(this.servers())
    if (path === '/media/servers' && method === 'POST') {
      const s = await read<ServerInfo>()
      if (!s.id || !s.name || !['archive', 'relay', 'device'].includes(s.kind)) return fail(400, 'Bad server')
      this.meet(s)
      return json({ servers: this.servers(), frees: !!this.mayFree(s.id) })
    }
    if (path === '/media/archived' && method === 'GET') return json(this.archived())
    if (path === '/media/freeable' && method === 'GET') {
      const asked = new URL(request.url).searchParams
      return json(this.freeable(asked.get('server') ?? '', asked.has('unread')).filter((id) => !seen || seen(id)))
    }
    if (method !== 'POST' || !['/media/held', '/media/gone', '/media/free'].includes(path)) return undefined
    const { server, files = [], ids = [] } = await read<{ server: string; files?: (Held & Read)[]; ids?: string[] }>()
    if (!this.archive(server)) return fail(403, 'Not an archive that is known here')
    if (files.length > HELD || ids.length > HELD) return fail(400, 'Too many')
    const mine = <T extends { id: string }>(list: T[]) => (seen ? list.filter((f) => seen(f.id)) : list)
    if (path === '/media/held') return json({ refused: [...this.held(server, mine(files)), ...files.filter((f) => seen && !seen(f.id)).map((f) => f.id)] })
    if (path === '/media/free') return json({ freed: await this.free(server, mine(files).slice(0, FREE)) })
    this.gone(server, seen ? ids.filter(seen) : ids)
    return json({})
  }
}
