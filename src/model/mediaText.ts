import { tr } from '../i18n'
import { useSyncExternalStore } from 'react'
import * as Y from 'yjs'
import type { MediaLink, MediaProps, MediaText, MediaTextRow, TextPart } from './media'
import { addWritten, hasPendingFiles, mediaOf, onMediaText, onWritten, send, uploadOf } from './mediaStore'
import { uid } from './ops'
import { fold } from './text'
import { reasonOf, type SendError } from './transfer'
import { FIELD, seedUpdate, textIn, withoutMarks, type TextVersion } from './writtenText'

/*
 * Text that belongs to a file of the library, on this device (the server: src/server/mediaText.ts).
 *
 * - read:    what a PDF, a picture or a recording says (`setMediaText`), found by the search
 * - written: a text people edit together (`openText`), a Yjs document of its own per file, so that
 *            long ones are not part of the address book
 * All of it is kept in IndexedDB, so searching and writing work offline; changes are sent later.
 */

const DB = 'mediaTexts'
const SINCE_KEY = 'mediaTextSince'

type Row = {
  id: string
  seq: number
  by: string
  parts?: TextPart[]
  state?: Uint8Array
  /** changes the server does not have yet */
  unsent?: Uint8Array
  partsUnsent?: boolean
}

const rows = new Map<string, Row>()
/** what `state` says, and how it is searched */
const plain = new Map<string, { row: Row; text: string }>(), folded = new Map<string, { row: Row; parts: string[] }>()

let version = 0
const listeners = new Set<() => void>()
let queued = false
const notify = () => {
  version++
  if (queued) return
  queued = true
  setTimeout(() => {
    queued = false
    listeners.forEach((f) => f())
  }, 50)
}
/** Re-renders when any text changes. */
export const useMediaTexts = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => void listeners.delete(f)
    },
    () => version,
  )

// ---------------------------------------------------------------- on the device

let dbp: Promise<IDBDatabase | null> | null = null
const db = () =>
  (dbp ??= new Promise((resolve) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => void req.result.createObjectStore('texts', { keyPath: 'id' })
    req.onsuccess = () => {
      // signing out deletes it
      req.result.onversionchange = () => req.result.close()
      resolve(req.result)
    }
    req.onerror = () => resolve(null)
  }))
async function keep(row: Row) {
  rows.set(row.id, row)
  notify()
  const d = await db()
  if (!d) return
  await new Promise<void>((done) => {
    const tx = d.transaction('texts', 'readwrite')
    tx.objectStore('texts').put(row)
    tx.oncomplete = tx.onerror = tx.onabort = () => done()
  })
}

let loaded: Promise<void> | null = null
export const loadTexts = () =>
  (loaded ??= (async () => {
    const d = await db()
    if (d)
      await new Promise<void>((done) => {
        const req = d.transaction('texts').objectStore('texts').getAll() as IDBRequest<Row[]>
        req.onsuccess = () => {
          for (const r of req.result) if (!rows.has(r.id)) rows.set(r.id, r)
          done()
        }
        req.onerror = () => done()
      })
    if (!rows.size) localStorage.removeItem(SINCE_KEY)
    notify()
  })())

// ---------------------------------------------------------------- reading

/** The text people wrote; undefined when nobody did. */
export function writtenText(id: string): string | undefined {
  const row = rows.get(id)
  if (!row?.state) return undefined
  const known = plain.get(id)
  if (known?.row === row) return known.text
  const text = textIn(row.state)
  plain.set(id, { row, text })
  return text
}
/** Everything known to be in a file: what was written by hand goes before what was read. */
export function textNow(id: string): MediaText | undefined {
  const row = rows.get(id), text = writtenText(id)
  if (text !== undefined) return { by: '', parts: [{ text }] }
  return row?.parts ? { by: row.by, parts: row.parts } : undefined
}
/** Every text people write, with its id, and a number that changes with any of them. */
export const writtenTexts = (): [string, string][] => [...rows.keys()].flatMap((id) => { const text = writtenText(id); return text === undefined ? [] : [[id, text]] })
export const textsVersion = () => version
export const mediaTextOf = (id: string) => loadTexts().then(() => textNow(id))
/** Who or what read it, '' when nobody did yet. */
export const hasText = (id: string) => rows.get(id)?.by ?? ''
export const textsLoaded = () => loaded

