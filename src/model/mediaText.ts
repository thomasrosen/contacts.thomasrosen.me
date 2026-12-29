import { useSyncExternalStore } from 'react'
import * as Y from 'yjs'
import { beforeLeaving, jsonBody, onServer, request } from '../browser/page'
import type { Media, MediaLink, MediaProps, MediaText, MediaTextRow, TextPart } from './media'
import { addWritten, flushMedia, mediaOf, onMediaText } from './mediaStore'
import { onWritten } from './mediaPictures'
import { uid } from './ops'
import { fold } from './text'
import type { SendError } from './transfer'
import { FIELD, seedUpdate, textIn, withoutMarks, type TextVersion } from './writtenText'

/*
 * Text that belongs to a file of the library, on this page (the server: src/server/mediaText.ts).
 *
 * - read:    what a PDF, a picture or a recording says (`setMediaText`), found by the search
 * - written: a text people edit together (`openText`), a Yjs document of its own per file, so that
 *            long ones are not part of the address book
 * All of it is in memory, so searching is quick. The server of this browser keeps it; changes are
 * handed to it at once, and it sends them to the cloud.
 */

type Row = {
  id: string
  seq: number
  by: string
  parts?: TextPart[]
  state?: Uint8Array
  /** changes this browser's server does not have yet */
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

function keep(row: Row) {
  rows.set(row.id, row)
  notify()
}

let loaded: Promise<void> | null = null
/** Reads what this browser has (once). */
export const loadTexts = () => (loaded ??= pullTexts())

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
/** What a model read or heard in it, also when people wrote their own text. */
export const partsOf = (id: string): MediaText | undefined => { const row = rows.get(id); return row?.parts && { by: row.by, parts: row.parts } }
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
  keep({ ...(rows.get(id) ?? { id, seq: 0 }), by: text.by, parts: text.parts, partsUnsent: true })
  await flushTexts()
}

// ---------------------------------------------------------------- writing

let writer = ''
/** Who uses this device: their name stands with what they write. */
export const setWriter = (user: string) => void (writer = user)

/** What a text said before, the newest first; only asked for when somebody wants to see it. */
export const textVersions = async (id: string) => ((await (await request(`/media/${id}/history`)).json()) as { versions: TextVersion[] }).versions

let linked = (_: Media, text: string) => text
/** Links what a new transcript names (documents.ts). */
export const onTranscript = (f: typeof linked) => void (linked = f)

/** A new text, on this device at once. Gives its id. */
export async function addText({ id = uid((x) => !!mediaOf(x)), name, text = '', mime = 'text/markdown', by, props = {}, links = [] }: { id?: string; name: string; text?: string; mime?: string; by: string; props?: MediaProps; links?: MediaLink[] }): Promise<string> {
  await loadTexts()
  const at = Date.now(), all = { ...(by ? { madeBy: [by] } : {}), ...props }
  if (props.transcriptOf) text = linked({ id, name, mime, size: 0, hash: id, createdAt: at, createdBy: by, props: all, links } as unknown as Media, text)
  keep({ id, seq: 0, by: '', state: seedUpdate(id, text) })
  await addWritten(id, { by, at, name, mime, size: new TextEncoder().encode(text).byteLength, hash: id, props: all, links, text })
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
      keep({ ...now, state: Y.encodeStateAsUpdate(doc), ...(sent ? {} : { unsent: now.unsent ? Y.mergeUpdates([now.unsent, update]) : update }) })
      if (!sent) void flushTexts()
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
  keep({ ...now, ...rows.get(t.media), ...read, state, seq: t.seq })
}

/** up to where this page has everything */
let since = 0
let pulling: Promise<void> | null = null
/** Every text that changed since the last time. */
export const pullTexts = (): Promise<void> =>
  (pulling ??= (async () => {
    for (let more = true; more; ) {
      const page = (await (await request(`/media/texts?since=${since}`)).json()) as { texts: MediaTextRow[]; until: number; more: boolean }
      for (const t of page.texts) take(t)
      since = page.until
      more = page.more
    }
  })()
    .catch((err) => console.error('texts', err))
    .finally(() => (pulling = null)))
onServer('ready', () => loaded && void pullTexts())

onWritten(async (id) => {
  await loadTexts()
  return writtenText(id)
})
onMediaText((t) => {
  if (!loaded) return
  void loaded.then(() => {
    // something was missed, or it was too long to be sent around
    if (t.more || t.seq > since + 1) return pullTexts()
    take(t)
    if (t.seq > since) since = t.seq
  })
})

let flushing: Promise<void> | null = null
/** Hands over what this browser's server does not have. The file's entry has to be there first. */
export const flushTexts = (): Promise<void> =>
  (flushing ??= (async () => {
    await loadTexts()
    await flushMedia()
    for (let row = waiting(); row; row = waiting()) {
      const { id, unsent, parts } = row, { path, init } = asking(row)
      const over = (more: Partial<Row>) => keep({ ...rows.get(id)!, ...more })
      try {
        if (unsent) {
          await request(path, init)
          // typed meanwhile: that is still to be handed over (doing it twice does no harm)
          if (rows.get(id)!.unsent === unsent) over({ unsent: undefined })
        } else {
          await request(path, init)
          if (rows.get(id)!.parts === parts) over({ partsUnsent: undefined })
        }
      } catch (err) {
        // refused for good: too long, or its file is gone
        console.error('text', id, (err as SendError).status ?? err)
        over(unsent ? { unsent: undefined } : { partsUnsent: undefined })
      }
    }
  })().finally(() => (flushing = null)))

const waiting = () => [...rows.values()].find((r) => r.unsent || r.partsUnsent)
const asking = ({ id, unsent, by, parts }: Row) =>
  unsent
    ? { path: `/media/${id}/text?by=${encodeURIComponent(writer)}`, init: { method: 'POST', body: unsent as Uint8Array<ArrayBuffer>, headers: { 'content-type': 'application/octet-stream' } } }
    : { path: `/media/${id}/text`, init: { ...jsonBody({ by, parts }), method: 'PUT' } }
beforeLeaving(() => [...rows.values()].flatMap((r) => [...(r.unsent ? [asking(r)] : []), ...(r.partsUnsent ? [asking({ ...r, unsent: undefined })] : [])]))
