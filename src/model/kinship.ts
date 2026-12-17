import type * as Y from 'yjs'
import { parseBirthday } from './dashboard'
import { categoryOf, displayName, getThing, kindOf, liveCategories, liveLinks, propsOf, propValue, setLinkCategory, setVal, val, type CategoryInfo, type FamilyKind, type Link } from './ops'
import { KIND } from './schema'

/*
 * Family connections, by what their category means for the family (its `family` field, see
 * FamilyKind): parent / child (directed), siblings, and "relative" ones that don't say how. Siblings
 * follow from a shared parent, so a sibling connection is only needed while the parents aren't in
 * the address book.
 */

/** The live categories of one family kind. */
export const familyCategories = (doc: Y.Doc, kind: FamilyKind) => liveCategories(doc).filter((c) => c.family === kind)

/**
 * The categories to say "parent and child" with: those of kind parent, and those of kind child
 * that aren't just the reverse of one of them.
 */
export function parentCategories(doc: Y.Doc): CategoryInfo[] {
  const parents = familyCategories(doc, 'parent')
  return [...parents, ...familyCategories(doc, 'child').filter((c) => !parents.some((p) => p.reverse?.id === c.id))]
}

/** The parent in a connection that says so (a parent kind from its start, a child kind from its end), else null. */
export function parentIn(doc: Y.Doc, l: Link): string | null {
  if (l.dir === 'both') return null
  const family = categoryOf(doc, l.category).family
  if (family !== 'parent' && family !== 'child') return null
  const [start, end] = l.dir === 'ab' ? [l.from, l.to] : [l.to, l.from]
  return family === 'parent' ? start : end
}

export const isSibling = (doc: Y.Doc, l: Link) => categoryOf(doc, l.category).family === 'sibling'

/** Person → their parents (by live parent / child connections). */
export function parentsByChild(doc: Y.Doc): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  for (const l of liveLinks(doc)) {
    const parent = parentIn(doc, l)
    if (!parent) continue
    const child = parent === l.from ? l.to : l.from
    out.set(child, new Set([...(out.get(child) ?? []), parent]))
  }
  return out
}

export const birthYear = (doc: Y.Doc, id: string) => {
  const p = propsOf(getThing(doc, id), 'date').find(([, p]) => String(p.get('label') ?? '').toLowerCase() === 'geburtstag' && propValue(p).trim())
  return (p && parseBirthday(propValue(p[1]).trim())?.y) || undefined
}

/** A guess what a vague "related" connection is: parent (older one first), sibling, or nothing. */
export type KinGuess = { kind: 'parent'; parent: string } | { kind: 'sibling' } | null

export function guessKin(doc: Y.Doc, a: string, b: string): KinGuess {
  const ya = birthYear(doc, a), yb = birthYear(doc, b)
  if (ya && yb) {
    const gap = Math.abs(ya - yb)
    if (gap >= 15 && gap <= 55) return { kind: 'parent', parent: ya < yb ? a : b }
    const fa = val(getThing(doc, a), 'familyName').trim().toLowerCase()
    if (gap <= 12 && fa && fa === val(getThing(doc, b), 'familyName').trim().toLowerCase()) return { kind: 'sibling' }
  }
  return null
}

/** The connections between two people that only say "related" (category of kind relative). */
export function vagueKinLinks(doc: Y.Doc): Link[] {
  return liveLinks(doc).filter((l) => categoryOf(doc, l.category).family === 'relative' && kindOf(getThing(doc, l.from)) === KIND.person && kindOf(getThing(doc, l.to)) === KIND.person)
}

/** Sibling connections that are already given by a shared parent. */
export type RedundantSibling = { l: Link; shared: string[]; half: boolean }

export function redundantSiblings(doc: Y.Doc): RedundantSibling[] {
  const parents = parentsByChild(doc)
  const out: RedundantSibling[] = []
  for (const l of liveLinks(doc)) {
    if (!isSibling(doc, l)) continue
    const pa = parents.get(l.from), pb = parents.get(l.to)
    if (!pa || !pb) continue
    const shared = [...pa].filter((p) => pb.has(p))
    if (!shared.length) continue
    out.push({ l, shared, half: shared.length < Math.max(pa.size, pb.size) })
  }
  return out.sort((x, y) => displayName(getThing(doc, x.shared[0])).localeCompare(displayName(getThing(doc, y.shared[0])), 'de'))
}

/** Turn a connection into "parent is parent of the other end", with a category of kind parent or child. */
export function makeParent(doc: Y.Doc, user: string, l: Link, parent: string, cat: CategoryInfo) {
  const start = cat.family === 'child' ? (parent === l.from ? l.to : l.from) : parent
  doc.transact(() => {
    setVal(doc, user, l.t, 'category', cat.id)
    setVal(doc, user, l.t, 'dir', start === l.from ? 'ab' : 'ba')
  })
}

export const makeSibling = (doc: Y.Doc, user: string, l: Link, cat: string) => setLinkCategory(doc, user, l, cat)
