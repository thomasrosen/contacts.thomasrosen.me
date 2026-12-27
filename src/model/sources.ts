import type * as Y from 'yjs'
import { uid } from './ids'

/*
 * Where a statement comes from: a document, photo, recording or table of the library, if known
 * with the spot in it, a fact, a web page, or own words. Any statement can have several.
 *
 * They are kept on the entry itself (a prop of a thing, or a whole thing like a connection), one
 * key per source (`source:<id>`, JSON), so that two added at the same time never collide.
 */

/** Where in a document: rectangles in percent of the page, seconds in a recording. */
export type SourceSpot = { page?: number; rects?: [x: number, y: number, w: number, h: number][]; start?: number }
export type Source = {
  id: string
  /** a file of the library */
  media?: string
  /** the words that say it there */
  words?: string
  at?: SourceSpot
  /** a fact of the address book */
  fact?: string
  /** a web page; `text` is its title then */
  url?: string
  /** own words, without a file */
  text?: string
  by: string
  added: number
}
type Entry = Y.Map<unknown>
const PREFIX = 'source:'
export const isSourceKey = (key: string) => key.startsWith(PREFIX)

export function sourcesOf(y: Entry | undefined): Source[] {
  const out: Source[] = []
  if (y)
    for (const [key, v] of y.entries())
      if (isSourceKey(key) && typeof v === 'string')
        try {
          out.push({ ...(JSON.parse(v) as Source), id: key.slice(PREFIX.length) })
        } catch {
          /* not one of ours */
        }
  return out.sort((a, b) => a.added - b.added)
}

/** The address of a web page as it can be opened, undefined for anything else (also `javascript:` and the like). */
export function pageUrl(typed: string): string | undefined {
  const s = typed.trim(), full = /^https?:\/\//i.test(s) ? s : /^(www\.|[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}\/)\S/i.test(s) ? `https://${s}` : ''
  if (!full || /\s/.test(full) || !URL.canParse(full)) return undefined
  return new URL(full).hostname.includes('.') ? full : undefined
}
/** Short enough to read: "example.org/anna". */
export const urlText = (url: string) => {
  const u = url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')
  return u.length > 80 ? `${u.slice(0, 79)}…` : u
}

export type NewSource = Omit<Source, 'id' | 'by' | 'added'>
/** Adds one (the same file with the same words only once) and gives its id. */
export function addSource(doc: Y.Doc, user: string, y: Entry, s: NewSource): string {
  const same = sourcesOf(y).find((x) => x.media === s.media && x.fact === s.fact && x.url === s.url && (x.words ?? '') === (s.words ?? '') && (x.text ?? '') === (s.text ?? ''))
  const id = same?.id ?? uid((x) => y.has(PREFIX + x))
  doc.transact(() => y.set(PREFIX + id, JSON.stringify({ ...s, by: user, added: same?.added ?? Date.now() })))
  return id
}
export function changeSource(doc: Y.Doc, y: Entry, id: string, change: Partial<NewSource>) {
  const s = sourcesOf(y).find((x) => x.id === id)
  if (!s) return
  const { id: _, ...rest } = { ...s, ...change }
  doc.transact(() => y.set(PREFIX + id, JSON.stringify(rest)))
}
export const removeSource = (doc: Y.Doc, y: Entry, id: string) => doc.transact(() => y.delete(PREFIX + id))
/** People and organisations have their sources on their fields: of those on the whole one, only what is on no field. */
export function looseSources(t: Entry | undefined): Source[] {
  const same = (s: Source) => JSON.stringify([s.media, s.fact, s.url, s.media || s.fact || s.url ? '' : s.text]), props = t?.get('props') as Y.Map<Entry> | undefined
  const known = new Set([...(props?.values() ?? [])].filter((p) => !p.get('deletedAt')).flatMap(sourcesOf).map(same))
  return sourcesOf(t).filter((s) => !known.has(same(s)))
}
/** For copies of an entry (merged contacts). */
export const copySources = (from: Entry, to: Entry) => {
  for (const [key, v] of from.entries()) if (isSourceKey(key)) to.set(key, v)
}