function foldedParts(id: string) {
  const row = rows.get(id)
  if (!row) return []
  const known = folded.get(id)
  if (known?.row === row) return known.parts
  const parts = (textNow(id)?.parts ?? []).map((p) => fold(withoutMarks(p.text)))
  folded.set(id, { row, parts })
  return parts
}
/** Files whose text has every word, and the part (page, line, sentence) with the first of them. */
export function searchTexts(query: string): Map<string, number> {
  const words = fold(query).split(/\s+/).filter(Boolean), out = new Map<string, number>()
  if (!words.length) return out
  for (const id of rows.keys()) {
    const parts = foldedParts(id)
    if (!words.every((w) => parts.some((p) => p.includes(w)))) continue
    const best = parts.map((p, i) => [words.filter((w) => p.includes(w)).length, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])[0]
    out.set(id, best[1])
  }
  return out
}
/** Same as `searchTexts`, with what is still being loaded. */
export const searchText = (query: string) => loadTexts().then(() => [...searchTexts(query)].map(([id, part]) => ({ id, part })))

// ---------------------------------------------------------------- what was read in a file

/** Stores what is in a file; an empty list means that nothing is. */
export async function setMediaText(id: string, text: MediaText) {
  await loadTexts()
  await keep({ ...(rows.get(id) ?? { id, seq: 0 }), by: text.by, parts: text.parts, partsUnsent: true })
  flushSoon()
}

// ---------------------------------------------------------------- writing

let writer = ''
/** Who uses this device: their name stands with what they write. */
export const setWriter = (user: string) => void (writer = user)

/** What a text said before, the newest first; only asked for when somebody wants to see it. */
export const textVersions = async (id: string) => ((await (await send(`/media/${id}/history`)).json()) as { versions: TextVersion[] }).versions

/** A new text, on this device at once. Gives its id. */
export async function addText({ id = uid((x) => !!mediaOf(x)), name, text = '', mime = 'text/markdown', by, props = {}, links = [] }: { id?: string; name: string; text?: string; mime?: string; by: string; props?: MediaProps; links?: MediaLink[] }): Promise<string> {
  await loadTexts()
  await keep({ id, seq: 0, by: '', state: seedUpdate(id, text) })
  await addWritten(id, { by, at: Date.now(), name, mime, size: new TextEncoder().encode(text).byteLength, hash: id, props: { ...(by ? { madeBy: [by] } : {}), ...props }, links, text })
  return id
}

/** Puts a whole text into it, as one change. */
export async function setText(id: string, text: string) {
  const o = await openText(id)
  o.text.doc!.transact(() => {
    o.text.delete(0, o.text.length)
    o.text.insert(0, text)
  })
  o.close()
}

type Open = { doc: Y.Doc; users: number }
const open = new Map<string, Open>()

/**
 * The text of a file to edit. `seed`: what the file itself says; it is the beginning when nobody
 * wrote in it yet. Call `close` when it is not shown any more.
 */
export async function openText(id: string, seed?: () => Promise<string>): Promise<{ text: Y.Text; close: () => void }> {
  await loadTexts()
  let o = open.get(id)
  if (!o) {
    const doc = new Y.Doc()
    o = { doc, users: 0 }
    open.set(id, o)
    const row = rows.get(id)
    if (row?.state) Y.applyUpdate(doc, row.state, 'stored')
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === 'stored') return
      const now = rows.get(id) ?? { id, seq: 0, by: '' }
      const sent = origin === 'server'
      void keep({ ...now, state: Y.encodeStateAsUpdate(doc), ...(sent ? {} : { unsent: now.unsent ? Y.mergeUpdates([now.unsent, update]) : update }) })
      if (!sent) flushSoon()
    })
    if (!row?.state && seed) {
      const text = await seed().catch(() => '')
      if (text && !rows.get(id)?.state) Y.applyUpdate(doc, seedUpdate(id, text))
    }
  }
  o.users++
  const mine = o
  let closed = false
  return {
    text: o.doc.getText(FIELD),
    close: () => {
      if (closed) return
      closed = true
      mine.users--
      setTimeout(() => {
        if (mine.users || open.get(id) !== mine) return
        open.delete(id)
        mine.doc.destroy()
      }, 1000)
    },
  }
}

/** A change from the server, into the open document or what is stored. */
function merge(row: Row, update: Uint8Array): Uint8Array {
  const o = open.get(row.id)
  if (o) {
    Y.applyUpdate(o.doc, update, 'server')
    return Y.encodeStateAsUpdate(o.doc)
  }
  if (!row.state) return update
  const doc = new Y.Doc()
  Y.applyUpdate(doc, row.state)
  Y.applyUpdate(doc, update)
  const state = Y.encodeStateAsUpdate(doc)
  doc.destroy()
  return state
}

// ---------------------------------------------------------------- with the server

const bytesOf = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

function take(t: MediaTextRow) {
  const now = rows.get(t.media) ?? { id: t.media, seq: 0, by: '' }
  const update = t.state ?? t.update
  // nothing at all: the text is gone, it is kept elsewhere now
  const state = update ? merge(now, bytesOf(update)) : t.by || t.parts || now.unsent ? now.state : undefined
  const read = now.partsUnsent || (t.update && !t.parts) ? { by: now.by, parts: now.parts } : { by: t.by, parts: t.parts ?? now.parts }
  // `rows` again: the open document stored itself meanwhile
  void keep({ ...now, ...rows.get(t.media), ...read, state, seq: t.seq })
}

