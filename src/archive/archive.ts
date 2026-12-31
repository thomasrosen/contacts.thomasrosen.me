import { createHash, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs'
import { readFile, rename, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import * as Y from 'yjs'
import { uid } from '../model/ids'
import { hasPicture, hasPreview, PREVIEW_SIZES, wholeSum, type Media, type MediaCreate, type MediaPatch } from '../model/media'
import { readFileInfo } from '../model/mediaFile'
import { ROOM } from '../model/room'
import { getRoots } from '../model/schema'
import type { Access } from '../model/session'
import { refused } from '../model/sendError'
import type { SendError } from '../model/transfer'
import { decode, isPlain, MAX_WRITTEN } from '../model/writtenText'
import { decodeUpdates } from '../model/updates'
import { tryKey } from '../server/ai'
import { AddressBook } from '../server/book'
import type { Client } from '../server/bookHost'
import type { Archived, Frees, Read } from '../server/homes'
import { IP } from '../server/http'
import { pack, type Packed } from '../server/pack'
import { Peers } from '../server/peers'
import type { Transport } from '../server/peerTypes'
import { WrongFile } from '../server/ports'
import { databaseOf, isPassword, isTooMuch, OWN, readMark, stateOf, writeMark, type Config, type Server } from './config'
import { openDatabase, type Database } from './database'
import { bytesOf } from '../server/size'
import { archiveFiles, originalsOf, sumsOf, type Sums } from './files'
import { Bucket } from './r2'
import { Folder, type Reading } from './scan'
import { mimeOf } from './mimes'
import { Pictures } from './pictures'
import { reach } from './reach'
import { cloudUrl, withToken } from './sessions'
import { MAIN } from '../model/areas/scope'

/*
 * The start script for an archive: the same server as in the cloud and in the browser
 * (src/server/book.ts), with SQLite of Node and a folder on a disk. It brings itself up to date with
 * the cloud, and besides that
 *
 * - reads what lies in its folder (scan.ts): an entry and previews for each file, which go to the
 *   cloud; its original is never sent. Everything is put into folders by date
 * - gets every original from the cloud that it does not have, and compares its checksum
 * - keeps copies of its database
 *
 * With `database: local` it has an address book of its own. The app is signed in here. Without `servers`
 * it takes care of it alone.
 *
 * With each of its `servers` everything is kept the same (peers.ts): what one of them has, all get.
 *
 * With `kind: relay` it is a cloud of its own: nothing of the folder is read, what it is sent it keeps until
 * enough others have it (kinds.ts).
 *
 * It runs only while its folder is there (main.ts). Nothing in here ever deletes an original on
 * the disk, and nothing here deletes an entry.
 */

/** so many files are loaded at once */
const LANES = 3
/** so many pictures are made small at once, */
const MAKING = 3
/** and sent together */
const SENDING = 16
/** loaded again after it did not work: 1, 2, 4 ... minutes, at most a day */
const RETRY = 60_000, DAY = 24 * 60 * 60_000
const COPIES = 7
/** says that often how much room it takes */
const TELLING = 10 * 60_000
/** asks that often what became of the accounts of the cloud */
const FOLLOW = Number(process.env.CONTACTS_FOLLOW_EVERY) || 5 * 60_000

export type Status = {
  /** the address book: how it stands with the cloud; without one it is only here */
  cloud?: { /** which one: of several that with a problem */ name: string; /** how many there are */ n: number; connected: boolean; loaded: boolean; part: number; rejected: boolean; /** which one runs there */ version?: string; outdated: boolean; lastSyncAt: number; /** nobody there said yes yet: things are only fetched */ asked: boolean }
  /** all of them, by address */
  links: { url: string; connected: boolean; asked: boolean }[]
  /** it is a cloud: originals may go once others have them */
  relay: boolean
  /** originals here */
  files: { n: number; bytes: number }
  /** of all there are: how many no archive has, how many only an archive has */
  archived: Archived
  /** originals there are, but not here, wherever they may be */
  absent: number
  /** the folder was looked through since the start */
  known: boolean
  /** originals that were here and are not found any more */
  lost: number
  reading: Reading
  /** how many originals are still to be loaded, how many of them did not work */
  loading: { left: number; failed: number; full: boolean }
  /** nothing is left of what it may take (`maxStorage`) */
  over: boolean
  /** previews still to be made or sent */
  previews: number
  /** changes the cloud does not have yet */
  waiting: number
  faults: [path: string, why: string][]
  /** how many can't be put where they belong */
  stuck: number
  /** the home folder, chosen before 1.9.0: it stays as it is */
  tooMuch: boolean
  /** somebody can sign in here from another device. Since 1.44.0 */
  account?: boolean
}

/** What only the cloud's copy has to do with: who it is connected with, what is still to be sent, who is signed in. */
const OF_CLOUD = ['peers', 'outbox', 'unsent', 'mirrored', 'tried', 'sessions']
/** The first time the address book is only here it begins with what there is, if the cloud was used before. That one stays as it is. */
function openOwn(config: Config): Database {
  const file = databaseOf(config), other = databaseOf({ ...config, database: 'cloud' }), mark = readMark(config.folder)
  // another cloud has another address book: they must not flow into each other, so the old one is laid aside
  if (config.database === 'cloud' && mark?.of && mark.of !== cloudUrl(config) && existsSync(file)) {
    const aside = `${file.slice(0, -3)}.${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`
    for (const end of ['', '-wal']) if (existsSync(file + end)) renameSync(file + end, `${aside}.db${end}`)
    rmSync(`${file}-shm`, { force: true })
  }
  if (config.database === 'local' && !existsSync(file) && existsSync(other)) {
    const from = openDatabase(other), half = `${file}.half`
    rmSync(half, { force: true })
    try {
      from.copyTo(half)
    } finally {
      from.close()
    }
    const to = openDatabase(half)
    for (const t of OF_CLOUD) to.sql.exec(`DROP TABLE IF EXISTS ${t}`)
    to.close()
    renameSync(half, file)
  }
  return openDatabase(file)
}

/** The one of its own it had before there were accounts. */
const oldPassword = ({ password }: Config) => (password ? { stored: password, is: (given: string) => isPassword(given, password) } : undefined)
/** The app on this computer gets in without an account (desktop/). */
const isTicket = (ticket: string | undefined) => (given: string) => !!ticket && Buffer.byteLength(given) === Buffer.byteLength(ticket) && timingSafeEqual(Buffer.from(given), Buffer.from(ticket))
/** The cloud whose accounts are good here, too: accounts are only in one place. undefined: this server has its own. */
export const leaderOf = (c: Pick<Config, 'database' | 'cloud' | 'kind' | 'servers'>): { url: string; name: string } | undefined => (c.database === 'cloud' ? { url: cloudUrl(c), name: 'Cloud' } : c.kind === 'relay' ? undefined : c.servers?.find((s) => s.kind === 'relay'))
function askLeader(config: Config, accessTo: (url: string) => Access) {
  const to = leaderOf(config)
  if (!to) return undefined
  const access = accessTo(to.url)
  return async (path: string, body?: object) => {
    try {
      const res = await withToken(access, async (headers) => {
        const r = await fetch(to.url + path, { headers: { ...headers, 'content-type': 'application/json' }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20_000) })
        if (r.status === 401) throw refused(401)
        return r
      })
      return { name: to.name, res }
    } catch {
      return undefined
    }
  }
}

/** Each server it is kept the same with, the one its address book is from first. */
export const serversOf = (c: Config): Server[] => {
  const all: Server[] = [...(c.database === 'local' ? [] : [{ url: cloudUrl(c), name: 'Cloud', kind: 'relay' as const }]), ...(c.servers ?? [])]
  return all.filter((s, i) => all.findIndex((x) => x.url === s.url) === i)
}

/** `accessTo`: the session at a server; `at`: where this archive can be reached; `ticket`: lets in the app on this computer. */
export async function openArchive(config: Config, accessTo: (url: string) => Access, changed: (s: Status) => void, at: () => string[] = () => [], ticket?: string) {
  const { folder, id: me } = config, local = config.database === 'local', servers = serversOf(config), alone = !servers.length, relay = config.kind === 'relay', there = () => stateOf(config) === 'ok'
  const file = databaseOf(config), db = openOwn(config), { sql } = db, clients = new Set<Client>()
  // which folder that is was chosen by somebody: that is the yes (main.ts asks before)
  const tooMuch = !relay && isTooMuch(folder), sorted = !relay && !tooMuch
  writeMark(folder, { ...readMark(folder), id: me, ...(sorted ? { sorted } : {}), ...(local ? { local: true } : { started: true, of: cloudUrl(config) }) })
  const files = archiveFiles(folder, sql, (id, sums) => relay || has(id, sums), { on: relay, bucket: config.r2 && new Bucket(config.r2, me), toBucket: config.files === 'r2' }), pictures = new Pictures()
  let daily: number | null = null
  const COPIED = join(folder, OWN, 'copies')
  const book = new AddressBook({
    name: ROOM,
    leads: alone,
    fresh: alone,
    kind: config.kind,
    copies: config.copies,
    id: me,
    label: config.name,
    password: oldPassword(config),
    davPassword: oldPassword(config),
    first: config.first,
    ticket: isTicket(ticket),
    closed: true,
    leader: askLeader(config, accessTo),
    sql,
    transaction: db.transaction,
    aside: (why) => keepAside(why),
    databaseBytes: db.bytes,
    used: () => ({ ...(relay ? {} : { originals: here().bytes }), previews: files.made(), backups: copiesBytes(), free: freeBytes() }),
    limits: { database: Infinity, files: Infinity },
    most: bytesOf(config.maxStorage),
    files,
    cut: async () => {
      throw new Error('pictures are not cut here')
    },
    clients: () => clients,
    tryKey,
    later: (work) => void work.catch((err) => console.error('server', err)),
    // the trash and the backups of the address book are for the cloud; this one copies its whole database
    // unless this one is the cloud
    wakeAt: relay && alone ? { get: async () => daily, set: async (at) => void (daily = at) } : { get: async () => Infinity, set: async () => {} },
    ipOf: (r) => r.headers.get(IP) ?? '',
  })
  await book.start()
  // what is not done yet; `mirrored`: everything of a file is here
  sql.exec('CREATE TABLE IF NOT EXISTS mirrored (media TEXT PRIMARY KEY)')
  sql.exec('CREATE TABLE IF NOT EXISTS tried (media TEXT PRIMARY KEY, n INTEGER NOT NULL, next INTEGER NOT NULL, why TEXT NOT NULL)')
  sql.exec('CREATE TABLE IF NOT EXISTS unsent (media TEXT PRIMARY KEY, w INTEGER NOT NULL, h INTEGER NOT NULL)')
  sql.exec('CREATE TABLE IF NOT EXISTS unreadable (media TEXT PRIMARY KEY)')
  const count = (q: string, ...args: (string | number)[]) => sql.exec<{ n: number }>(q, ...args).toArray()[0].n

  let stopped = false
  const bookAt = (url: string) => `${url}/parties/address-book/${ROOM}`, /** anything but a plain yes is a no */
    frees = (url: string): Frees => url === bookAt(cloudUrl(config)) && (config.cloud.deleteOriginals === true || (config.cloud.deleteOriginals === 'videos' && 'videos'))
  const peers = new Peers(
    {
      sql,
      transaction: db.transaction,
      book,
      files,
      clients,
      transport: (url) => reach(url, accessTo(new URL(url).origin)),
      online: () => true,
      changed: () => said(),
      progress: () => {},
      stays: () => !relay,
      merge: { me: { id: me, name: config.name, kind: config.kind }, before: () => keepAside() },
      // to the cloud a server that keeps nothing for good is like any device
      archive: relay ? undefined : { id: me, name: config.name, frees, used: () => book.used(), at },
    },
    servers.map((s) => ({ id: !local && s.url === cloudUrl(config) ? 'cloud' : s.url, name: s.name, url: bookAt(s.url), kind: s.kind, same: !local && s.url === cloudUrl(config) })),
  )
  /** What it took while it was a cloud goes into the folder, like everything an archive has. */
  async function settleOwn() {
    const at = originalsOf(folder)
    if (relay || !existsSync(at)) return
    for (const e of readdirSync(at, { recursive: true, withFileTypes: true })) {
      if (!e.isFile() || stopped) continue
      const id = e.name.replace(/\^(.)/g, (_, c: string) => c.toUpperCase()), path = join(e.parentPath, e.name)
      if (!book.library.entry(id)) continue
      const { openAsBlob } = await import('node:fs')
      if (!(await files.whereIs(id))) has(id, await files.take(id, (await openAsBlob(path)).stream()))
      // only when it is there, whole
      if (await files.whereIs(id)) rmSync(path)
    }
  }
  const has = (id: string, { hash, size }: Pick<Sums, 'hash' | 'size'>) => peers.has([{ id, hash, size }])
  const ask = async (path: string, init?: RequestInit) => {
    const res = await peers.request(new Request(`https://here${path}`, init))
    if (!res.ok) throw Object.assign(new Error(`${res.status} ${path}`), { status: res.status })
    return res
  }

  // ---------------------------------------------------------------- what lies in the folder

  // whose folder it is: who is said to have added what lies in it, else whoever this server is signed in as, else its first account
  const signedIn = local ? undefined : accessTo(cloudUrl(config))
  const owner = async () => config.as || (signedIn ? (await signedIn.token().catch(() => undefined), signedIn.now?.person) : config.first?.person) || ''
  /** Where what turns up in the folder goes: the areas that are set, else only the own one of whose folder it is. None: there are no accounts to tell. */
  const areasOfNew = async () => {
    if (config.areas?.length) return config.areas
    const whose = await owner(), own = whose ? book.ownAreaOf(whose) : undefined
    // the first area is where everything is that says nothing else
    return own && own !== MAIN ? [own] : []
  }
  /** A file nobody knows gets an entry, as if somebody had added it in the app. */
  async function fresh(path: string, { size, sum, hash }: Sums, mtime: number): Promise<string> {
    const name = basename(path).normalize('NFC'), mime = mimeOf(name), at = join(folder, path), id = uid((x) => !!book.library.entry(x))
    const data = size <= 256 * 1024 * 1024 ? await readFile(at) : undefined
    const what = { name, mime }, plain = isPlain(what) && size <= MAX_WRITTEN
    const { openAsBlob } = await import('node:fs')
    const { props, exif, w, h } = plain ? { props: {}, exif: [], w: undefined, h: undefined } : await readFileInfo(new File([data ?? (await openAsBlob(at))], name, { type: mime, lastModified: mtime }))
    // as with everything that is added: asked, not taken for sure
    const maybeBy = config.as && hasPicture(what) ? { maybeBy: [config.as] } : {}
    const areas = await areasOfNew()
    const body: MediaCreate = { by: config.as ?? '', at: Date.now(), name, mime, size, hash, w, h, props: { ...props, ...(sum === hash ? {} : { sum }), ...maybeBy, ...(areas.length ? { areas } : {}) }, links: [], exif, ...(plain ? { text: decode(new Uint8Array(data!)) } : {}) }
    const { entry } = (await (await ask(`/media/${id}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })).json()) as { entry: Media }
    if (!plain) {
      // where it is has to be known before it is said that it is here
      files.note({ path, size, sum, hash, media: entry.id, mtime, ino: '' })
      has(entry.id, { hash, size })
      sql.exec('INSERT OR IGNORE INTO mirrored (media) VALUES (?)', entry.id)
    }
    makeSoon()
    return entry.id
  }
  const watched = new Folder({
    folder,
    sql,
    files,
    ignore: config.ignore,
    sorted,
    there,
    ready: () => local || peers.all().some((p) => p.loaded),
    fresh,
    found: (list) => peers.has(list),
    lost: (ids) => {
      peers.lost(ids)
      // the cloud may still have them
      for (const id of ids) sql.exec('DELETE FROM mirrored WHERE media = ?', id)
      loadSoon()
    },
    id: config.id,
    entry: (id) => book.library.entry(id),
    tell: (id, copies) => ask(`/media/${id}`, { method: 'PATCH', body: JSON.stringify({ by: '', props: { copies } } satisfies MediaPatch), headers: { 'content-type': 'application/json' } }),
    changed: () => said(),
  })

  // ---- previews

  /** those with an original here and without previews */
  const TODO = `FROM media WHERE ready = 1 AND purged = 0 AND preview IN ('client', 'wait') AND id IN (SELECT media FROM disk WHERE gone IS NULL) AND id NOT IN (SELECT media FROM unsent) AND id NOT IN (SELECT media FROM unreadable)`
  let making = false
  const makeSoon = later(300, () => void make().catch((err) => console.error('previews', err)))
  async function make() {
    if (relay || making || !pictures.can()) return
    making = true
    try {
      for (;;) {
        const todo = sql.exec<{ id: string }>(`SELECT id ${TODO} LIMIT 30`).toArray().map((r) => r.id)
        if (!todo.length || stopped) return
        const lane = async () => {
          for (let id = todo.pop(); id && !stopped; id = todo.pop()) await makeOne(id)
        }
        await Promise.all(Array.from({ length: MAKING }, lane))
        sendSoon()
        said()
      }
    } finally {
      making = false
    }
  }
  async function makeOne(id: string) {
    const m = book.library.entry(id)!, path = await files.whereIs(id), out = Object.fromEntries(PREVIEW_SIZES.map((px) => [px, join(folder, OWN, 'incoming', `${id}-${px}.half`)]))
    const made = path && hasPreview(m) ? await pictures.make(path, out) : null
    if (stopped) return
    // it was put elsewhere meanwhile: comes once more
    if (!made && path && !existsSync(path) && (await files.whereIs(id))) return
    if (!made) return void sql.exec('INSERT OR IGNORE INTO unreadable (media) VALUES (?)', id)
    for (const px of PREVIEW_SIZES) {
      await files.put(`preview/${px}/${id}`, await readFile(out[px]))
      rmSync(out[px], { force: true })
    }
    if (!alone) sql.exec('INSERT OR REPLACE INTO unsent (media, w, h) VALUES (?, ?, ?)', id, made.w, made.h)
    book.library.previewsMade(id, made.w, made.h)
    // many at once go to the first one, below
    peers.forward(id, peers.main()?.id)
  }
  let sending = false
  const sendSoon = later(500, () => void send().catch((err: SendError) => (err.status || err.kind || console.error('previews', err), stopped || setTimeout(sendSoon, 20_000))))
  /** The previews go to the cloud, once it knows the entries. */
  async function send() {
    const cloud = peers.main()
    if (sending || !cloud?.connected || !cloud.may || cloud.outdated) return
    sending = true
    try {
      const skip = new Set<string>()
      for (;;) {
        const list = sql.exec<{ media: string; w: number; h: number }>('SELECT * FROM unsent WHERE media NOT IN (SELECT value FROM json_each(?)) LIMIT ?', JSON.stringify([...skip]), SENDING).toArray()
        if (!list.length || stopped) return void (skip.size && setTimeout(sendSoon, 1500))
        const all: Packed[] = []
        for (const { media: id, w, h } of list) {
          if (peers.waits(id)) {
            skip.add(id)
            continue
          }
          for (const px of PREVIEW_SIZES) {
            const f = await files.get(`preview/${px}/${id}`)
            if (f) all.push({ id: `${id}/${px}/${w}/${h}`, type: f.type ?? 'image/jpeg', data: new Uint8Array(await f.arrayBuffer()) })
          }
        }
        if (!all.length) continue
        const { done } = (await (await cloud.server.request('/media/previews', { method: 'PUT', body: pack(all), headers: { 'content-type': 'application/octet-stream' } })).json()) as { done: string[] }
        for (const id of new Set(all.map((p) => p.id.split('/')[0]))) if (done.includes(id) || book.library.entry(id)?.purged) sql.exec('DELETE FROM unsent WHERE media = ?', id)
          else skip.add(id)
        said()
      }
    } finally {
      sending = false
    }
  }

  // ---------------------------------------------------------------- what the cloud has and this disk not

  /** other servers that are asked directly; what lies elsewhere can't be got */
  const near = servers.flatMap((s) => (s.id && s.kind === 'archive' ? [` OR homes LIKE '%${JSON.stringify(s.id).replace(/[^\w"-]/g, '')}%'`] : [])).join('')
  const MISSING = `FROM media WHERE ready = 1 AND purged = 0 AND props NOT LIKE '%"written":true%' AND id NOT IN (SELECT media FROM mirrored) AND (away = 0 OR id IN (SELECT media FROM disk WHERE gone IS NULL)${near})`
  let loading = false, full = false, /** what it may still take, as far as somebody set it */ room = Infinity
  const loadSoon = later(1000, () => void load().catch((err) => console.error('load', err)))
  async function load() {
    // the folder first: much of it may lie there already
    if (relay || loading || !peers.all().some((p) => p.connected && p.loaded) || !watched.known) return
    loading = true
    try {
      for (;;) {
        room = config.maxStorage ? (book.used().free ?? Infinity) : Infinity
        const todo = sql.exec<{ id: string }>(`SELECT id ${MISSING} AND id NOT IN (SELECT media FROM tried WHERE next > ?) ORDER BY created_at DESC LIMIT 60`, Date.now()).toArray().map((r) => r.id)
        if (!todo.length || stopped) return
        let lost = false
        const lane = async () => {
          for (let id = todo.pop(); id && !stopped && !lost && !full; id = todo.pop()) lost = !(await loadOne(id)) || lost
        }
        await Promise.all(Array.from({ length: LANES }, lane))
        said()
        if (lost || full) return
      }
    } finally {
      loading = false
      if (!stopped) setTimeout(loadSoon, full ? 10 * RETRY : RETRY)
    }
  }
  /** One file with everything that belongs to it. false: there is no connection. */
  async function loadOne(id: string): Promise<boolean> {
    const m = book.library.entry(id)
    if (!m || m.purged) return true
    try {
      if (!(await files.whereIs(id))) {
        full = (await files.full(m.size)) || m.size > room
        if (full) return true
        room -= m.size
        const res = await peers.elsewhere(`/media/${id}/original`)
        const sums = await files.take(id, res.body ?? new Blob([]).stream())
        has(id, sums)
      }
      for (const px of m.preview === 'ok' ? PREVIEW_SIZES : []) await ask(`/media/${id}/${px}?fetch=1`)
      if (m.props.video?.stream) await ask(`/media/${id}/stream?fetch=1`)
      await ask(`/media/${id}/exif`)
      sql.exec('INSERT OR IGNORE INTO mirrored (media) VALUES (?)', id)
      sql.exec('DELETE FROM tried WHERE media = ?', id)
      makeSoon()
    } catch (err) {
      const { status, kind } = err as SendError
      if (!there()) return false
      if (kind === 'offline' || status === 401) return false
      const n = (sql.exec<{ n: number }>('SELECT n FROM tried WHERE media = ?', id).toArray()[0]?.n ?? 0) + 1
      if (!(err instanceof WrongFile) && !status && !kind) console.error('load', id, err)
      sql.exec('INSERT OR REPLACE INTO tried (media, n, next, why) VALUES (?, ?, ?, ?)', id, n, Date.now() + Math.min(DAY, RETRY * 2 ** (n - 1)), err instanceof WrongFile ? 'wrong' : String(status ?? kind ?? (err as Error).message))
    }
    return true
  }

  /** The profile pictures stand in the document, not in the library. */
  async function loadPortraits() {
    if (alone) return
    const doc = new Y.Doc()
    for (const u of decodeUpdates(new Uint8Array(await (await book.request(new Request('https://here/backup'))).arrayBuffer()))) Y.applyUpdate(doc, u)
    for (const thing of getRoots(doc).things.values()) {
      const id = thing.get('photo')
      if (typeof id === 'string' && id && !stopped && !sql.exec('SELECT 1 FROM photos WHERE id = ?', id).toArray().length) await ask(`/photos/${id}`).then(() => peers.portrait(id), () => {})
    }
    doc.destroy()
  }

  // ---------------------------------------------------------------- room in the cloud (only with `deleteOriginals`, see src/server/homes.ts)

  /** reading everything can take longer than the time until the next one */
  let freeing: Promise<void> | undefined
  /** Reads its own originals once more, whole, and says their checksums: only then may the cloud delete its own. */
  async function free() {
    const cloud = peers.all().find((p) => frees(p.url))
    if (relay || !cloud?.connected || !cloud.frees) return
    const videos = frees(cloud.url) === 'videos'
    await readWhole(cloud.server, videos)
    const ids = (await (await cloud.server.request(`/media/freeable?server=${me}`)).json()) as string[], read: Read[] = []
    for (const id of ids) {
      const path = await files.whereIs(id)
      if (!path || stopped || (videos && !book.library.entry(id)?.mime.startsWith('video/'))) continue
      const { sum, size } = await sumsOf(path)
      // damaged on the disk: that is the moment to notice
      if (sum !== files.row('media = ? AND gone IS NULL', id)[0]?.sum) {
        console.error('changed on the disk', path)
        watched.faults.set(path, 'changed')
        continue
      }
      read.push({ id, sha256: sum, size })
    }
    if (!read.length || !there()) return
    const { freed } = (await (await cloud.server.request('/media/free', { method: 'POST', body: JSON.stringify({ server: me, files: read }), headers: { 'content-type': 'application/json' } })).json()) as { freed: string[] }
    // there may be more: the cloud names only some at once
    if (freed.length && !stopped) await free()
  }

  /** Read in the cloud and not the same as here; not again until the next start. */
  const others = new Set<string>()
  /**
   * Very big files that came before the checksum of all of a file was kept (`wholeSum`): what the cloud has is
   * read from its first to its last byte. Only if it is exactly the one here that becomes known, and then it may go.
   */
  async function readWhole(cloud: Transport, videos: boolean) {
    const ids = (await (await cloud.request(`/media/freeable?server=${me}&unread=1`)).json()) as string[]
    for (const id of ids) {
      const m = book.library.entry(id), row = files.row('media = ? AND gone IS NULL', id)[0]
      // an older cloud names those it knows all about
      if (!m || !row || wholeSum(m) || others.has(id) || (videos && !m.mime.startsWith('video/'))) continue
      if (stopped || !there()) return
      const sum = createHash('sha256')
      for await (const piece of (await cloud.request(`/media/${id}/original`)).body as unknown as AsyncIterable<Uint8Array>) {
        if (stopped) return
        sum.update(piece)
      }
      if (sum.digest('hex') === row.sum) await ask(`/media/${id}`, { method: 'PATCH', body: JSON.stringify({ by: '', props: { sum: row.sum } } satisfies MediaPatch), headers: { 'content-type': 'application/json' } })
      else {
        others.add(id)
        console.error('not the same in the cloud', id)
      }
    }
  }

  // ---------------------------------------------------------------- copies of the database

  const copiesBytes = () => (existsSync(COPIED) ? readdirSync(COPIED).reduce((n, f) => n + statSync(join(COPIED, f)).size, 0) : 0)
  const freeBytes = () => {
    const { bavail, bsize } = statfsSync(folder)
    return bavail * bsize
  }
  /** Before two address books become one, or all of it is written anew. Never goes by itself, whatever comes later. */
  function keepAside(why = 'vor-dem-abgleich') {
    mkdirSync(COPIED, { recursive: true })
    db.copyTo(join(COPIED, `${why}-${new Date().toISOString().replace(/\D/g, '').slice(0, 17)}.sqlite`))
  }
  async function copy() {
    const dir = COPIED, name = `${new Date().toISOString().slice(0, 10)}${local ? '.local' : ''}.db`
    mkdirSync(dir, { recursive: true })
    const all = () => readdirSync(dir).filter((f) => extname(f) === '.db' && f.includes('.local.') === local).sort()
    if (all().includes(name)) return
    rmSync(join(dir, 'new'), { force: true })
    db.copyTo(join(dir, 'new'))
    await rename(join(dir, 'new'), join(dir, name))
    for (const old of all().slice(0, -COPIES)) rmSync(join(dir, old))
  }

  // ---------------------------------------------------------------- how it stands

  function later(ms: number, f: () => void) {
    let timer: ReturnType<typeof setTimeout> | undefined
    return () => void (stopped || (timer ??= setTimeout(() => ((timer = undefined), stopped || f()), ms)))
  }
  const here = () => sql.exec<{ n: number; bytes: number }>('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM (SELECT media, MAX(size) AS size FROM disk WHERE gone IS NULL AND media IN (SELECT id FROM media WHERE homes IS NOT NULL) GROUP BY media)').toArray()[0]
  const status = (): Status => {
    // the one with which most is wrong
    const wrong = (p: ReturnType<typeof peers.all>[number]) => (p.outdated ? 4 : p.rejected ? 3 : !p.connected ? 2 : !p.loaded ? 1 : !p.may ? 0.5 : 0), c = peers.all().sort((a, b) => wrong(b) - wrong(a))[0]
    return {
      ...(c ? { cloud: { name: c.name, n: servers.length, connected: c.connected, loaded: c.loaded, part: c.part, rejected: c.rejected, version: c.version, outdated: c.outdated, lastSyncAt: c.lastSyncAt, asked: !c.may } } : {}),
      links: peers.all().map((p) => ({ url: new URL(p.url).origin, connected: p.connected, asked: !p.may })),
      relay,
      files: relay ? { n: count('SELECT COUNT(*) AS n FROM media WHERE ready = 1 AND away = 0 AND purged = 0'), bytes: book.used().originals } : here(),
      absent: relay ? 0 : count(`SELECT COUNT(*) AS n FROM media WHERE ready = 1 AND purged = 0 AND props NOT LIKE '%"written":true%' AND id NOT IN (SELECT media FROM disk WHERE gone IS NULL)`),
      known: relay || watched.known,
      archived: book.library.homes.archived(),
      lost: count(`SELECT COUNT(DISTINCT media) AS n FROM disk WHERE gone IS NOT NULL AND media NOT IN (SELECT media FROM disk WHERE gone IS NULL) AND media IN (SELECT id FROM media WHERE purged = 0)`),
      reading: watched.reading,
      loading: { left: alone || relay ? 0 : count(`SELECT COUNT(*) AS n ${MISSING}`), failed: count('SELECT COUNT(*) AS n FROM tried'), full },
      over: !!config.maxStorage && (full || !book.used().free),
      previews: (!relay && pictures.can() ? count(`SELECT COUNT(*) AS n ${TODO}`) : 0) + count('SELECT COUNT(*) AS n FROM unsent'),
      waiting: peers.left(),
      faults: [...watched.faults].slice(0, 50),
      stuck: watched.stuck.size,
      tooMuch,
      account: book.hasAccounts,
    }
  }
  const said = later(1000, () => {
    changed(status())
    sendSoon()
    loadSoon()
  })

  peers.start()
  const follow = () => void book.follow().catch((err) => console.error('accounts', err))
  follow()
  if (!relay) {
    watched.start()
    void settleOwn().catch((err) => console.error('own originals', err))
  }
  makeSoon()
  const hourly = () => {
    makeSoon()
    peers.greet()
    void copy().catch((err) => console.error('copy', err))
    void loadPortraits().catch((err) => console.error('portraits', err))
  }
  const tidy = () => {
    if (daily === null || Date.now() < daily) return
    daily = Infinity
    void book.daily().catch((err) => console.error('daily', err))
  }
  const timers = [setInterval(follow, FOLLOW), setInterval(() => relay || watched.follow(), 2000), setInterval(tidy, 60_000), setInterval(hourly, 60 * 60_000), setTimeout(hourly, 60_000), setInterval(() => peers.greet(), TELLING), setInterval(() => void (freeing ??= free().catch((err) => console.error('free', err)).finally(() => (freeing = undefined))), Number(process.env.CONTACTS_FREE_EVERY) || 10 * 60_000)]
  said()

  return {
    book,
    peers,
    clients,
    status,
    folder: watched,
    whereIs: files.whereIs,
    age: async () => (await stat(file)).mtimeMs,
    stop() {
      if (stopped) return
      stopped = true
      timers.forEach((t) => clearInterval(t))
      watched.stop()
      peers.stop()
      pictures.stop()
      book.close()
      db.close()
    },
  }
}
export type Archive = Awaited<ReturnType<typeof openArchive>>
