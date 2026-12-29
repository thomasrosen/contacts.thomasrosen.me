import { tr } from '../i18n'
import { useSyncExternalStore } from 'react'
import type * as Y from 'yjs'
import { ask, beforeLeaving, jsonBody, onServer, request } from '@/browser/page'
import { withCopy } from './copies'
import { guarded, leftAlone } from './crashGuard'
import { hasPicture, applyPatch, asShown, asStored, hasPreview, isHeic, isLost, isPdf, isPicture, isVideo, mediaKind, PART_BYTES, PREVIEW_SIZES, AT_ONCE_OF, sortTime, turnOf, turnPatch, type ExifTag, type Media, type MediaCreate, type MediaLink, type MediaPatch, type MediaTextRow, type PreviewSize, type Turn } from './media'
import { unpack } from '../server/pack'
import { stays, type Find, type Found, type Many, type Rest } from './mediaFar'
import { printOfPicture } from './photoPrintOf'
import { drawable, fileHash, readFileInfo, redrawn, shrink, turned, WHOLE } from './mediaFile'
import { sumAside } from './sumWork'
import { countIds, isId } from './ids'
import { limitNow } from './mediaKeep'
import { justArrived } from './newHere'
import { idsOf, resolveWho, uid } from './ops'
import { ROOM } from './room'
import { mainHas, mainServer, sourceOf } from './servers'
import { wayNow } from './door'
import { reasonOf } from './sendReason'
import { onSent, onWaiting, partOf, textOf, waitingChanges, waitingFiles } from './waiting'
import { SAYS_IN_URL } from '../version'

/*
 * The library of photos and files on this page (what it is: media.ts, the server: src/server/media.ts).
 *
 * - Everything is asked from the server of this browser (src/browser), which has it or gets it from
 *   the cloud. Documents and the newest photos are in memory here; older photos only while something
 *   shows them (`want`, `mediaOf`), found by the server (mediaFar.ts). A small library is here as a whole.
 * - Changes and new files show at once and are handed to that server right away. From there they go
 *   to the cloud as soon as it can be reached (src/server/peers.ts), also after the app was closed.
 * - Previews are loaded when they are shown, and those that probably come next (mediaSoon.ts). The
 *   whole file comes when somebody zooms in or downloads it. What stays here: src/browser/keep.ts.
 * - All previews are made here, by the device that adds a file, and sent along with it.
 */

/** bigger documents are not kept for offline */
const KEEP_FILE = 50_000_000
/** all pictures of laid maps together */
const KEEP_SHEETS = 400_000_000

type Op = { n: number; id: string; /** has to be done first */ after?: Promise<unknown> } & ({ kind: 'create'; body: MediaCreate } | { kind: 'patch'; body: MediaPatch })

/** as the server has them; everybody outside of this file gets them as they are shown (`shown`) */
const entries = new Map<string, Media>()
let ops: Op[] = []
/** files just chosen, until this browser's server has them, with the previews made of them */
const handing = new Map<string, { file: File; previews: Blob[]; w: number; h: number; /** why it did not work */ fault?: string; tries?: number }>()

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

/** The address of something of the library in the cloud, for what the browser loads by itself. */
export const api = (path: string, server: { url: string } = mainServer(), { url, token } = wayNow(server.url)) => `${url}/parties/address-book/${ROOM}${path}${path.includes('?') ? '&' : '?'}${SAYS_IN_URL}&key=${encodeURIComponent(token)}`

