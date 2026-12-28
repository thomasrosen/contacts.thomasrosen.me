import { tr } from '../i18n'
import { useSyncExternalStore } from 'react'
import type * as Y from 'yjs'
import { applyPatch, asShown, asStored, hasPreview, isHeic, isPdf, isPicture, isVideo, mediaKind, PART_BYTES, PREVIEW_SIZES, AT_ONCE_OF, sortTime, turnOf, turnPatch, type ExifTag, type Media, type MediaCreate, type MediaLink, type MediaPatch, type MediaTextRow, type PreviewSize, type Turn } from './media'
import { mayDrop, SERVERS } from '../server/kinds'
import { unpack } from '../server/pack'
import { drawable, fileHash, readFileInfo, redrawn, shrink, turned } from './mediaFile'
import { fmtBytes } from '@/lib/bytes'
import { countIds } from './ids'
import { added, BIG_CACHE, CACHE, FILE_CACHE, limit, looked, recount, setStays, SHEET_CACHE } from './mediaKeep'
import { clearTiny, dropTiny, hasTiny, keepTiny, loadTiny, TINY_DB, tinyBytes, tinyOf } from './mediaTiny'
import { justArrived } from './newHere'
import { resolveWho, uid } from './ops'
import { hasPendingPhotos } from './photos'
import { ROOM } from './room'
import { atMost, failed, isReadable, isTemporary, putBody as putTo, reasonOf, refused, request, stopStalled, type SendError } from './transfer'

/*
 * The library of photos and files on this device (what it is: media.ts, the server: src/server/media.ts).
 *
 * - All entries are in IndexedDB and in memory, brought up to date with what changed since last time.
 * - Changes and new files work offline: they show at once, wait in a queue and are sent in order.
 * - Previews are loaded when they are shown, and those that probably come next (mediaSoon.ts). They
 *   stay in the browser's cache (how much of it: mediaKeep.ts), the smallest ones in a database of
 *   their own (mediaTiny.ts). The whole file comes when somebody zooms in or downloads it.
 * - All previews are made here, by the device that adds a file, and sent along with it.
 * - A file added here is only deleted from this device when the server has it whole (`upload`).
 */

const DB = 'media'
/** bigger documents are not kept for offline */
const KEEP_FILE = 50_000_000
/** all pictures of laid maps together */
const KEEP_SHEETS = 400_000_000
const SINCE_KEY = 'mediaSince'

type Op = { n: number; id: string } & ({ kind: 'create'; body: MediaCreate } | { kind: 'patch'; body: MediaPatch })

/** as the server has them; everybody outside of this file gets them as they are shown (`shown`) */
const entries = new Map<string, Media>()
let ops: Op[] = []
/** files on this device that are not on the server yet */
const waiting = new Map<string, File>()
/** how far their upload is, 0 to 1 */
const progress = new Map<string, number>()
/** what is being done with a file right now; not in it: it waits for its turn */
const stages = new Map<string, 'sending' | 'preview'>()
/** why the last try with a file, or with a change to an entry, did not work, and how many did not */
const faults = new Map<string, { text: string; tries: number }>()
const failedAt = (id: string, err: unknown) => {
  faults.set(id, { text: reasonOf(err), tries: (faults.get(id)?.tries ?? 0) + 1 })
  notifySending()
}

let version = 0
const listeners = new Set<() => void>()
let queued = false
/** Many entries can arrive at once: listeners hear of it once per frame. */
const notify = () => {
  version++
  // files may have come or gone
  notifySending()
  if (queued) return
  queued = true
  setTimeout(() => {
    queued = false
    listeners.forEach((f) => f())
  }, 16)
}
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
/** Calls `f` whenever anything in the library changed. */
export const onMediaChange = subscribe
/** Something the library is searched by came later: whoever shows it looks again. */
export const libraryTouched = () => notify()
/** Re-renders when anything in the library changes (not with every bit that is sent: `useUpload`). */
export const useMediaVersion = () => useSyncExternalStore(subscribe, () => version)

let accessKey = ''
/** The address of something of the library on the server. */
export const api = (path: string) => `/parties/address-book/${ROOM}${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(accessKey)}`

// ---------------------------------------------------------------- IndexedDB

let dbp: Promise<IDBDatabase> | null = null
const db = () =>
  (dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('entries', { keyPath: 'id' })
      req.result.createObjectStore('ops', { keyPath: 'n' })
      req.result.createObjectStore('files')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }))
