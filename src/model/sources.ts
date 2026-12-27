import type * as Y from 'yjs'
import { uid } from './ids'

/*
 * Where a statement comes from: a document, photo, recording or table of the library, if known
 * with the spot in it, a fact, or own words. Any statement can have several.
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

export type NewSource = Omit<Source, 'id' | 'by' | 'added'>
/** Adds one (the same file with the same words only once) and gives its id. */
export function addSource(doc: Y.Doc, user: string, y: Entry, s: NewSource): string {
  const same = sourcesOf(y).find((x) => x.media === s.media && x.fact === s.fact && (x.words ?? '') === (s.words ?? '') && (x.text ?? '') === (s.text ?? ''))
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
/** For copies of an entry (merged contacts). */
export const copySources = (from: Entry, to: Entry) => {
  for (const [key, v] of from.entries()) if (isSourceKey(key)) to.set(key, v)
}
