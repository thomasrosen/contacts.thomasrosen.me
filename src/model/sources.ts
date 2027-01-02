import type * as Y from 'yjs'
import { uid } from './ids'

/*
 * Where a statement comes from: a document, photo, recording or table of the library, if known
 * with the spot in it, a fact, somebody who said it, a web page, or own words. Any statement can have several.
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
  /** somebody of the address book who said it; `text`: when or how */
  person?: string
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
  const same = sourcesOf(y).find((x) => x.media === s.media && x.fact === s.fact && x.person === s.person && x.url === s.url && (x.words ?? '') === (s.words ?? '') && (x.text ?? '') === (s.text ?? ''))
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
const PARTS = ['media', 'fact', 'person', 'url', 'text', 'words', 'at'] as const
/** Where one source stands: the same one can be on several fields. */
export type SourceCopy = { y: Entry; id: string }
/** Everything of a source as it is after editing. On its copies, what was different there (their own words) stays, unless it is another file, fact or person now. */
export function editSource(doc: Y.Doc, copies: SourceCopy[], was: Source, next: NewSource) {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const other = was.media !== next.media || was.fact !== next.fact || was.person !== next.person
  const changed = PARTS.filter((k) => !same(was[k], next[k]))
  if (changed.length)
    doc.transact(() => {
      for (const { y, id } of copies) {
        const s = sourcesOf(y).find((x) => x.id === id)
        if (s) changeSource(doc, y, id, Object.fromEntries((other ? PARTS : changed.filter((k) => same(s[k], was[k]))).map((k) => [k, next[k]])))
      }
    })
}
/** What is left empty is gone; with other words or on another page, the rectangles that were marked are wrong. */
export function tidySource(s: NewSource, was?: NewSource): NewSource {
  const text = s.text?.trim(), words = s.words?.trim(), { page, start } = s.at ?? {}
  const rects = !was || (was.words === words && was.at?.page === page) ? s.at?.rects : undefined
  return {
    ...(s.media ? { media: s.media } : {}),
    ...(s.fact ? { fact: s.fact } : {}),
    ...(s.person ? { person: s.person } : {}),
    ...(s.url ? { url: s.url } : {}),
    ...(text ? { text } : {}),
    ...(words ? { words } : {}),
    ...(page || start !== undefined || rects ? { at: { ...(page ? { page } : {}), ...(rects ? { rects } : {}), ...(start !== undefined ? { start } : {}) } } : {}),
  }
}
export const removeSource = (doc: Y.Doc, y: Entry, id: string) => doc.transact(() => y.delete(PREFIX + id))
/** People and organisations have their sources on their fields: of those on the whole one, only what is on no field. */
export function looseSources(t: Entry | undefined): Source[] {
  const same = (s: Source) => JSON.stringify([s.media, s.fact, s.person, s.url, s.media || s.fact || s.person || s.url ? '' : s.text]), props = t?.get('props') as Y.Map<Entry> | undefined
  const known = new Set([...(props?.values() ?? [])].filter((p) => !p.get('deletedAt')).flatMap(sourcesOf).map(same))
  return sourcesOf(t).filter((s) => !known.has(same(s)))
}
/** For copies of an entry (merged contacts). */
export const copySources = (from: Entry, to: Entry) => {
  for (const [key, v] of from.entries()) if (isSourceKey(key)) to.set(key, v)
}
