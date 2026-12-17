import type * as Y from 'yjs'
import { parseBirthday } from './dashboard'
import { categoryOf, displayName, getThing, kindOf, liveCategories, liveLinks, propsOf, propValue, setLinkCategory, setVal, val, type CategoryInfo, type Link } from './ops'
import { KIND } from './schema'

/*
 * Family connections: who is whose parent ("ist Elternteil von", category `parent`, directed),
 * siblings (`sibling`), and connections that only say "related" without how. Siblings follow from a
 * shared parent, so a sibling connection is only needed while the parents aren't in the address book.
 */

export const PARENT = 'parent'
export const SIBLING = 'sibling'

/** Categories that only say "related" (by their name), not how: the ones to sort out. */
export function vagueKinCategories(doc: Y.Doc): CategoryInfo[] {
  return liveCategories(doc).filter((c) => c.id !== PARENT && c.id !== SIBLING && c.id !== categoryOf(doc, PARENT).reverse?.id && (!c.fromKinds.length || c.fromKinds.includes('person')) && /verwandt|familie/i.test([c.label, c.labelPast].join(' ')))
}

/** The parent in a connection that says so ("ist Elternteil von" one way, or its reverse "ist Kind von"), else null. */
export function parentIn(doc: Y.Doc, l: Link): string | null {
  if (l.dir === 'both') return null
  const [start, end] = l.dir === 'ab' ? [l.from, l.to] : [l.to, l.from]
  if (l.category === PARENT) return start
  const reverse = categoryOf(doc, PARENT).reverse?.id
  if (reverse && l.category === reverse) return end
  return null
}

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

/** The vague family connections between two people. */
export function vagueKinLinks(doc: Y.Doc, categories: string[]): Link[] {
  const cats = new Set(categories)
  return liveLinks(doc).filter((l) => cats.has(l.category) && kindOf(getThing(doc, l.from)) === KIND.person && kindOf(getThing(doc, l.to)) === KIND.person)
}

/** Sibling connections that are already given by a shared parent. */
export type RedundantSibling = { l: Link; shared: string[]; half: boolean }

export function redundantSiblings(doc: Y.Doc): RedundantSibling[] {
  const parents = parentsByChild(doc)
  const out: RedundantSibling[] = []
  for (const l of liveLinks(doc)) {
    if (l.category !== SIBLING) continue
    const pa = parents.get(l.from), pb = parents.get(l.to)
    if (!pa || !pb) continue
    const shared = [...pa].filter((p) => pb.has(p))
    if (!shared.length) continue
    out.push({ l, shared, half: shared.length < Math.max(pa.size, pb.size) })
  }
  return out.sort((x, y) => displayName(getThing(doc, x.shared[0])).localeCompare(displayName(getThing(doc, y.shared[0])), 'de'))
}

/** Turn a connection into "parent is parent of the other end". */
export function makeParent(doc: Y.Doc, user: string, l: Link, parent: string) {
  doc.transact(() => {
    setVal(doc, user, l.t, 'category', PARENT)
    setVal(doc, user, l.t, 'dir', parent === l.from ? 'ab' : 'ba')
  })
}

export const makeSibling = (doc: Y.Doc, user: string, l: Link) => setLinkCategory(doc, user, l, SIBLING)
