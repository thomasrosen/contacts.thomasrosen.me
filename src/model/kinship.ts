import type * as Y from 'yjs'
import { parseBirthday } from './dashboard'
import { parseDateParts } from './period'
import { categoryOf, displayName, getThing, kindOf, linkEnded, liveCategories, liveLinks, memoDoc, propsOf, propValue, setLinkCategory, setVal, val, type CategoryInfo, type CategoryType, type Link } from './ops'
import { KIND } from './schema'

/*
 * Family connections, by their category's type (stored as `categoryType`, see CategoryType): parent / child (directed), siblings, and "relative" ones that don't say how. Siblings
 * follow from a shared parent, so a sibling connection is only needed while the parents aren't in
 * the address book.
 */

/** The live categories of one type. */
export const categoriesOfType = (doc: Y.Doc, kind: CategoryType) => liveCategories(doc).filter((c) => c.type === kind)

/**
 * The categories to say "parent and child" with: those of kind parent, and those of kind child
 * that aren't just the reverse of one of them.
 */
export function parentCategories(doc: Y.Doc): CategoryInfo[] {
  const parents = categoriesOfType(doc, 'parent')
  return [...parents, ...categoriesOfType(doc, 'child').filter((c) => !parents.some((p) => p.reverse?.id === c.id))]
}

/** The parent in a connection that says so (a parent kind from its start, a child kind from its end), else null. */
export function parentIn(doc: Y.Doc, l: Link): string | null {
  if (l.dir === 'both') return null
  const type = categoryOf(doc, l.category).type
  if (type !== 'parent' && type !== 'child') return null
  const [start, end] = l.dir === 'ab' ? [l.from, l.to] : [l.to, l.from]
  return type === 'parent' ? start : end
}

export const isSibling = (doc: Y.Doc, l: Link) => categoryOf(doc, l.category).type === 'sibling'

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
  return (p && (parseBirthday(propValue(p[1]).trim())?.y ?? parseDateParts(propValue(p[1])).y)) || undefined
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
  return liveLinks(doc).filter((l) => categoryOf(doc, l.category).type === 'relative' && kindOf(getThing(doc, l.from)) === KIND.person && kindOf(getThing(doc, l.to)) === KIND.person)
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
  const start = cat.type === 'child' ? (parent === l.from ? l.to : l.from) : parent
  doc.transact(() => {
    setVal(doc, user, l.t, 'category', cat.id)
    setVal(doc, user, l.t, 'dir', start === l.from ? 'ab' : 'ba')
  })
}

export const makeSibling = (doc: Y.Doc, user: string, l: Link, cat: string) => setLinkCategory(doc, user, l, cat)

// ---------------------------------------------------------------- how two people are related

/** The family as the relation finder needs it: parents, sibling groups, current partners. */
type Family = { parents: Map<string, Set<string>>; siblingGroup: Map<string, string>; groupMembers: Map<string, string[]>; partners: Map<string, Set<string>> }

function familyOf(doc: Y.Doc): Family {
  return memoDoc(doc, 'family', { links: true, keys: ['categoryType', 'directed', 'date'] }, () => {
    const parents = parentsByChild(doc)
    // siblings without known parents: a group stands in for the parents they share
    const root = new Map<string, string>()
    const find = (x: string): string => {
      const r = root.get(x)
      if (!r || r === x) return x
      const top = find(r)
      root.set(x, top)
      return top
    }
    const partners = new Map<string, Set<string>>()
    for (const l of liveLinks(doc)) {
      const type = categoryOf(doc, l.category).type
      if (type === 'sibling') {
        for (const x of [l.from, l.to]) if (!root.has(x)) root.set(x, x)
        root.set(find(l.from), find(l.to))
      }
      if (type === 'couple' && !linkEnded(l)) {
        partners.set(l.from, new Set([...(partners.get(l.from) ?? []), l.to]))
        partners.set(l.to, new Set([...(partners.get(l.to) ?? []), l.from]))
      }
    }
    const siblingGroup = new Map<string, string>()
    const groupMembers = new Map<string, string[]>()
    for (const x of root.keys()) {
      const g = 'siblings:' + find(x)
      siblingGroup.set(x, g)
      groupMembers.set(g, [...(groupMembers.get(g) ?? []), x])
    }
    return { parents, siblingGroup, groupMembers, partners }
  })
}