let loaded: Promise<void> | null = null
/** Reads what this browser has (once). */
export function loadMedia() {
  return (loaded ??= pullMedia())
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
/** An entry; an older photo that is not in memory comes a moment later, then everybody looks again. */
export const mediaOf = (id: string) => {
  const m = entries.get(id)
  if (!complete) single(id, m)
  return m && shown(m)
}
/** The newest of a list of entries that were just asked for: what is changed here already counts. */
const asNow = (m: Media) => shown(entries.get(m.id) ?? m)
/** How much of a file the cloud has, 0 to 1; undefined: all of it. Doesn't re-render anything: `useUpload` does. */
export const uploadOf = (id: string) => (handing.has(id) ? 0 : waitingFiles().has(id) ? partOf(id) : undefined)
/** One file on its way to the cloud. `part`: 0 to 1; `fault`: why it did not work so far. */
export type Transfer = { id: string; name: string; size: number; stage: 'waiting' | 'sending' | 'preview'; part: number; fault?: string; tries: number }
/** All files still to be sent: first those being sent, then those with a problem. */
export function transfers(): Transfer[] {
  const rank = (t: Transfer) => (t.stage !== 'waiting' ? 0 : t.fault ? 1 : 2)
  const nameOf = (id: string) => entries.get(id)?.name ?? tr('common.file')
  return [
    ...[...handing].filter(([id]) => !waitingFiles().has(id)).map(([id, { file, fault, tries = 0 }]): Transfer => ({ id, name: nameOf(id), size: file.size, stage: 'waiting', part: 0, fault, tries })),
    ...[...waitingFiles().values()].map(({ id, size, stage, fault, tries }): Transfer => ({ id, name: nameOf(id), size, stage, part: partOf(id), fault: textOf(fault), tries })),
  ].sort((a, b) => rank(a) - rank(b))
}
/** Chosen files that are still being read. */
export const readingFiles = () => reading
/** Changes to entries that the cloud does not have yet. */
export const pendingChanges = () => ops.length + waitingChanges().length
/** Waits until this browser's server has everything. false: something was chosen that takes too long. */
export async function handedOver(): Promise<boolean> {
  // chosen files are read first
  for (let i = 0; (reading || ops.length || handing.size) && i < 600; i++) await new Promise((resolve) => setTimeout(resolve, 100))
  return !reading && !ops.length && !handing.size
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
/** What shows this person, organisation or place (also under the ids of those merged into it). `quiet`: only what is in memory (for many things at once). */
export function mediaWith(doc: Y.Doc, thing: string, quiet = false): Media[] {
  if (!quiet) want({ ...photosOn(doc, thing), limit: OF_ONE })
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
/** The question for all photos that show it: `mediaWith` only has the newest of them when there are very many. */
export const photosOn = (doc: Y.Doc, thing: string): Find => ({ tags: [idsOf(doc, thing).map((id) => `on:${id}`)] })

// ---------------------------------------------------------------- photos that are not in memory

/*
 * With many photos only the newest are held, and those somebody asked for: a view says what it needs
 * (`want`, or just `mediaOf` and `mediaWith`), gets what is here, and is drawn again when the rest has
 * come. What nobody asked for in a while is let go of.
 */

/** So many of the newest are always here (tests set fewer). */
const NEWEST = Number(globalThis.localStorage?.getItem('photosInMemory')) || 5000
/** Up to here all of them are. */
const ALL = NEWEST * 1.6
/** Questions whose answers are held, and single photos. */
const WANTS = 24, SINGLES = 3000
/** What is held of one person: somebody can be on most of all photos. Counted is in the database (mediaMany.ts). */
const OF_ONE = NEWEST / 5
/** With more than this the answers to the oldest questions go, however few there are (but for the last ones: a view asks several). */
const HELD = 20_000, LAST = 8
/** when something changed, the same question is not asked again sooner */
const ASK_AGAIN = 5000

let complete = true
/** Every photo there is, is in memory. */
export const hasAll = () => complete

let changes = 0
/** Something in the library is different now, not only in memory. */
function changed() {
  changes++
  for (const w of wants.values()) w.old = true
}
/** Counts up when something in the library changed, not when only more of it is in memory. */
export const libraryChanges = () => changes
export const useLibraryChanges = () => useSyncExternalStore(subscribe, libraryChanges)

type Want = { slot: string; ids: string[]; old: boolean; asked: number; /** how long the answer took */ took: number; timer?: ReturnType<typeof setTimeout> }
const wants = new Map<string, Want>()
/**
 * Sees to it that all photos that fit are in memory, with `limit` only the newest: for whatever isn't bounded by a time or a place. `slot`: of all
 * that is asked for under this name only the last is held (the part of a map one looks at, a word
 * while it is typed). Never for many things in a row: only the last ones asked for are held.
 */
export function want(q: Find, slot = '') {
  if (complete) return
  const key = JSON.stringify(q), w: Want = wants.get(key) ?? { slot, ids: [], old: true, asked: 0, took: 0 }
  if (slot) for (const [k, x] of wants) if (x.slot === slot && k !== key) wants.delete(k)
  // used last: goes last
  wants.delete(key)
  wants.set(key, w)
  let held = 0
  for (const x of wants.values()) held += x.ids.length
  for (const [k, x] of wants) {
    if (wants.size <= WANTS && (held <= HELD || wants.size <= LAST)) break
    held -= x.ids.length
    wants.delete(k)
  }
  if (w.old) w.timer ??= setTimeout(() => void bring(w, q).finally(() => (w.timer = undefined)), Math.max(0, w.asked + Math.max(ASK_AGAIN, w.took * 10) - Date.now()))
}
async function bring(w: Want, q: Find) {
  w.asked = Date.now()
  w.old = false
  try {
    const { limit: most = Infinity } = q, had = new Set(w.ids), all: Media[] = []
    let before: Find['before']
    do {
      const found: Found = await findMedia({ ...q, limit: Math.min(1000, most - all.length), before })
      all.push(...found.entries)
      before = found.next
      // the first ones show at once, the rest together
      if (all.length === found.entries.length && before) {
        w.ids = [...new Set([...all.map((m) => m.id), ...had])]
        put(all)
      }
      // nobody looks at it any more
      if (![...wants.values()].includes(w)) return
    } while (before && all.length < most)
    w.ids = all.map((m) => m.id)
    w.took = Date.now() - w.asked
    put(all)
  } catch (err) {
    console.error('find', err)
  }
}
/** Asks the server of this browser; nothing of the answer is held. */
export const findMedia = async (q: Find): Promise<Found> => (await request('/media/find', jsonBody(q))).json()

/** All photos that fit, a part at a time, the newest first; only the part at hand is in memory. */
export async function* photoPages(q: Find = {}, size = 500): AsyncGenerator<Media[]> {
  let before: Find['before']
  do {
    const found: Found = await findMedia({ ...q, limit: size, before })
    yield found.entries.map(asNow)
    before = found.next
  } while (before)
}
/** Everything there is, also what is in the trash. */
export async function allMedia(): Promise<Media[]> {
  const { live, trash, comments } = library(), out = new Map([...live, ...trash, ...comments].map((m) => [m.id, m]))
  if (!complete) for (const trash of [false, true]) for await (const page of photoPages({ trash }, 2000)) for (const m of page) out.set(m.id, m)
  return [...out.values()]
}

/** single photos somebody looked at, the last one last */
const singles = new Set<string>()
/** asked for next, and those there are none of */
let missing = new Set<string>()
const absent = new Set<string>()
function single(id: string, m: Media | undefined) {
  if (m ? stays(m) : absent.has(id) || !isId(id)) return
  singles.delete(id)
  singles.add(id)
  if (singles.size > SINGLES) singles.delete(singles.values().next().value!)
  if (m || missing.has(id)) return
  if (!missing.size) setTimeout(() => void bringSingles(), 10)
  missing.add(id)
}
async function bringSingles() {
  const ids = [...missing]
  try {
    for (let i = 0; i < ids.length; i += 500) {
      const some = ids.slice(i, i + 500), { entries: found } = await findMedia({ ids: some })
      const there = new Set(found.map((m) => m.id))
      for (const id of some) if (!there.has(id)) absent.add(id)
      put(found)
    }
  } catch (err) {
    console.error('find', err)
  }
  // those asked for meanwhile
  const more = [...missing].slice(ids.length)
  missing = new Set()
  for (const id of more) single(id, entries.get(id))
}

/** older ones that are being worked on, one part after the other */
let portion: string[] = []
/** Has the next older photos in memory instead of those before, for whoever goes through all of them. */
export async function nextPortion(q: Find): Promise<{ next?: Find['before']; n: number; total?: number }> {
  const found = await findMedia({ ...q, limit: 200 })
  portion = found.entries.map((m) => m.id)
  put(found.entries)
  return { next: found.next, n: portion.length, total: found.total }
}

/** Waits until these are in memory; for whoever changes them right after. */
export async function bringMedia(ids: string[]) {
  const some = complete ? [] : ids.filter((id) => !entries.has(id))
  if (some.length) put((await findMedia({ ids: some })).entries)
}

let trimAt = ALL
/** Lets go of photos nobody needs, now and then. */
function trim() {
  if (entries.size <= trimAt) return
  const photos = [...entries.values()].filter((m) => !stays(m))
  if (photos.length > (complete ? ALL : NEWEST)) {
    complete = false
    const needed = new Set([...singles, ...portion, ...handing.keys(), ...making, ...ops.map((op) => op.id), ...[...wants.values()].flatMap((w) => w.ids)])
    const at = new Map(photos.map((m) => [m.id, m.deletedAt ? -Infinity : sortTime(m)]))
    photos.sort((a, b) => at.get(b.id)! - at.get(a.id)!)
    for (const m of photos.slice(NEWEST)) if (!needed.has(m.id)) entries.delete(m.id)
  }
  trimAt = Math.max(ALL, entries.size + NEWEST / 5)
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
  return () => void sendingListeners.delete(f)
}
/** How far the upload of one file is, 0 to 1; undefined: it is not waiting for one. */
export const useUpload = (id: string) => useSyncExternalStore(subscribeSending, () => uploadOf(id))

/** Re-renders whenever anything about what is being sent changes (`transfers`). */
export const useSending = () => useSyncExternalStore(subscribeSending, () => sendingVersion)

/** `left` of `total` files are still to be sent, `part` of the work is done (0 to 1). */
export type Uploads = { left: number; total: number; part: number }
onWaiting(() => notifySending())
onSent((ids) => {
  arrived += ids.length
  notifySending()
})
/** files sent since nothing was waiting */
let arrived = 0
/** chosen, but not looked at yet */
let reading = 0
function readUploads(): Uploads {
  const ids = new Set([...handing.keys(), ...waitingFiles().keys()]), left = ids.size + reading
  if (!left) arrived = 0
  let done = arrived
  for (const id of ids) done += partOf(id)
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
      handing.delete(m.id)
    }
    // newer than what was asked for before
    else if ((entries.get(m.id)?.seq ?? 0) > m.seq) continue
    // what is still on its way to the server stays on top
    else {
      absent.delete(m.id)
      entries.set(m.id, ops.reduce((x, op) => (op.kind === 'patch' && op.id === m.id ? applyPatch(x, op.body, op.n) : x), m))
    }
  }
  trim()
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
  const same = last?.kind === 'patch' && last.id === id && last !== sending && !patch.links && !last.body.links && patch.deleted === undefined && last.body.deleted === undefined && !patch.name && !last.body.name
  const op: Op = same ? { ...last, body: { ...patch, props: { ...last.body.props, ...patch.props } } } : { n: nextOp(), id, kind: 'patch', body: patch }
  ops = same ? [...ops.slice(0, -1), op] : [...ops, op]
  entries.set(id, applyPatch(m, patch, now))
  changed()
  notify()
  void flushMedia()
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

/** Adds a file: shows at once, is read and sent in the background. Of a photo or video whoever adds it has probably made it, which is only asked (`maybeBy`); of anything else they are taken to have. Neither when `extra` names somebody or it comes from a profile in the web. Gives its entry's id (that of the known one if it is here already). */
export async function addFile(file: File, by: string, links: MediaLink[] = [], extra: Partial<Media['props']> = {}, { fresh = false }: { /** a new one even if the same file is there already (an empty text) */ fresh?: boolean } = {}): Promise<string> {
  const id = uid((x) => entries.has(x))
  const [hash, info] = await Promise.all([fresh ? id : fileHash(file), readFileInfo(file)])
  const alike = [...entries.values()].filter((m) => m.hash === hash && !m.purged)
  // of a very big one only the ends were compared: read it whole before it is taken for one that is here
  const sum = file.size > WHOLE && alike.some((m) => m.props.sum) ? await sumAside(file) : undefined
  const same = alike.find((m) => !sum || !m.props.sum || m.props.sum === sum)
  if (same) {
    const fresh = links.filter((l) => !same.links.some((x) => x.thing === l.thing)), copies = isLost(same) ? undefined : withCopy(same, { name: file.name, at: Date.now(), by }, uid())
    if (fresh.length || same.deletedAt || copies) patchMedia(same.id, { by, links: fresh, ...(copies ? { props: { copies } } : {}), ...(same.deletedAt ? { deleted: false } : {}) })
    // known, but the file never arrived or got lost: here it is
    if ((!same.ready || isLost(same)) && !handing.has(same.id)) {
      handing.set(same.id, { file, previews: [], w: 0, h: 0 })
      notify()
      handOver(same.id)
    }
    return same.id
  }
  const bitmap = hasPreview({ name: file.name, mime: file.type }) ? await drawable(file, file.name) : null
  const previews: Blob[] = []
  if (bitmap)
    for (const px of PREVIEW_SIZES) {
      const blob = await shrink(bitmap, px)
      previews.push(blob)
      remember(cacheKey(id, px), blob)
    }
  const print = bitmap && isPicture({ name: file.name, mime: file.type }) ? { dhash: printOfPicture(bitmap) } : {}
  const now = Date.now()
  const body: MediaCreate = { by, at: now, name: file.name || tr('photos.file-name'), mime: file.type || guessMime(file.name), size: file.size, hash, ...(bitmap ? { w: bitmap.width, h: bitmap.height } : info.w ? { w: info.w, h: info.h } : {}), props: { ...info.props, ...print, ...(sum ? { sum } : {}), ...(by && !extra.source && !('madeBy' in extra) ? { [hasPicture({ name: file.name, mime: file.type }) ? 'maybeBy' : 'madeBy']: [by] } : {}), ...extra }, links, exif: info.exif }
  handing.set(id, { file, previews, w: bitmap?.width ?? 0, h: bitmap?.height ?? 0 })
  bitmap?.close()
  const { exif: _exif, by: _by, at: _at, ...shown } = body
  const entry: Media = { ...shown, id, seq: 0, ready: false, preview: hasPreview(body) ? 'wait' : 'none', createdAt: now, createdBy: by, updatedAt: now, updatedBy: by }
  // the file is stored first: an entry without one is of no use if the app is closed right now
  const op: Op = { n: nextOp(), id, kind: 'create', body, after: request(`/device/file/${id}/original`, { method: 'PUT', body: file }).catch((err) => console.error('store', id, err)) }
  ops = [...ops, op]
  entries.set(id, entry)
  notify()
  void flushMedia()
  handOver(id)
  // closed before it is done: the archive does it once it has the file
  if (file.size > WHOLE && !sum) void sumAside(file).then((sum) => patchMedia(id, { by, props: { sum } }), (err) => console.error('sum', id, err))
  return id
}
/** Adds a text written here (mediaText.ts, `addText`): there is no file, its first words go with the entry. */
export async function addWritten(id: string, body: MediaCreate & { text: string }) {
  const { exif: _exif, by, at, text: _text, ...rest } = body
  const entry: Media = { ...rest, props: { ...rest.props, written: true }, id, seq: 0, ready: true, preview: 'none', createdAt: at, createdBy: by, updatedAt: at, updatedBy: by }
  const op: Op = { n: nextOp(), id, kind: 'create', body }
  ops = [...ops, op]
  entries.set(id, entry)
  notify()
  await flushMedia()
}
const MIMES: Record<string, string> = { pdf: 'application/pdf', csv: 'text/csv', tsv: 'text/tab-separated-values', md: 'text/markdown', txt: 'text/plain' }
const guessMime = (name: string) => (isHeic({ name, mime: '' }) ? 'image/heic' : mediaKind({ name, mime: '' }) === 'raw' ? 'image/x-raw' : (MIMES[name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'))

// ---------------------------------------------------------------- with the server

let sending: Op | null = null
let flushing: Promise<void> | null = null

const answer = async (res: Response) => ((await res.json()) as { entry: Media }).entry
const putBody = async (path: string, body: Blob, type: string) => answer(await request(path, { method: 'PUT', body, headers: { 'content-type': type || 'application/octet-stream' } }))

const asking = (op: Op) => ({ path: `/media/${op.id}`, init: { ...jsonBody(op.body), method: op.kind === 'create' ? 'POST' : 'PATCH' } })
// a new file has to be there before its entry
beforeLeaving(() => ops.filter((op) => op !== sending && !op.after).map(asking))

/** Hands the changes to this browser's server, in order. */
export function flushMedia(): Promise<void> {
  return (flushing ??= (async () => {
    // the first ones of the same moment go together
    await Promise.resolve()
    for (let op = ops[0]; op; op = ops[0]) {
      sending = op
      let entry: Media | undefined
      try {
        await op.after
        const { path, init } = asking(op)
        entry = await answer(await request(path, init))
      } catch (err) {
        // refused: it would never work
        console.error('media', op.id, err)
      }
      ops = ops.filter((x) => x.n !== op.n)
      sending = null
      if (entry && entry.id !== op.id) becameSame(op.id, entry)
      changed()
      if (entry) put([entry])
      else notify()
    }
  })().finally(() => {
    sending = null
    flushing = null
    if (ops.length) void flushMedia()
  }))
}

/** This file is known already: what was meant for the new entry goes to the known one. */
function becameSame(id: string, known: Media) {
  const mine = handing.get(id)
  entries.delete(id)
  handing.delete(id)
  void ask(`/device/file/${id}/original`, { method: 'DELETE' })
  // its file never arrived or got lost: this one is sent for it
  if (mine && (!known.ready || isLost(known))) {
    handing.set(known.id, mine)
    handOver(known.id)
  }
  ops = ops.map((op) => (op.id === id ? { ...op, id: known.id } : op))
  notify()
}

let handingOver: Promise<void> = Promise.resolve()
/** Gives a chosen file to this browser's server, one after the other: from then on it is safe here. */
function handOver(id: string) {
  handingOver = handingOver.then(async () => {
    await flushMedia()
    const mine = handing.get(id)
    if (!mine) return
    const { file, previews, w, h } = mine
    try {
      let entry: Media | undefined
      for (const [i, blob] of previews.entries()) entry = await putBody(`/media/${id}/preview/${PREVIEW_SIZES[i]}?w=${w}&h=${h}`, blob, blob.type)
      const stored = await ask(`/media/${id}/file?here=1`, { method: 'PUT' })
      entry = stored.ok ? await answer(stored) : await putBody(`/media/${id}/file`, file, file.type)
      put([entry])
      if (isVideo(entry) && (strong() || (entry.props.video?.seconds ?? 0) <= PHONE_SECONDS)) void makeStream(entry, file)
      handing.delete(id)
      mendSoon()
    } catch (err) {
      // Safari can lose what is in a file
      console.error('file', id, err)
      const tries = (mine.tries ?? 0) + 1
      if (handing.has(id)) handing.set(id, { ...mine, tries, fault: reasonOf(err) })
      setTimeout(() => handOver(id), Math.min(600_000, 5000 * 2 ** tries))
    }
    notify()
  })
}
/** Tries again now what could not be read. */
export const retryHanding = () => [...handing].forEach(([id, { fault }]) => fault && handOver(id))

/** Previews made here; null: this browser can't read the file. */
async function makePreviews(id: string, file: Blob, name: string): Promise<Media | null> {
  const bitmap = await drawable(file, name)
  return bitmap && sendPreviews(id, bitmap)
}
async function sendPreviews(id: string, bitmap: ImageBitmap): Promise<Media> {
  let entry: Media
  try {
    for (const px of PREVIEW_SIZES) {
      const blob = await shrink(bitmap, px)
      entry = await putBody(`/media/${id}/preview/${px}?w=${bitmap.width}&h=${bitmap.height}`, blob, blob.type)
    }
  } finally {
    // also when it could not be sent: a whole picture takes its pixels until then
    bitmap.close()
  }
  return entry!
}

// ---- pictures without previews: added by the API, or by a device that could not read them

const MEND_MAX = 30_000_000, MEND_MAX_STRONG = 100_000_000
/** whoever uploads it is still at it */
const MEND_AFTER = 2 * 60_000
const unreadable = new Set<string>()
/** An archive makes the previews of its files itself; only with a way to the file could this browser help. */
export const inReach = (m: Media) => m.ready && (!m.away || mainHas(m) || !!sourceOf(m))
const needsMending = (m: Media) =>
  inReach(m) && !m.purged && !m.deletedAt && (isPicture(m) || isPdf(m)) && m.size <= (strong() ? MEND_MAX_STRONG : MEND_MAX) && !unreadable.has(m.id) && !leftAlone(`preview:${m.id}`) && !handing.has(m.id) && (m.preview === 'client' || m.preview === 'wait' || (m.preview === 'self' && !m.w) || (m.preview === 'none' && isPdf(m)))
let mending = false
/** where the search for older ones that lack something goes on; null: all were looked at */
let mendFrom: Find['before'] | null
/** More of those that are not in memory; false: there are none. */
async function mendOlder() {
  if (complete || mendFrom === null) return false
  const found = await findMedia({ tags: [['todo:picture', 'todo:stream']], limit: 100, before: mendFrom })
  mendFrom = found.next ?? null
  put(found.entries)
  return found.entries.length > 0
}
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
        await mendVideos()
        if (await mendOlder()) continue
        return
      }
      // never the same one twice
      unreadable.add(m.id)
      try {
        // a page that ends in the middle of it would begin with the same one again (crashGuard.ts)
        const entry = await guarded(`preview:${m.id}`, async () => makePreviews(m.id, await (await request(`/media/${m.id}/original?keep=0`)).blob(), m.name))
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
const needsStream = (m: Media) => inReach(m) && !m.purged && !m.deletedAt && isVideo(m) && !making.has(m.id) && !unreadable.has(m.id) && !leftAlone(`stream:${m.id}`) && !handing.has(m.id) && (m.preview !== 'ok' || (m.props.video?.stream === undefined && (m.props.video?.seconds ?? 0) <= MAX_SECONDS))

let line: Promise<unknown> = Promise.resolve()
/** One after the other: each needs the video hardware for itself. */
function makeStream(m: Media, file?: File): Promise<void> {
  making.add(m.id)
  const run = async () => {
    const { smallVideo } = await import('./videoWork')
    const now = entries.get(m.id) ?? m
    if (now.deletedAt || now.props.video?.stream !== undefined || (now.props.video?.seconds ?? 0) > MAX_SECONDS) return
    const small = await smallVideo(file ?? (await originalOf(m)), m.size)
    // another device may be able to
    if (!small) return void unreadable.add(m.id)
    if (small === 'same') return patchMedia(m.id, { by: m.createdBy, props: { video: { seconds: 0, ...entries.get(m.id)?.props.video, stream: 0 } } })
    const run = `of=stream&run=${uid()}`
    for (let n = 1; (n - 1) * PART_BYTES < small.size; n++) await request(`/media/${m.id}/parts/${n}?${run}`, { method: 'PUT', body: small.slice((n - 1) * PART_BYTES, n * PART_BYTES) })
    put([await answer(await request(`/media/${m.id}/parts?${run}`, { method: 'POST' }))])
  }
  const done = line.then(() => guarded(`stream:${m.id}`, run)).finally(() => making.delete(m.id))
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
      const info = await guarded(`stream:${m.id}`, async () => (await import('./videoWork')).readVideo(await originalOf(m)))
      if (!info) {
        unreadable.add(m.id)
        continue
      }
      // what somebody wrote stays
      patchMedia(m.id, { by: m.createdBy, props: { ...info.props, ...(m.props.dates ? { dates: m.props.dates } : {}), ...(m.props.geo ? { geo: m.props.geo } : {}) } })
    }
    if (m.preview !== 'ok') {
      const bitmap = await guarded(`stream:${m.id}`, async () => (await import('./videoWork')).videoPicture(await originalOf(m)))
      if (bitmap) put([await sendPreviews(m.id, bitmap)])
      else {
        unreadable.add(m.id)
        continue
      }
    }
    await makeStream(entries.get(m.id) ?? m)
  }
}

let pulling: Promise<void> | null = null
/** up to where this page has everything */
let since = 0
let known: () => void
/** All entries of this browser are here. */
export const libraryKnown = new Promise<void>((r) => (known = r))
/** Everything that changed since the last time. */
export function pullMedia(): Promise<void> {
  return (pulling ??= (async () => {
    const first = !since, many = first ? ((await (await request('/media/many')).json()) as Many) : undefined
    if (many && many.entries > ALL) {
      complete = false
      let before: Find['before']
      for (let left = NEWEST; left > 0; left -= 1000) {
        const found: Found = await findMedia({ limit: Math.min(left, 1000), before })
        put(found.entries)
        if (!(before = found.next)) break
      }
      for (let after: string | undefined = ''; after !== undefined; ) {
        const rest = (await (await request(`/media/find/rest?after=${after}`)).json()) as Rest
        put(rest.entries)
        after = rest.next
      }
      since = many.until
    }
    for (let more = true; more; ) {
      const page = (await (await request(`/media?since=${since}`)).json()) as { entries: Media[]; until: number; more: boolean }
      if (page.entries.length) changed()
      put(page.entries)
      since = page.until
      more = page.more
    }
    if (many) countIds(many.ids)
    mendSoon()
  })()
    .catch((err) => console.error('library', err))
    .finally(() => {
      pulling = null
      known()
    }))
}
// another tab has the server now: something may have been missed
onServer('ready', () => loaded && void pullMedia())

// ---- previews, many in one request

/** there are none of these */
const noTiny = new Set<string>()
/** Has those previews brought to this browser, as many as fit into one request (`AT_ONCE_OF`); how many bytes came. */
export async function loadPreviews(ids: string[], size: 64 | 400): Promise<number> {
  return ((await (await request(`/media/previews?size=${size}&fetch=1`, jsonBody(ids))).json()) as { bytes: number }).bytes
}
/** Of which pictures that preview could still be loaded. */
export async function notHere(list: Media[], size: 64 | 400): Promise<string[]> {
  const ids = list.filter((m) => m.preview === 'ok' && !m.purged && !(size === 64 && noTiny.has(m.id))).map((m) => m.id)
  return ids.length ? (await request('/device/missing', jsonBody({ size, ids }))).json() : []
}

let asked = new Map<string, (blob: Blob | null) => void>()
/** The smallest one of what is shown right now: a whole view of pictures asks once. */
function tinyNow(id: string): Promise<Blob | null> {
  if (noTiny.has(id)) return Promise.resolve(null)
  if (!asked.size) setTimeout(() => void askTiny(), 20)
  return new Promise((done) => asked.set(id, done))
}
async function askTiny() {
  const all = [...asked]
  asked = new Map()
  for (let i = 0; i < all.length; i += AT_ONCE_OF[64]) {
    const some = all.slice(i, i + AT_ONCE_OF[64])
    const res = await ask('/media/previews?size=64', jsonBody(some.map(([id]) => id)))
    const found = new Map(res.ok ? unpack(await res.arrayBuffer()).map(({ id, type, data }) => [id, new Blob([data], { type })]) : [])
    for (const [id, done] of some) {
      // everybody was asked
      if (res.ok && !res.headers.has('x-kind') && !found.has(id)) noTiny.add(id)
      done(found.get(id) ?? null)
    }
  }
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
  changed()
  put(media)
  if (media.some((m) => needsMending(m) || needsStream(m))) mendSoon()
  for (const m of media) {
    if (m.seq === since + 1) since = m.seq
    else if (m.seq > since) void pullMedia()
  }
}

// ---------------------------------------------------------------- pictures

type Source = PreviewSize | 'original' | 'full' | 'file' | `at-${number}`
const cacheKey = (id: string, size: Source | 'stream', turn: Turn = 0) => `${size}/${id}${turn ? `/${turn}` : ''}`
const urls = new Map<string, string>()
/** so many pictures stay ready to show in memory; the least used go first */
const URLS_KEEP = 1200
/** and no more than this together: a HEIC made readable has 10 MB. Whole files are read from the disk and don't count. */
const URLS_BYTES = 300_000_000
const urlBytes = new Map<string, number>()
let bytesKept = 0

function remember(key: string, blob: Blob) {
  const url = URL.createObjectURL(blob), bytes = /^(original|stream)\//.test(key) ? 0 : blob.size
  bytesKept += bytes - (urlBytes.get(key) ?? 0)
  urls.set(key, url)
  urlBytes.set(key, bytes)
  while (urls.size > URLS_KEEP || (bytesKept > URLS_BYTES && urls.size > 1)) {
    const [oldest, old] = urls.entries().next().value!
    urls.delete(oldest)
    bytesKept -= urlBytes.get(oldest) ?? 0
    urlBytes.delete(oldest)
    // whoever shows it still has time to finish loading
    setTimeout(() => URL.revokeObjectURL(old), 60_000)
  }
  return url
}

/** One made here out of another one: turned, as this browser can show it, out of a video. */
async function madeHere(key: string): Promise<Blob | null> {
  const res = await ask(`/device/made/${key}`)
  return res.ok ? res.blob() : null
}
function keepMade(key: string, blob: Blob) {
  void ask(`/device/made/${key}`, { method: 'PUT', body: blob })
  return remember(key, blob)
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
  if (known) {
    // used again: last in line
    urls.delete(key)
    urls.set(key, known)
    return Promise.resolve(known)
  }
  let p = inflight.get(key)
  if (!p) {
    p = (async () => {
      if (turn || size === 'full') {
        const made = await madeHere(key)
        if (made) return remember(key, made)
      }
      if (turn) {
        const src = await mediaSrc(unturned(m), size)
        const blob = src && (await turned(await (await fetch(src)).blob(), turn, mostPixels()))
        return blob ? keepMade(key, blob) : null
      }
      const file = handing.get(m.id)?.file
      // just chosen: the file itself, if the browser can show it
      if (file && size === 'full') return whole(m, file)
      if (file && size !== 64 && size !== 400) return mediaKind(m) === 'raw' || (isHeic(m) && !showsHeic()) || (size === 1600 && isVideo(m)) ? null : remember(key, file)
      if (file && !m.ready) return null
      // no preview yet: big, it is shown from the file itself if the browser can
      if (size === 1600 && m.preview === 'client' && mediaKind(m) === 'image' && m.size <= MEND_MAX) return fullSrc(m)
      if (size !== 'original' && size !== 'full' && m.preview !== 'ok' && m.preview !== 'self') return null
      if (size === 64 && m.preview === 'ok') {
        const tiny = await tinyNow(m.id)
        return tiny && remember(key, tiny)
      }
      const res = await ask(`/media/${m.id}/${size === 'full' ? 'original' : size}`)
      if (!res.ok) return null
      return size === 'full' ? whole(m, await res.blob()) : remember(key, await res.blob())
    })().finally(() => inflight.delete(key))
    inflight.set(key, p)
  }
  return p
}

/** The whole picture of a file this browser can't show itself (HEIC outside Safari). */
async function whole(m: Media, file: Blob) {
  const picture = await redrawn(file, m.name)
  return picture && keepMade(cacheKey(m.id, 'full'), picture)
}

/** The picture itself, for looking at it closely; doesn't push out what somebody looked at. */
export async function mediaBlob(m: Media, size: PreviewSize): Promise<Blob | null> {
  const turn = turnOf(m)
  if (turn) {
    const blob = await mediaBlob(unturned(m), size)
    return blob && turned(blob, turn, mostPixels())
  }
  if (handing.has(m.id) || (m.preview !== 'ok' && m.preview !== 'self')) {
    const src = await mediaSrc(m, size)
    return src ? (await fetch(src)).blob() : null
  }
  const res = await ask(`/media/${m.id}/${size}?keep=0`)
  return res.ok ? res.blob() : null
}

// one picture of a video, taken out of it on this device where something was found: kept nowhere else

let taking: Promise<unknown> = Promise.resolve()
/** The picture at that second; from its small version, of which only that part is loaded. */
export function frameBlob(m: Media, at: number): Promise<Blob | null> {
  const key = cacheKey(m.id, `at-${at}`)
  const take = async () => {
    const kept = await madeHere(key)
    if (kept) return kept
    const blob = await (await import('./videoWork')).pictureAt(await videoSource(m), at)
    if (blob) keepFrame(m.id, at, blob)
    return blob
  }
  // one after the other: many are asked for at once
  const next = taking.then(take).catch(() => null)
  taking = next
  return next
}
export const keepFrame = (id: string, at: number, blob: Blob) => keepMade(cacheKey(id, `at-${at}`), blob)
export const cachedFrame = (id: string, at: number) => urls.get(cacheKey(id, `at-${at}`))
export async function frameSrc(m: Media, at: number): Promise<string | null> {
  const known = cachedFrame(m.id, at)
  if (known) return known
  const blob = await frameBlob(m, at)
  return blob && (cachedFrame(m.id, at) ?? remember(cacheKey(m.id, `at-${at}`), blob))
}
/** A whole file if it is in this browser: nothing is loaded for it. */
async function here(id: string, what: 'original' | 'stream'): Promise<Blob | null> {
  const file = what === 'original' ? handing.get(id)?.file : undefined
  if (file) return file
  const res = await ask(`/device/file/${id}/${what}`)
  return res.ok ? res.blob() : null
}
/** The file itself: in this browser, else its address, so that only what is needed of it is loaded. */
const originalOf = async (m: Media): Promise<Blob | string> => (await here(m.id, 'original')) ?? fileUrl(m.id)
/** What a video is read from: its small version or the file, in this browser or else in the cloud. */
export const videoSource = async (m: Media): Promise<Blob | string> => (await here(m.id, 'stream')) ?? (await here(m.id, 'original')) ?? (m.props.video?.stream ? api(`/media/${m.id}/stream`) : fileUrl(m.id))

/** Safari shows HEIC itself (every browser on the iPhone is one). */
const showsHeic = () => /iphone|ipad/i.test(navigator.userAgent) || /^((?!chrome|android|edg|firefox).)*safari/i.test(navigator.userAgent)

/** The whole picture in the best form this browser can show (for zooming in). */
export async function fullSrc(m: Media): Promise<string | null> {
  if (mediaKind(m) !== 'image') return null
  return mediaSrc(m, isHeic(m) && !showsHeic() ? 'full' : 'original')
}

let keeping: Promise<void> = Promise.resolve()
/** Has the pictures of all laid maps in this browser before they are needed, the newest first; those no longer laid may go. */
export function keepSheets(): Promise<void> {
  return (keeping = keeping.then(async () => {
    let bytes = 0
    const most = Math.min(KEEP_SHEETS, limitNow() / 2)
    const laid = library().live.filter((m) => m.props.sheet && m.ready && (isPdf(m) || mediaKind(m) === 'image') && (bytes += m.size) <= most)
    await request('/device/laid', jsonBody(laid.map((m) => m.id)))
    if (!navigator.onLine || justArrived()) return
    for (const m of laid) {
      // one that has no preview yet or can't be read must not keep the others from coming
      for (const what of [1600, 'original']) await ask(`/media/${m.id}/${what}?fetch=1`)
      // decoded here first
      if (isHeic(m) && !showsHeic()) await mediaSrc(m, 'full').catch(() => null)
    }
    // offline or no room: next time
  }).catch(() => {}))
}

/** The file itself. Documents stay in this browser (`keep`). */
export async function mediaFile(m: Media, keep = m.size <= KEEP_FILE): Promise<Blob> {
  const file = handing.get(m.id)?.file
  if (file) return file
  if (m.props.written) {
    const text = await written?.(m.id)
    if (text !== undefined) return new Blob([text], { type: m.mime })
  }
  return (await request(`/media/${m.id}/original${keep ? '' : '?keep=0'}`)).blob()
}

const whereFrom = (id: string) => {
  const m = mediaOf(id)
  return m && sourceOf(m)
}
/** `copy`: under the name of that original (copies.ts). */
export const downloadUrl = (id: string, copy?: string) => api(`/media/${id}/original?download=1${copy ? `&copy=${encodeURIComponent(copy)}` : ''}`, whereFrom(id))
export const fileUrl = (id: string) => api(`/media/${id}/original`, whereFrom(id))
/** Where a video plays from, best first: what is in this browser, else its small version or the file in the cloud, of which the player only loads what is watched. */
export async function videoSources(m: Media): Promise<string[]> {
  const out: string[] = []
  for (const what of ['original', 'stream'] as const) {
    const key = cacheKey(m.id, what), blob = urls.has(key) ? null : await here(m.id, what)
    if (blob) remember(key, blob)
    if (urls.has(key)) out.push(urls.get(key)!)
  }
  return [...out, ...(m.props.video?.stream ? [api(`/media/${m.id}/stream`)] : []), ...(m.ready ? [fileUrl(m.id)] : [])]
}

export async function loadExif(id: string): Promise<ExifTag[]> {
  const waitingOp = ops.find((op) => op.id === id && op.kind === 'create')
  if (waitingOp?.kind === 'create') return waitingOp.body.exif ?? []
  return (await request(`/media/${id}/exif`)).json()
}
