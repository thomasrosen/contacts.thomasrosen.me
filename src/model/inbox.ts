import type * as Y from 'yjs'
import { originalsIn } from './copies'
import { duplicates, type Duplicate } from './duplicates'
import { redundantSiblings, sortedKinLinks } from './kinship'
import type { Media } from './media'
import { getThing, kindOf, linkOf } from './ops'
import { redundantOrgLinks, vagueOrgLinks } from './orgCleanup'
import { lonelyPlaces, placeTwins, type Twins } from './placeTidy'
import { getRoots, KIND, type Noted } from './schema'

/*
 * Notifications: everything the app suggests to tidy up, in one list. What there is to suggest is found
 * anew each time and never stored; it is gone as soon as it is no longer true. In the address book only
 * stands since when a suggestion is known and what somebody did about it (`inbox`): it counts for
 * everybody, nothing of it is ever deleted, and with `for` it could be for some people only.
 */

export const SORTS = ['double', 'kin', 'org', 'place', 'copies', 'date'] as const
export type Sort = (typeof SORTS)[number]
/** `ids`: the entries, connections or files it is about. `twice`: a connection that others say already. `twins`: two spellings of one place. */
export type Suggestion = { key: string; sort: Sort; ids: string[]; /** when what it is about changed last */ at: number; double?: Duplicate; twice?: boolean; twins?: Twins }
export type Item = Suggestion & { since: number }

const changed = (doc: Y.Doc, id: string) => {
  const t = getThing(doc, id)
  return Number(t?.get('updatedAt') ?? t?.get('createdAt')) || 0
}
const make = (doc: Y.Doc, sort: Sort, ids: string[], more: Partial<Suggestion> = {}): Suggestion => ({ key: `${sort}:${[...ids].sort().join('|')}`, sort, ids, at: Math.max(0, ...ids.map((x) => changed(doc, x))), ...more })

/** Entries that are probably there twice. */
export const doublesIn = (doc: Y.Doc) => duplicates(doc).found.map((d) => make(doc, 'double', d.ids, { double: d }))
/** Places written in two ways, and places something is kept about that no address lies in any more (placeTidy.ts). */
export const placesToTidy = (doc: Y.Doc): Suggestion[] => [
  ...placeTwins(doc).map((twins): Suggestion => ({ key: `place:${twins.key}`, sort: 'place', ids: [], at: 0, twins })),
  ...lonelyPlaces(doc).map((p) => make(doc, 'place', [p.id])),
]
/** What the address book itself gives. */
export function tidyBook(doc: Y.Doc): Suggestion[] {
  const kin = sortedKinLinks(doc), known = new Set([...kin.redundant, ...redundantSiblings(doc)].map(({ l }) => l.id)), double = redundantOrgLinks(doc).map(({ l }) => l.id)
  return [
    ...doublesIn(doc),
    ...kin.vague.filter((l) => !known.has(l.id)).map((l) => make(doc, 'kin', [l.id])),
    ...[...known].map((id) => make(doc, 'kin', [id], { twice: true })),
    ...vagueOrgLinks(doc).filter((l) => !double.includes(l.id)).map((l) => make(doc, 'org', [l.id])),
    ...double.map((id) => make(doc, 'org', [id], { twice: true })),
    ...placesToTidy(doc),
  ]
}
/** What the library gives: files with several originals, and photos of which another one knows the date better. */
export function tidyFiles(doc: Y.Doc, copies: Media[], dated: [Media, string][]): Suggestion[] {
  return [
    ...copies.flatMap((m) => {
      const all = originalsIn(m)
      // one more of them is something new
      return all.length > 1 && !m.deletedAt ? [make(doc, 'copies', [m.id, ...all.slice(1).map((o) => o.id)], { ids: [m.id], at: Math.max(...all.map((o) => o.at)) })] : []
    }),
    ...dated.map(([m, from]) => make(doc, 'date', [m.id, from], { ids: [m.id, from], at: m.updatedAt })),
  ]
}

/** Something that was done and is found once more after this: it is there again. */
const AGAIN = 60_000
const isOpen = (n: Noted | undefined, now: number) => !n?.how || (n.how === 'done' && now - (n.at ?? 0) > AGAIN)
/** Those nobody has answered yet, the newest first. */
export function openItems(doc: Y.Doc, found: Suggestion[], now = Date.now()): Item[] {
  const { inbox } = getRoots(doc)
  return found
    .flatMap((s) => {
      const n = inbox.get(s.key)
      return isOpen(n, now) ? [{ ...s, since: n?.how ? Math.max(n.at ?? 0, s.at) : (n?.since ?? Math.min(now, s.at || now)) }] : []
    })
    .sort((a, b) => b.since - a.since || (b.double?.score ?? 0) - (a.double?.score ?? 0) || (a.key < b.key ? -1 : 1))
}
/** Remembers since when those are known that were never seen before. */
export function noteItems(doc: Y.Doc, items: Item[]) {
  const { inbox } = getRoots(doc), fresh = items.filter((i) => !inbox.has(i.key))
  if (fresh.length) doc.transact(() => fresh.forEach((i) => inbox.set(i.key, { since: i.since })))
}
/** Somebody skipped it (it never comes back by itself), did it, or takes that back (`how` undefined). */
export function answer(doc: Y.Doc, by: string, key: string, how?: Noted['how'], since = Date.now()) {
  const { inbox } = getRoots(doc), n = inbox.get(key), kept = { since: n?.since ?? since, ...(n?.for ? { for: n.for } : {}) }
  inbox.set(key, how ? { ...kept, how, by, at: Date.now() } : kept)
}

export type Past = { key: string; sort: Sort; ids: string[] } & Noted
/** What was skipped or done, the latest first. */
export const pastItems = (doc: Y.Doc): Past[] =>
  [...getRoots(doc).inbox.entries()]
    .flatMap(([key, n]) => {
      const at = key.indexOf(':'), sort = key.slice(0, at) as Sort
      return n.how && SORTS.includes(sort) ? [{ key, sort, ids: key.slice(at + 1).split('|'), ...n }] : []
    })
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))

/** The entries of the address book it is about: of a connection its two ends. */
export function endsOf(doc: Y.Doc, ids: string[]): string[] {
  return ids.flatMap((id) => {
    const t = getThing(doc, id)
    if (!t) return []
    if (kindOf(t) !== KIND.link) return [id]
    const l = linkOf(id, t)
    return [l.from, l.to]
  })
}