/** Everyone above a person (parents, their parents …, and sibling groups as stand-ins), with how many generations up. */
function ancestorsOf(f: Family, id: string): Map<string, number> {
  const out = new Map<string, number>([[id, 0]])
  let frontier = [id]
  for (let depth = 1; frontier.length && depth < 30; depth++) {
    const next: string[] = []
    const add = (x: string) => {
      if (out.has(x)) return
      out.set(x, depth)
      next.push(x)
    }
    for (const n of frontier) {
      if (n.startsWith('siblings:')) continue // stands in for parents, has none of its own
      const g = f.siblingGroup.get(n)
      // without known parents of one's own, a sibling's parents are taken as one's own
      const own = f.parents.get(n)
      for (const m of own?.size || !g ? [n] : f.groupMembers.get(g)!) for (const p of f.parents.get(m) ?? []) add(p)
      if (g) add(g)
    }
    frontier = next
  }
  return out
}

const ur = (n: number) => cap('ur'.repeat(n))
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** "a is … of b" for a blood relation a is `up` generations below the shared ancestor, b `down`. */
function bloodName(up: number, down: number, half: boolean): string {
  if (up === 0) return down === 1 ? 'Elternteil' : down === 2 ? 'Großelternteil' : `${ur(down - 2)}großelternteil`
  if (down === 0) return up === 1 ? 'Kind' : up === 2 ? 'Enkelkind' : `${ur(up - 2)}enkelkind`
  if (up === 1 && down === 1) return half ? 'Halbgeschwister' : 'Geschwister'
  if (up === 1) return down === 2 ? 'Onkel/Tante' : `${cap(ur(down - 3) + 'großonkel')}/-tante`
  if (down === 1) return up === 2 ? 'Neffe/Nichte' : `${cap(ur(up - 3) + 'großneffe')}/-nichte`
  const grade = Math.min(up, down) - 1
  const shift = Math.abs(up - down)
  return `Cousin/Cousine ${grade}. Grades` + (shift ? `, ${shift} Generation${shift > 1 ? 'en' : ''} versetzt` : '')
}

export type Relation =
  | { kind: 'blood'; name: string; degree: number; line: 'gerade' | 'Seitenlinie'; via: string[] }
  | { kind: 'inlaw'; name: string; via: string[] }
  | { kind: 'partner' }

/** A blood relation of a to b (a is … of b): fewest generations to a shared ancestor. */
function blood(f: Family, a: string, b: string): Extract<Relation, { kind: 'blood' }> | null {
  if (a === b) return null
  const ua = ancestorsOf(f, a), ub = ancestorsOf(f, b)
  let best: { up: number; down: number } | null = null
  const shared: string[] = []
  for (const [x, i] of ua) {
    const j = ub.get(x)
    if (j === undefined) continue
    if (!best || i + j < best.up + best.down) {
      best = { up: i, down: j }
      shared.length = 0
    }
    if (i === best.up && j === best.down) shared.push(x)
  }
  if (!best) return null
  const { up, down } = best
  // half siblings: only one shared parent, while one of them has another one
  const real = shared.filter((x) => !x.startsWith('siblings:'))
  const half = up === 1 && down === 1 && real.length === 1 && Math.max(f.parents.get(a)?.size ?? 0, f.parents.get(b)?.size ?? 0) > 1
  // via: the shared ancestors, or for a sibling group the siblings it stands for
  const via = shared.flatMap((x) => (x.startsWith('siblings:') ? [] : [x])).filter((x) => x !== a && x !== b)
  return { kind: 'blood', name: bloodName(up, down, half), degree: up + down, line: up === 0 || down === 0 ? 'gerade' : 'Seitenlinie', via }
}

/** How a is related to b: by blood, by marriage / partnership (one partner step), or as a couple. */
export function relationOf(doc: Y.Doc, a: string, b: string): Relation | null {
  const f = familyOf(doc)
  const direct = blood(f, a, b)
  if (direct) return direct
  if (f.partners.get(a)?.has(b)) return { kind: 'partner' }
  // a's partner p is related to b
  for (const p of f.partners.get(a) ?? []) {
    const r = blood(f, p, b)
    if (!r) continue
    const name = r.name === 'Elternteil' ? 'Stiefelternteil' : r.name === 'Kind' ? 'Schwiegerkind' : r.name === 'Geschwister' || r.name === 'Halbgeschwister' ? 'Schwager/Schwägerin' : `${r.name} (angeheiratet)`
    return { kind: 'inlaw', name, via: [p] }
  }
  // a is related to b's partner q
  for (const q of f.partners.get(b) ?? []) {
    const r = blood(f, a, q)
    if (!r) continue
    const name = r.name === 'Elternteil' ? 'Schwiegerelternteil' : r.name === 'Kind' ? 'Stiefkind' : r.name === 'Geschwister' || r.name === 'Halbgeschwister' ? 'Schwager/Schwägerin' : `${r.name} der Partnerin/des Partners`
    return { kind: 'inlaw', name, via: [q] }
  }
  return null
}