let pulling: Promise<void> | null = null
/** Every text that changed since this device was last here. */
export const pullTexts = (): Promise<void> =>
  (pulling ??= (async () => {
    await loadTexts()
    for (let more = true; more; ) {
      const since = Number(localStorage.getItem(SINCE_KEY)) || 0
      const page = (await (await send(`/media/texts?since=${since}`)).json()) as { texts: MediaTextRow[]; until: number; more: boolean }
      for (const t of page.texts) take(t)
      localStorage.setItem(SINCE_KEY, String(page.until))
      more = page.more
    }
  })()
    .catch(() => {})
    .finally(() => (pulling = null)))

onWritten(async (id) => {
  await loadTexts()
  return writtenText(id)
})
onMediaText((t) => {
  void loadTexts().then(() => {
    const since = Number(localStorage.getItem(SINCE_KEY)) || 0
    // something was missed, or it was too long to be sent around
    if (t.more || t.seq > since + 1) return pullTexts()
    take(t)
    if (t.seq > since) localStorage.setItem(SINCE_KEY, String(t.seq))
  })
})

let timer: ReturnType<typeof setTimeout> | undefined
let retry = 2000
function flushSoon(ms = 700) {
  clearTimeout(timer)
  timer = setTimeout(() => void flushTexts(), ms)
}
let flushing: Promise<void> | null = null
/** why the text of a file was not sent yet */
const faults = new Map<string, string>()
export const textFault = (id: string) => faults.get(id)
/** Sends what is waiting. The file's entry has to be there first: until then it is refused and tried again. */
export const flushTexts = (): Promise<void> =>
  (flushing ??= (async () => {
    await loadTexts()
    if (!navigator.onLine) return
    let again = false
    for (const { id } of [...rows.values()].filter((r) => r.unsent || r.partsUnsent)) {
      const row = rows.get(id)!
      try {
        if (row.unsent) {
          await send(`/media/${id}/text?by=${encodeURIComponent(writer)}`, { method: 'POST', body: row.unsent as BodyInit, headers: { 'content-type': 'application/octet-stream' } })
          const now = rows.get(id)!
          // typed meanwhile: that is still to be sent (sending something twice does no harm)
          await keep({ ...now, unsent: now.unsent === row.unsent ? undefined : now.unsent })
          again ||= now.unsent !== row.unsent
        }
        if (row.partsUnsent) {
          await send(`/media/${id}/text`, { method: 'PUT', body: JSON.stringify({ by: row.by, parts: row.parts }), headers: { 'content-type': 'application/json' } })
          const now = rows.get(id)!
          await keep({ ...now, partsUnsent: now.parts === row.parts ? undefined : now.partsUnsent })
        }
        retry = 2000
        faults.delete(id)
      } catch (err) {
        const { status } = err as SendError
        // refused for good
        if (status === 413 || status === 400) await keep({ ...rows.get(id)!, unsent: undefined, partsUnsent: undefined })
        // what was found in a file that is gone for good
        else if (status === 404 && !row.unsent && !mediaOf(id)) await keep({ ...rows.get(id)!, partsUnsent: undefined })
        else {
          again = true
          // no entry yet: that comes first
          if (status !== 404 || uploadOf(id) === undefined) faults.set(id, reasonOf(err))
          notify()
          retry = Math.min(retry * 2, 120_000)
        }
      }
    }
    if (again) flushSoon(retry)
  })().finally(() => (flushing = null)))

const waiting = () => [...rows.values()].filter((r) => r.unsent || r.partsUnsent)
export const pendingTexts = () => waiting().flatMap((r) => [...(r.unsent ? [tr('unsent.text')] : []), ...(r.partsUnsent ? [tr('unsent.found-text')] : [])].map((what) => ({ id: r.id, name: mediaOf(r.id)?.name ?? tr('unsent.file'), what })))
/** Stores them again, in case they are not on this device; false: they can't be stored here. */
export async function keepTexts(): Promise<boolean> {
  const list = waiting(), d = await db()
  if (!list.length) return true
  if (!d) return false
  return new Promise((resolve) => {
    const tx = d.transaction('texts', 'readwrite')
    for (const row of list) tx.objectStore('texts').put(row)
    tx.oncomplete = () => resolve(true)
    tx.onerror = tx.onabort = () => resolve(false)
  })
}

/** Files or their texts that are only on this device yet. */
export const hasUnsentFiles = () => hasPendingFiles() || waiting().length > 0