async function write(stores: string[], f: (tx: IDBTransaction) => void) {
  try {
    const d = await db()
    await new Promise<void>((resolve, reject) => {
      const tx = d.transaction(stores, 'readwrite')
      f(tx)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    /* no IndexedDB (private mode): works for this session */
  }
}
const read = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

let loaded: Promise<void> | null = null
/** Reads what this device has (once). */
export function loadMedia(key: string) {
  // before anything of the library is here: that is how a new device is known
  justArrived()
  accessKey = key
  loaded ??= (async () => {
    try {
      const tx = (await db()).transaction(['entries', 'ops', 'files'])
      const [all, savedOps, ids, files] = await Promise.all([read<Media[]>(tx.objectStore('entries').getAll()), read<Op[]>(tx.objectStore('ops').getAll()), read(tx.objectStore('files').getAllKeys()), read<File[]>(tx.objectStore('files').getAll())])
      for (const m of all) entries.set(m.id, m)
      countIds(all.reduce((n, m) => n + 1 + m.links.length, 0))
      ops = savedOps
      ids.forEach((id, i) => waiting.set(String(id), files[i]))
    } catch {
      localStorage.removeItem(SINCE_KEY)
    }
    if (!entries.size) localStorage.removeItem(SINCE_KEY)
    notify()
  })()
  return loaded
}

// ---------------------------------------------------------------- reading

const views = new WeakMap<Media, Media>()
/** A turned picture with everything in it where it is seen; the same object as long as nothing changes. */
function shown(m: Media): Media {
  if (!turnOf(m)) return m
  let view = views.get(m)
  if (!view) views.set(m, (view = asShown(m)))
  return view
}
export const mediaOf = (id: string) => {
  const m = entries.get(id)
  return m && shown(m)
}
/** Doesn't re-render anything: `useUpload` does. */
export const uploadOf = (id: string) => (waiting.has(id) ? (progress.get(id) ?? 0) : undefined)
/** Photos, files or changes to them that the server does not have yet. */
export const hasPendingFiles = () => ops.length > 0 || waiting.size > 0 || hasPendingPhotos()
/** The same, one by one. */
export const pendingMedia = () => [
  ...[...waiting].map(([id, file]) => ({ id, name: entries.get(id)?.name ?? file.name, what: tr('unsent.file-size', { size: fmtBytes(file.size) }) })),
  ...ops.filter((op) => !waiting.has(op.id)).map((op) => ({ id: op.id, name: entries.get(op.id)?.name ?? tr('unsent.file'), what: tr('unsent.details') })),
]
/** One file on its way to the server. `part`: 0 to 1; `fault`: why it did not work so far. */
export type Transfer = { id: string; name: string; size: number; stage: 'waiting' | 'sending' | 'preview'; part: number; fault?: string; tries: number }
/** All files still to be sent: first those being sent, then those with a problem. */
export function transfers(): Transfer[] {
  const rank = (t: Transfer) => (t.stage !== 'waiting' ? 0 : t.fault ? 1 : 2)
  return [...waiting]
    .map(([id, file]): Transfer => ({ id, name: entries.get(id)?.name ?? file.name, size: file.size, stage: stages.get(id) ?? 'waiting', part: progress.get(id) ?? 0, fault: faults.get(id)?.text, tries: faults.get(id)?.tries ?? 0 }))
    .sort((a, b) => rank(a) - rank(b))
}
/** Why a change to this entry was not sent yet. */
export const mediaFault = (id: string) => faults.get(id)
/** Chosen files that are still being read. */
export const readingFiles = () => reading
export const pendingChanges = () => ops.length
/** Stores again what waits, in case it is not on this device; false: it can't be stored here. */
export async function keepMedia(): Promise<boolean> {
  // chosen files are read first
  for (let i = 0; reading > 0 && i < 600; i++) await new Promise((resolve) => setTimeout(resolve, 100))
  if (reading > 0) return false
  if (!ops.length && !waiting.size) return true
  try {
    const d = await db()
    await new Promise<void>((resolve, reject) => {
      const tx = d.transaction(['ops', 'files', 'entries'], 'readwrite'), files = tx.objectStore('files')
      for (const op of ops) {
        tx.objectStore('ops').put(op)
        const m = entries.get(op.id)
        if (m) tx.objectStore('entries').put(m)
      }
      const known = files.getAllKeys()
      known.onsuccess = () => {
        for (const [id, file] of waiting) if (!known.result.includes(id)) files.put(file, id)
      }
      tx.oncomplete = () => resolve()
      tx.onerror = tx.onabort = () => reject(tx.error)
    })
    return true
  } catch {
    return false
  }
}

let sorted: { version: number; live: Media[]; trash: Media[]; comments: Media[]; gone: Media[] } | null = null
/** Everything, newest first (by when it was taken). The documents of facts are left out: facts have views of their own. Comments are texts like others, but only shown where they belong and among the notes (comments.ts); `gone`: those in the trash. */
export function library() {
  if (sorted?.version !== version) {
    const at = new Map<string, number>()
    const all = [...entries.values()].filter((m) => !m.purged && !m.props.fact).map(shown)
    for (const m of all) at.set(m.id, sortTime(m))
    all.sort((a, b) => at.get(b.id)! - at.get(a.id)! || b.createdAt - a.createdAt)
    sorted = { version, live: all.filter((m) => !m.deletedAt && !m.props.comment), trash: all.filter((m) => m.deletedAt && !m.props.comment), comments: all.filter((m) => m.props.comment && !m.deletedAt), gone: all.filter((m) => m.props.comment && m.deletedAt) }
  }
  return sorted
}
let index: { version: number; map: Map<string, Media[]> } | null = null
/** What shows this person, organisation or place (also under the ids of those merged into it). */
export function mediaWith(doc: Y.Doc, thing: string): Media[] {
  if (index?.version !== version) {
    const map = new Map<string, Media[]>()
    for (const m of library().live)
      for (const id of new Set(m.links.map((l) => resolveWho(doc, l.thing)))) {
        const list = map.get(id)
        if (list) list.push(m)
        else map.set(id, [m])
      }
    index = { version, map }
  }
  return index.map.get(thing) ?? []
}

// ---------------------------------------------------------------- how far the uploads are

/*
 * Not part of the library's version: it changes many times a second while files are sent, and
 * everything that shows photos would be worked out and drawn anew each time.
 */
const sendingListeners = new Set<() => void>()
let sendingTimer: ReturnType<typeof setTimeout> | undefined
let sendingVersion = 0
const notifySending = () => {
  sendingTimer ??= setTimeout(() => {
    sendingTimer = undefined
    sendingVersion++
    uploads = readUploads()
    sendingListeners.forEach((f) => f())
  }, 200)
}
const subscribeSending = (f: () => void) => {
  sendingListeners.add(f)
  const off = subscribe(f)
  return () => {
    sendingListeners.delete(f)
    off()
  }
}
/** How far the upload of one file is, 0 to 1; undefined: it is not waiting for one. */
export const useUpload = (id: string) => useSyncExternalStore(subscribeSending, () => uploadOf(id))

/** Re-renders whenever anything about what is being sent changes (`transfers`). */
export const useSending = () => useSyncExternalStore(subscribeSending, () => sendingVersion)

/** `left` of `total` files are still to be sent, `part` of the work is done (0 to 1). */
export type Uploads = { left: number; total: number; part: number }
/** files sent since nothing was waiting */
let arrived = 0
/** chosen, but not looked at yet */
let reading = 0
function readUploads(): Uploads {
  const left = waiting.size + reading
  if (!left) arrived = 0
  let done = arrived
  for (const id of waiting.keys()) done += progress.get(id) ?? 0
  const total = arrived + left
  return { left, total, part: total ? done / total : 1 }
}
let uploads = readUploads()
/** All uploads of this device together. */
export const useUploads = () => useSyncExternalStore(subscribeSending, () => uploads)

/** So many files were chosen (or, below zero, were looked at) that `addFile` gets one after the other. */
export function expectFiles(n: number) {
  reading += n
  notifySending()
}

// ---------------------------------------------------------------- changing

const nextOp = () => Math.max(Date.now(), (ops[ops.length - 1]?.n ?? 0) + 1)

function put(list: Media[]) {
  for (const m of list) {
    if (m.purged) {
      entries.delete(m.id)
      // deleted for good: nothing of it is to be sent any more
      if (waiting.has(m.id)) sentFile(m.id)
    }
    // what is still on its way to the server stays on top
    else entries.set(m.id, ops.reduce((x, op) => (op.kind === 'patch' && op.id === m.id ? applyPatch(x, op.body, op.n) : x), m))
  }
  void write(['entries'], (tx) => {
    for (const m of list) {
      const now = entries.get(m.id)
      if (now) tx.objectStore('entries').put(now)
      else tx.objectStore('entries').delete(m.id)
    }
  })
  const gone = list.filter((m) => m.purged).map((m) => m.id)
  if (gone.length) void dropTiny(gone)
  notify()
}

/** Changes an entry; positions are those in the picture as it is shown. */
export function patchMedia(id: string, change: MediaPatch) {
  const m = entries.get(id)
  if (!m) return
  const patch = asStored(change, m)
  const now = Date.now()
  // typing: the last change of the same fields that was not sent yet is replaced
  const last = ops[ops.length - 1]
  const same = last?.kind === 'patch' && last.id === id && last !== sending && !patch.links && !last.body.links && patch.deleted === undefined && last.body.deleted === undefined
  const op: Op = same ? { ...last, body: { ...patch, props: { ...last.body.props, ...patch.props } } } : { n: nextOp(), id, kind: 'patch', body: patch }
  ops = same ? [...ops.slice(0, -1), op] : [...ops, op]
  const next = applyPatch(m, patch, now)
  entries.set(id, next)
  void write(['entries', 'ops'], (tx) => {
    tx.objectStore('entries').put(next)
    tx.objectStore('ops').put(op)
  })
  notify()
  flushSoon()
}

/** Shows a picture turned by so many degrees more (clockwise); its file stays as it is. */
export function turnMedia(id: string, by: string, degrees: number) {
  const m = entries.get(id)
  if (m) patchMedia(id, turnPatch(m, by, degrees))
}
/** How it will look then. */
export const turnedMedia = (m: Media, degrees: number) => {
  const now = entries.get(m.id) ?? m
  return asShown(applyPatch(now, turnPatch(now, '', degrees), 0))
}
export const linkMedia = (id: string, by: string, link: MediaLink) => patchMedia(id, { by, links: [link] })
export const unlinkMedia = (id: string, by: string, linkId: string) => patchMedia(id, { by, links: [{ id: linkId, gone: true }] })

/** Adds a file: shows at once, is read and sent in the background. Whoever adds it is taken to have made it, unless `extra` says otherwise or it comes from a profile in the web. Gives its entry's id (that of the known one if it is here already). */
export async function addFile(file: File, by: string, links: MediaLink[] = [], extra: Partial<Media['props']> = {}, { fresh = false }: { /** a new one even if the same file is there already (an empty text) */ fresh?: boolean } = {}): Promise<string> {
  const id = uid((x) => entries.has(x))
  const [hash, info] = await Promise.all([fresh ? id : fileHash(file), readFileInfo(file)])
  const same = [...entries.values()].find((m) => m.hash === hash && !m.purged)
  if (same) {
    const fresh = links.filter((l) => !same.links.some((x) => x.thing === l.thing))
    if (fresh.length || same.deletedAt) patchMedia(same.id, { by, links: fresh, ...(same.deletedAt ? { deleted: false } : {}) })
    // known, but the file never arrived: here it is
    if (!same.ready && !waiting.has(same.id)) {
      waiting.set(same.id, file)
      await write(['files'], (tx) => tx.objectStore('files').put(file, same.id))
      notify()
      flushSoon()
    }
    return same.id
  }
  const bitmap = hasPreview({ name: file.name, mime: file.type }) ? await drawable(file, file.name) : null
  if (bitmap) {
    for (const px of PREVIEW_SIZES) await cachePut(id, px, await shrink(bitmap, px))
  }
  const now = Date.now()
  const body: MediaCreate = { by, at: now, name: file.name || tr('photos.file-name'), mime: file.type || guessMime(file.name), size: file.size, hash, ...(bitmap ? { w: bitmap.width, h: bitmap.height } : info.w ? { w: info.w, h: info.h } : {}), props: { ...info.props, ...(by && !extra.source ? { madeBy: [by] } : {}), ...extra }, links, exif: info.exif }
  bitmap?.close()
  const { exif: _exif, by: _by, at: _at, ...shown } = body
  const entry: Media = { ...shown, id, seq: 0, ready: false, preview: hasPreview(body) ? 'wait' : 'none', createdAt: now, createdBy: by, updatedAt: now, updatedBy: by }
  const op: Op = { n: nextOp(), id, kind: 'create', body }
  ops = [...ops, op]
  entries.set(id, entry)
  waiting.set(id, file)
  await write(['entries', 'ops', 'files'], (tx) => {
    tx.objectStore('entries').put(entry)
    tx.objectStore('ops').put(op)
    tx.objectStore('files').put(file, id)
  })
  notify()
  flushSoon()
  return id
}
/** Adds a text written here (mediaText.ts, `addText`): there is no file, its first words go with the entry. */
export async function addWritten(id: string, body: MediaCreate & { text: string }) {
  const { exif: _exif, by, at, text: _text, ...rest } = body
  const entry: Media = { ...rest, props: { ...rest.props, written: true }, id, seq: 0, ready: true, preview: 'none', createdAt: at, createdBy: by, updatedAt: at, updatedBy: by }
  const op: Op = { n: nextOp(), id, kind: 'create', body }
  ops = [...ops, op]
  entries.set(id, entry)
  await write(['entries', 'ops'], (tx) => {
    tx.objectStore('entries').put(entry)
    tx.objectStore('ops').put(op)
  })
  notify()
  flushSoon()
}
const MIMES: Record<string, string> = { pdf: 'application/pdf', csv: 'text/csv', tsv: 'text/tab-separated-values', md: 'text/markdown', txt: 'text/plain' }
const guessMime = (name: string) => (isHeic({ name, mime: '' }) ? 'image/heic' : mediaKind({ name, mime: '' }) === 'raw' ? 'image/x-raw' : (MIMES[name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'))

// ---------------------------------------------------------------- with the server

let sending: Op | null = null
let flushing: Promise<void> | null = null
let flushTimer: ReturnType<typeof setTimeout> | undefined
let retry = 2000
function flushSoon() {
  clearTimeout(flushTimer)
  flushTimer = setTimeout(() => void flushMedia(), 400)
}

export const send = (path: string, init?: RequestInit) => request(api(path), init)
const putBody = (path: string, body: Blob, type: string, onProgress?: (sent: number) => void) => putTo(api(path), body, type, onProgress)
const answer = async (res: Response) => ((await res.json()) as { entry: Media }).entry

/** Sends what waits, in order; stops when offline and goes on when called again. */
export function flushMedia(): Promise<void> {
  return (flushing ??= (async () => {
    await loaded
    if (!navigator.onLine) return
    const changes = await sendOps(), files = await sendFiles()
    if (changes && files) retry = 2000
    else {
      // try again, less and less often
      clearTimeout(flushTimer)
      flushTimer = setTimeout(() => void flushMedia(), retry)
      retry = Math.min(retry * 2, 120_000)
    }
  })().finally(() => {
    sending = null
    flushing = null
    // something new came meanwhile
    if (retry === 2000 && (ops.length || waiting.size) && navigator.onLine) flushSoon()
  }))
}
/** Tries again now what did not work, and gives up what hangs. */
export async function retryMedia() {
  retry = 2000
  stopStalled()
  await flushing
  await flushMedia()
}

/** The changes to entries, in order. A problem with one entry doesn't hold up the others. false: not all are sent. */
async function sendOps(): Promise<boolean> {
  const held = new Set<string>()
  for (;;) {
    const op = ops.find((x) => !held.has(x.id))
    if (!op) return !held.size
    sending = op
    let entry: Media | undefined
    try {
      entry = await answer(await send(`/media/${op.id}`, { method: op.kind === 'create' ? 'POST' : 'PATCH', body: JSON.stringify(op.body), headers: { 'content-type': 'application/json' } }))
      if (!waiting.has(op.id)) faults.delete(op.id)
    } catch (err) {
      const { status } = err as SendError
      if (isTemporary(err as SendError)) {
        failedAt(op.id, err)
        // no connection: it would be the same with all others
        if (!status || status === 401) return false
        held.add(op.id)
        continue
      }
      // refused: it would never work
      console.error('media', op.id, status)
    }
    ops = ops.filter((x) => x.n !== op.n)
    sending = null
    await write(['ops'], (tx) => tx.objectStore('ops').delete(op.n))
    if (entry && entry.id !== op.id) await becameSame(op.id, entry)
    if (entry) put([entry])
    else notify()
  }
}

/** The server knows this file already: what was meant for the new entry goes to the known one. */
async function becameSame(id: string, known: Media) {
  // its file never arrived there: this one is sent for it
  const file = known.ready ? undefined : waiting.get(id)
  entries.delete(id)
  waiting.delete(id)
  faults.delete(id)
  if (file) waiting.set(known.id, file)
  ops = ops.map((op) => (op.id === id ? { ...op, id: known.id } : op))
  await write(['entries', 'ops', 'files'], (tx) => {
    tx.objectStore('entries').delete(id)
    tx.objectStore('files').delete(id)
    if (file) tx.objectStore('files').put(file, known.id)
    for (const op of ops) tx.objectStore('ops').put(op)
  })
  notify()
}

/** so many at once */
const LANES = 3
/** The files, each on its own: one with a problem doesn't hold up the others. false: not all are sent. */
async function sendFiles(): Promise<boolean> {
  const tried = new Set<string>()
  /** so often there was no connection: the others would not get through either */
  let lost = 0, all = true
  const lane = async () => {
    while (lost < LANES) {
      const free = [...waiting.keys()].filter((x) => !tried.has(x) && !ops.some((op) => op.id === x && op.kind === 'create'))
      if (!free.length) return
      // those that never failed first
      const id = free.reduce((a, b) => ((faults.get(b)?.tries ?? 0) < (faults.get(a)?.tries ?? 0) ? b : a)), file = waiting.get(id)!
      tried.add(id)
      stages.set(id, 'sending')
      notifySending()
      try {
        await upload(id, file)
      } catch (err) {
        all = false
        const { status, kind } = err as SendError
        // a file that can't be read looks like a lost connection
        const gone = kind === 'offline' && navigator.onLine && !(await isReadable(file))
        if (status === 401 || (kind && kind !== 'unreadable' && !gone)) lost++
        if (status === 404) await createAgain(id, file)
        console.error('upload', id, status ?? (gone ? 'unreadable' : kind ?? err))
        failedAt(id, gone ? failed('unreadable') : err)
      } finally {
        stages.delete(id)
        progress.delete(id)
        notifySending()
      }
    }
  }
  await Promise.all(Array.from({ length: LANES }, lane))
  // still waiting for its entry, or never tried
  return all && ![...waiting.keys()].some((id) => !tried.has(id))
}

const createdAgain = new Set<string>()
/** The server has no entry for this file (it was refused or got lost): made anew from what is known here, once. */
async function createAgain(id: string, file: File) {
  if (createdAgain.has(id)) return
  createdAgain.add(id)
  const m = entries.get(id)
  const body: MediaCreate = m
    ? { by: m.createdBy, at: m.createdAt, name: m.name, mime: m.mime, size: m.size, hash: m.hash, w: m.w, h: m.h, props: m.props, links: m.links }
    : { by: '', at: Date.now(), name: file.name || tr('common.file'), mime: file.type || guessMime(file.name), size: file.size, hash: await fileHash(file), props: {}, links: [] }
  const op: Op = { n: nextOp(), id, kind: 'create', body }
  ops = [...ops, op, ...(m?.deletedAt ? [{ n: op.n + 1, id, kind: 'patch', body: { by: m.updatedBy, deleted: true } } satisfies Op] : [])]
  await write(['ops'], (tx) => ops.forEach((x) => tx.objectStore('ops').put(x)))
}

/** Nothing of this file waits any more. */
function sentFile(id: string) {
  waiting.delete(id)
  progress.delete(id)
  faults.delete(id)
  void write(['files'], (tx) => tx.objectStore('files').delete(id))
}

/** Sends the previews made when the file was added, if they are all still here: others see the picture before the whole file is there. */
async function sendMade(m: Media) {
  if (m.preview === 'ok' || !m.w || !m.h) return
  const made = await Promise.all(PREVIEW_SIZES.map((px) => keptHere(m.id, px)))
  if (!made.every((b) => b && /^image\/(webp|jpeg)$/.test(b.type))) return
  try {
    for (const [i, px] of PREVIEW_SIZES.entries()) await putBody(`/media/${m.id}/preview/${px}?w=${m.w}&h=${m.h}`, made[i]!, made[i]!.type)
  } catch (err) {
    // refused: the file itself is what matters, the previews are made again after it
    if ((err as SendError).kind) throw err
    console.error('preview', m.id, err)
  }
}

/** Previews made here and sent to the server; null: this browser can't read the file. */
async function makePreviews(id: string, file: Blob, name: string): Promise<Media | null> {
  const bitmap = await drawable(file, name)
  return bitmap && sendPreviews(id, bitmap)
}
async function sendPreviews(id: string, bitmap: ImageBitmap): Promise<Media> {
  let entry: Media
  for (const px of PREVIEW_SIZES) {
    const blob = await shrink(bitmap, px)
    entry = (JSON.parse(await putBody(`/media/${id}/preview/${px}?w=${bitmap.width}&h=${bitmap.height}`, blob, blob.type)) as { entry: Media }).entry
  }
  bitmap.close()
  return entry!
}

// ---- pictures without previews: added by the API, or by a device that could not read them

const MEND_MAX = 30_000_000, MEND_MAX_STRONG = 100_000_000
/** whoever uploads it is still at it */
const MEND_AFTER = 2 * 60_000
const unreadable = new Set<string>()
const needsMending = (m: Media) =>
  m.ready && !m.purged && !m.deletedAt && (isPicture(m) || isPdf(m)) && m.size <= (strong() ? MEND_MAX_STRONG : MEND_MAX) && !unreadable.has(m.id) && !waiting.has(m.id) && (m.preview === 'client' || m.preview === 'wait' || (m.preview === 'self' && !m.w) || (m.preview === 'none' && isPdf(m)))
let mending = false
let mendTimer: ReturnType<typeof setTimeout> | undefined
function mendSoon(ms = 3000) {
  clearTimeout(mendTimer)
  mendTimer = setTimeout(() => void mend(), ms)
}
/** Any device that can read such a picture makes what is missing, one after the other. */
async function mend() {
  if (mending || !navigator.onLine) return
  mending = true
  try {
    for (;;) {
      const all = [...entries.values()].filter(needsMending)
      const m = all.find((x) => Date.now() - x.updatedAt > MEND_AFTER)
      if (!m) {
        if (all.length) mendSoon(MEND_AFTER)
        return await mendVideos()
      }
      // never the same one twice
      unreadable.add(m.id)
      try {
        const entry = await makePreviews(m.id, await (await send(`/media/${m.id}/original`)).blob(), m.name)
        if (entry) put([entry])
      } catch (err) {
        const { status } = err as { status?: number }
        if (status && status < 500 && status !== 401) continue
        unreadable.delete(m.id)
        throw err
      }
    }
  } catch {
    // offline or the server is down
    mendSoon(120_000)
  } finally {
    mending = false
  }
}

// ---- videos: one picture, and a small version to watch (video.ts)

/** A computer, not a phone on its battery and somebody's data plan. */
export const strong = () => matchMedia('(pointer: fine)').matches && (navigator.hardwareConcurrency ?? 2) >= 4 && !(navigator as { connection?: { saveData?: boolean } }).connection?.saveData
/** longer ones are left to a computer, */
const PHONE_SECONDS = 5 * 60
/** and these play from the file itself: the small version is made in memory */
export const MAX_SECONDS = 40 * 60
/** whoever added it may still be making it */
const VIDEO_AFTER = 20 * 60_000
const making = new Set<string>()
const needsStream = (m: Media) => m.ready && !m.purged && !m.deletedAt && isVideo(m) && !making.has(m.id) && !unreadable.has(m.id) && !waiting.has(m.id) && (m.preview !== 'ok' || (m.props.video?.stream === undefined && (m.props.video?.seconds ?? 0) <= MAX_SECONDS))

let line: Promise<unknown> = Promise.resolve()
/** One after the other: each needs the video hardware for itself. */
function makeStream(m: Media, file?: File): Promise<void> {
  making.add(m.id)
  const run = async () => {
    const { smallVideo } = await import('./video')
    const now = entries.get(m.id) ?? m
    if (now.deletedAt || now.props.video?.stream !== undefined || (now.props.video?.seconds ?? 0) > MAX_SECONDS) return
    const small = await smallVideo(file ?? fileUrl(m.id), m.size)
    // another device may be able to
    if (!small) return void unreadable.add(m.id)
    if (small === 'same') return patchMedia(m.id, { by: m.createdBy, props: { video: { seconds: 0, ...entries.get(m.id)?.props.video, stream: 0 } } })
    const run = `of=stream&run=${uid()}`
    for (let n = 1; (n - 1) * PART_BYTES < small.size; n++) await putBody(`/media/${m.id}/parts/${n}?${run}`, small.slice((n - 1) * PART_BYTES, n * PART_BYTES), 'application/octet-stream')
    put([await answer(await send(`/media/${m.id}/parts?${run}`, { method: 'POST' }))])
  }
  const done = line.then(run).finally(() => making.delete(m.id))
  line = done.catch((err) => {
    console.error('video', m.id, err)
    unreadable.add(m.id)
  })
  return line as Promise<void>
}

/** Videos from before they were understood, or whose device could not do it: what they say, a picture, the small version. */
async function mendVideos() {
  if (!strong()) return
  for (;;) {
    const all = [...entries.values()].filter(needsStream)
    const m = all.find((x) => x.preview === 'none' || Date.now() - x.updatedAt > VIDEO_AFTER)
    if (!m) return all.length ? mendSoon(VIDEO_AFTER) : undefined
    if (!m.props.video) {
      const info = await (await import('./video')).readVideo(fileUrl(m.id))
      if (!info) {
        unreadable.add(m.id)
        continue
      }
      // what somebody wrote stays
      patchMedia(m.id, { by: m.createdBy, props: { ...info.props, ...(m.props.dates ? { dates: m.props.dates } : {}), ...(m.props.geo ? { geo: m.props.geo } : {}) } })
    }
    if (m.preview !== 'ok') {
      const bitmap = await (await import('./video')).videoPicture(fileUrl(m.id))
      if (bitmap) put([await sendPreviews(m.id, bitmap)])
      else {
        unreadable.add(m.id)
        continue
      }
    }
    await makeStream(entries.get(m.id) ?? m)
  }
}

/** The previews made when it was added are gone (an older version of the app, no room for them): made again. The file is there already, so nothing but a lost connection may hold it up. */
async function previewsFor(id: string, file: File): Promise<Media | null> {
  // still there: the app was closed or crashed on it last time
  const mark = `previewTrying:${id}`
  if (localStorage.getItem(mark)) return void localStorage.removeItem(mark), null
  stages.set(id, 'preview')
  notifySending()
  localStorage.setItem(mark, '1')
  try {
    return await atMost(PREVIEW_MOST, makePreviews(id, file, file.name), null)
  } catch (err) {
    if ((err as SendError).kind) throw err
    console.error('preview', id, err)
    return null
  } finally {
    localStorage.removeItem(mark)
  }
}
const PREVIEW_MOST = 90_000

/** One other server has a file that was sent: whether this device may delete its own then (src/server/kinds.ts). */
const enough = mayDrop(SERVERS.device, ['relay'])

async function upload(id: string, file: File) {
  // Safari lost what was in it
  if (!file.size && entries.get(id)?.size) throw failed('unreadable')
  const at = (sent: number) => {
    progress.set(id, Math.min(0.99, sent / Math.max(1, file.size)))
    notifySending()
  }
  const own = entries.get(id)
  if (own) await sendMade(own)
  let entry: Media
  if (file.size <= PART_BYTES * 2) entry = (JSON.parse(await putBody(`/media/${id}/file`, file, file.type, at)) as { entry: Media }).entry
  else {
    const state = (await (await send(`/media/${id}/parts`, { method: 'GET' })).json()) as { parts: number[]; entry?: Media }
    if (state.entry) entry = state.entry
    else {
      const count = Math.ceil(file.size / PART_BYTES)
      for (let n = 1; n <= count; n++) {
        if (state.parts.includes(n)) continue
        const from = (n - 1) * PART_BYTES
        await putBody(`/media/${id}/parts/${n}`, file.slice(from, from + PART_BYTES), 'application/octet-stream', (sent) => at(from + sent))
      }
      entry = await answer(await send(`/media/${id}/parts`, { method: 'POST' }))
    }
  }
  // the last chance to notice that something got lost on the way
  if (!entry.ready || (!entry.props.written && entry.size !== file.size)) throw refused(409)
  if (entry.preview === 'client') entry = (await previewsFor(id, file)) ?? entry
  if (isVideo(entry) && (strong() || (entry.props.video?.seconds ?? 0) <= PHONE_SECONDS)) void makeStream(entry, file)
  arrived++
  if (!enough && !entry.props.written) await cachePut(id, 'original', file)
  sentFile(id)
  put([entry])
}

let pulling: Promise<void> | null = null
let known: () => void
/** The whole library was brought up to date once, or could not be. */
export const libraryKnown = new Promise<void>((r) => (known = r))
/** Everything that changed since this device was last here. */
export function pullMedia(): Promise<void> {
  return (pulling ??= (async () => {
    await loaded
    for (let more = true; more; ) {
      const since = Number(localStorage.getItem(SINCE_KEY)) || 0
      const page = (await (await send(`/media?since=${since}`)).json()) as { entries: Media[]; until: number; more: boolean }
      put(page.entries)
      localStorage.setItem(SINCE_KEY, String(page.until))
      more = page.more
    }
    mendSoon()
  })()
    .catch(() => {})
    .finally(() => {
      pulling = null
      known()
    }))
}

// ---- previews, many in one request

/** the server has none of these */
const noTiny = new Set<string>()
/** Loads those previews and keeps them, as many as fit into one request (`AT_ONCE_OF`); how many bytes came. */
export async function loadPreviews(ids: string[], size: 64 | 400): Promise<number> {
  const found = unpack(await (await send(`/media/previews?size=${size}`, { method: 'POST', body: JSON.stringify(ids), headers: { 'content-type': 'application/json' } })).arrayBuffer())
  if (size === 64) {
    await keepTiny(found)
    for (const id of ids) if (!hasTiny(id)) noTiny.add(id)
  } else for (const { id, type, data } of found) await keepPicture(id, size, new Blob([data], { type }))
  return found.reduce((n, f) => n + f.data.byteLength, 0)
}
/** Whether that preview could still be loaded. */
export async function canLoad(m: Media, size: 64 | 400) {
  await loadTiny()
  return m.preview === 'ok' && !m.purged && !(size === 64 ? hasTiny(m.id) || noTiny.has(m.id) : await caches.match(cacheKey(m.id, size)).catch(() => undefined))
}

let asked = new Set<string>()
let together: Promise<void> | null = null
/** The smallest one of what is shown right now: a whole view of pictures asks once. */
async function tinyNow(id: string): Promise<Blob | null> {
  if (noTiny.has(id)) return null
  asked.add(id)
  await (together ??= new Promise((r) => setTimeout(r, 20)).then(async () => {
    const ids = [...asked]
    asked = new Set()
    together = null
    for (let i = 0; i < ids.length; i += AT_ONCE_OF[64]) await loadPreviews(ids.slice(i, i + AT_ONCE_OF[64]), 64)
  }))
  return tinyOf(id)
}

/** Texts of files have a store of their own (mediaText.ts), which hears of them here. */
let textListener: ((row: MediaTextRow) => void) | null = null
export const onMediaText = (f: typeof textListener) => void (textListener = f)
/** What a text says that is not kept as a file; also from there. */
let written: ((id: string) => Promise<string | undefined>) | null = null
export const onWritten = (f: typeof written) => void (written = f)

/** A change made on another device, sent over the open connection. */
export function onMediaMessage(text: string) {
  const { media, mediaText } = JSON.parse(text) as { media?: Media[]; mediaText?: MediaTextRow }
  if (mediaText) textListener?.(mediaText)
  if (!media) return
  put(media)
  if (media.some((m) => needsMending(m) || needsStream(m))) mendSoon()
  const since = Number(localStorage.getItem(SINCE_KEY)) || 0
  for (const m of media) {
    if (m.seq === since + 1) localStorage.setItem(SINCE_KEY, String(m.seq))
    else if (m.seq > since) void pullMedia()
  }
}

// ---------------------------------------------------------------- pictures

type Source = PreviewSize | 'original' | 'full' | 'file' | `at-${number}`
const cacheKey = (id: string, size: Source, turn: Turn = 0) => `/media-cache/${size}/${id}${turn ? `/${turn}` : ''}`
const isBig = (size: Source) => size !== 64 && size !== 400
const urls = new Map<string, string>()
/** so many pictures stay ready to show in memory; the least used go first */
const URLS_KEEP = 1200

function remember(key: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  urls.set(key, url)
  if (urls.size > URLS_KEEP) {
    const [oldest, old] = urls.entries().next().value!
    urls.delete(oldest)
    // whoever shows it still has time to finish loading
    setTimeout(() => URL.revokeObjectURL(old), 60_000)
  }
  return url
}

/** A picture that is on this device already. */
async function keptHere(id: string, size: Source, turn: Turn = 0): Promise<Blob | null> {
  const tiny = size === 64 && !turn ? await tinyOf(id) : null
  return tiny ?? (await caches.match(cacheKey(id, size, turn)).catch(() => undefined))?.blob() ?? null
}

async function cachePut(id: string, size: Source, blob: Blob, turn: Turn = 0) {
  const key = cacheKey(id, size, turn)
  if (size === 64 && !turn) {
    await keepTiny([{ id, type: blob.type, data: new Uint8Array(await blob.arrayBuffer()) }]).catch(() => {})
    return remember(key, blob)
  }
  await keepPicture(id, size, blob, turn)
  return remember(key, blob)
}
async function keepPicture(id: string, size: Source, blob: Blob, turn: Turn = 0) {
  const key = cacheKey(id, size, turn), name = isBig(size) ? BIG_CACHE : CACHE
  try {
    await (await caches.open(name)).put(key, new Response(blob, { headers: { 'content-type': blob.type, 'content-length': String(blob.size) } }))
    added(key, name, blob.size)
  } catch {
    /* storage full or not allowed: shown, not kept */
  }
}

/** How much the pictures take on this device: previews, whole pictures looked at, files still to be sent. */
export async function mediaBytes() {
  let bytes = [...waiting.values()].reduce((n, f) => n + f.size, 0) + (await tinyBytes().catch(() => 0))
  for (const name of [CACHE, BIG_CACHE, FILE_CACHE, SHEET_CACHE]) {
    if (!(await caches.has(name))) continue
    for (const res of await (await caches.open(name)).matchAll()) bytes += Number(res.headers.get('content-length')) || (await res.blob()).size
  }
  return bytes
}

export const cachedMediaSrc = (m: Media, size: Source) => urls.get(cacheKey(m.id, size, turnOf(m)))

const unturned = (m: Media): Media => ({ ...m, props: { ...m.props, edits: undefined } })
/** Safari can't draw more at once. */
const mostPixels = () => (showsHeic() ? 16_777_216 : 100_000_000)

const inflight = new Map<string, Promise<string | null>>()
/** Object URL of a picture: from this device, else loaded once and kept. */
export function mediaSrc(m: Media, size: Source): Promise<string | null> {
  const turn = turnOf(m), key = cacheKey(m.id, size, turn)
  const known = urls.get(key)
  looked(key)
  if (known) {
    // used again: last in line
    urls.delete(key)
    urls.set(key, known)
    return Promise.resolve(known)
  }
  let p = inflight.get(key)
  if (!p) {
    p = (async () => {
      const here = await keptHere(m.id, size, turn)
      if (here) return remember(key, here)
      if (turn) {
        const src = await mediaSrc(unturned(m), size)
        const blob = src && (await turned(await (await fetch(src)).blob(), turn, mostPixels()))
        return blob ? cachePut(m.id, size, blob, turn) : null
      }
      const file = waiting.get(m.id)
      // not sent yet: the file itself, if the browser can show it
      if (file && size === 'full') return whole(m, file)
      if (file && size !== 64 && size !== 400) return mediaKind(m) === 'raw' || (isHeic(m) && !showsHeic()) || (size === 1600 && isVideo(m)) ? null : remember(key, file)
      if (file && !m.ready) return null
      // no preview yet: big, it is shown from the file itself if the browser can
      if (size === 1600 && m.preview === 'client' && mediaKind(m) === 'image' && m.size <= MEND_MAX) return fullSrc(m)
      if (size !== 'original' && size !== 'full' && m.preview !== 'ok' && m.preview !== 'self') return null
      try {
        if (size === 64 && m.preview === 'ok') {
          const tiny = await tinyNow(m.id)
          return tiny && remember(key, tiny)
        }
        const net = await fetch(api(`/media/${m.id}/${size === 'full' ? 'original' : size}`))
        if (net.ok && size === 'full') return whole(m, await net.blob())
        return net.ok ? await cachePut(m.id, size, await net.blob()) : null
      } catch {
        return null
      }
    })().finally(() => inflight.delete(key))
    inflight.set(key, p)
  }
  return p
}

/** The whole picture of a file this browser can't show itself (HEIC outside Safari). */
async function whole(m: Media, file: Blob) {
  const picture = await redrawn(file, m.name)
  return picture && cachePut(m.id, 'full', picture)
}

/** The picture itself, for looking at it closely; doesn't push out what somebody looked at. */
export async function mediaBlob(m: Media, size: PreviewSize): Promise<Blob | null> {
  const turn = turnOf(m)
  const kept = await keptHere(m.id, size, turn)
  if (kept) return kept
  if (turn) {
    const blob = await mediaBlob(unturned(m), size)
    return blob && turned(blob, turn, mostPixels())
  }
  if (waiting.has(m.id) || (m.preview !== 'ok' && m.preview !== 'self')) {
    const src = await mediaSrc(m, size)
    return src ? (await fetch(src)).blob() : null
  }
  const res = await fetch(api(`/media/${m.id}/${size}`)).catch(() => null)
  return res?.ok ? res.blob() : null
}

// one picture of a video, taken out of it on this device where something was found: kept nowhere else

let taking: Promise<unknown> = Promise.resolve()
/** The picture at that second; from its small version, of which only that part is loaded. */
export function frameBlob(m: Media, at: number): Promise<Blob | null> {
  const key = cacheKey(m.id, `at-${at}`)
  const take = async () => {
    const kept = await caches.match(key).catch(() => undefined)
    looked(key)
    if (kept) return kept.blob()
    const blob = await (await import('./video')).pictureAt(videoSource(m), at)
    if (blob) await keepFrame(m.id, at, blob)
    return blob
  }
  // one after the other: many are asked for at once
  const next = taking.then(take).catch(() => null)
  taking = next
  return next
}
export const keepFrame = (id: string, at: number, blob: Blob) => cachePut(id, `at-${at}`, blob)
export const cachedFrame = (id: string, at: number) => urls.get(cacheKey(id, `at-${at}`))
export async function frameSrc(m: Media, at: number): Promise<string | null> {
  const known = cachedFrame(m.id, at)
  if (known) return known
  const blob = await frameBlob(m, at)
  return blob && (cachedFrame(m.id, at) ?? remember(cacheKey(m.id, `at-${at}`), blob))
}
/** What a video is read from: the file on this device, its small version or the file on the server. */
export const videoSource = (m: Media): Blob | string => waiting.get(m.id) ?? (m.props.video?.stream ? api(`/media/${m.id}/stream`) : fileUrl(m.id))

/** Safari shows HEIC itself (every browser on the iPhone is one). */
const showsHeic = () => /iphone|ipad/i.test(navigator.userAgent) || /^((?!chrome|android|edg|firefox).)*safari/i.test(navigator.userAgent)

/** The whole picture in the best form this browser can show (for zooming in). */
export async function fullSrc(m: Media): Promise<string | null> {
  if (mediaKind(m) !== 'image') return null
  return mediaSrc(m, isHeic(m) && !showsHeic() ? 'full' : 'original')
}

/** laid maps whose files stay */
const laid = new Set<string>()
// not on the server yet: there is nowhere else to get it from
setStays((id, size) => waiting.has(id) || entries.get(id)?.ready === false || (size === 'file' && laid.has(id)) || (size === 'original' && !enough))

let keeping: Promise<void> = Promise.resolve()
/** Has the pictures of all laid maps on this device before they are needed, the newest first; those no longer laid go. */
export function keepSheets(): Promise<void> {
  return (keeping = keeping.then(async () => {
    const wanted = new Set<string>(), cache = await caches.open(SHEET_CACHE)
    let bytes = 0
    const ahead = navigator.onLine && !justArrived()
    const most = Math.min(KEEP_SHEETS, limit() / 2)
    laid.clear()
    for (const m of library().live) {
      const pdf = isPdf(m)
      if (!m.props.sheet || !m.ready || (!pdf && mediaKind(m) !== 'image') || (bytes += m.size) > most) continue
      laid.add(m.id)
      if (pdf && ahead) await mediaFile(m, true)
      for (const size of pdf ? ([1600] as const) : ([1600, isHeic(m) && !showsHeic() ? 'full' : 'original'] as const)) {
        const key = cacheKey(m.id, size)
        wanted.add(new URL(key, location.origin).href)
        if (!ahead || (await cache.match(key))) continue
        // decoded here first
        if (size === 'full') await mediaSrc(m, size)
        const res = (await caches.match(key)) ?? (await fetch(api(`/media/${m.id}/${size}`)))
        if (!res.ok) continue
        const blob = await res.blob()
        await cache.put(key, new Response(blob, { headers: { 'content-type': blob.type, 'content-length': String(blob.size) } }))
      }
    }
    for (const k of await cache.keys()) if (!wanted.has(k.url)) await cache.delete(k)
    recount()
    // offline or no room: next time
  }).catch(() => {}))
}

/** The file itself: what is still waiting here, else from the server. Documents stay on the device (`keep`). */
export async function mediaFile(m: Media, keep = m.size <= KEEP_FILE): Promise<Blob> {
  const file = waiting.get(m.id)
  if (file) return file
  if (m.props.written) {
    const text = await written?.(m.id)
    return text === undefined ? (await send(`/media/${m.id}/original`)).blob() : new Blob([text], { type: m.mime })
  }
  const key = cacheKey(m.id, 'file')
  const kept = await caches.match(key).catch(() => undefined)
  looked(key)
  if (kept) return kept.blob()
  const blob = await (await send(`/media/${m.id}/original`)).blob()
  if (keep)
    try {
      const cache = await caches.open(FILE_CACHE)
      await cache.put(key, new Response(blob, { headers: { 'content-type': m.mime, 'content-length': String(blob.size) } }))
      added(key, FILE_CACHE, blob.size)
    } catch {
      /* no room: only for now */
    }
  return blob
}

export const downloadUrl = (id: string) => api(`/media/${id}/original?download=1`)
export const fileUrl = (id: string) => api(`/media/${id}/original`)
/** Where a video plays from, best first: the file on this device, else its small version or the file on the server, of which the player only loads what is watched. */
export async function videoSources(m: Media): Promise<string[]> {
  const own = waiting.has(m.id) ? await mediaSrc(m, 'original') : null
  return [...(own ? [own] : []), ...(m.props.video?.stream ? [api(`/media/${m.id}/stream`)] : []), ...(m.ready ? [fileUrl(m.id)] : [])]
}

export async function loadExif(id: string): Promise<ExifTag[]> {
  const waitingOp = ops.find((op) => op.id === id && op.kind === 'create')
  if (waitingOp?.kind === 'create') return waitingOp.body.exif ?? []
  return (await (await send(`/media/${id}/exif`)).json()) as ExifTag[]
}

/** Signing out: everything of the library on this device. */
export async function clearMedia() {
  const d = await dbp?.catch(() => null)
  d?.close()
  dbp = null
  // and what the faces in it look like (faceMatch.ts)
  await clearTiny()
  for (const name of [DB, TINY_DB, 'mediaTexts', 'faceprints'])
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(name)
      req.onsuccess = req.onerror = req.onblocked = () => resolve()
    })
}
