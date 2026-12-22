import type * as Y from 'yjs'
import { parseBirthday } from './dashboard'
import { guessKin, parentIn } from './kinship'
import { isApprox } from './period'
import { categoryOf, collator, displayName, getThing, kindOf, linkApprox, linkEnded, liveLinks, memoDoc, propsOf, propValue, val, type Link, dateVal } from './ops'
import { KIND } from './schema'

/*
 * Family trees (Stammbäume), built only from the types of the categories (see CategoryType):
 * parent / child give the generations, siblings without known parents get a stand-in parent
 * („unbekannt“), couples (current ones always; past ones and dates on request) sit side by side.
 *
 * A family is everyone connected by such connections (parent, child, sibling, relative, current
 * couple). The layout puts each generation on its own row, newest at the bottom, partners next to
 * each other, children centred under their parents; lines are orthogonal with rounded corners.
 */

export type TreeOptions = { past: boolean; dates: boolean }
export const DEFAULT_TREE_OPTIONS: TreeOptions = { past: false, dates: false }

export type CoupleKind = 'current' | 'past' | 'date'
/** One couple (all their couple connections merged): what it is now, its name and years. */
export type Couple = { a: string; b: string; kind: CoupleKind; label: string; years: string; title: string }

type ParentEdge = { parent: string; child: string; assumed: boolean }

/** Connections of kind "date": a couple category whose name says so (datet, hat gedatet, Date …). */
const datingName = (s: string) => /\b(ge)?dat(e|et|en|ing)\b|\bdate/i.test(s)

const yearOf = (iso: string) => iso.match(/^(\d{4})/)?.[1] ?? ''

/** "ist verheiratet mit" → "verheiratet", "ist Ex von" → "Ex". */
export function shortCoupleLabel(label: string) {
  const s = label
    .trim()
    .replace(/^(ist|sind)\s+/i, '')
    .replace(/\s+(mit|von)$/i, '')
  return s || label
}

const DEPS = { links: true, keys: ['categoryType', 'directed', 'reverse', 'label', 'labelPast', 'date', 'familyName', 'givenName'] }

type Kin = { parents: ParentEdge[]; siblings: [string, string][]; relatives: [string, string][]; couples: Couple[] }

/** Every family connection between two persons, sorted by what they say. */
function kinOf(doc: Y.Doc): Kin {
  return memoDoc(doc, 'treeKin', DEPS, () => {
    const parents: ParentEdge[] = []
    const siblings: [string, string][] = []
    const relatives: [string, string][] = []
    const byPair = new Map<string, Link[]>()
    const person = (id: string) => kindOf(getThing(doc, id)) === KIND.person
    const seenParent = new Set<string>()
    for (const l of liveLinks(doc)) {
      if (l.from === l.to || !person(l.from) || !person(l.to)) continue
      const type = categoryOf(doc, l.category).type
      if (type === 'parent' || type === 'child') {
        const parent = parentIn(doc, l)
        if (!parent) continue
        const child = parent === l.from ? l.to : l.from
        const key = parent + '>' + child
        if (seenParent.has(key)) continue
        seenParent.add(key)
        parents.push({ parent, child, assumed: false })
      } else if (type === 'sibling') siblings.push([l.from, l.to])
      else if (type === 'relative') {
        // a vague "related": a parent or sibling, if birth years and names say so
        const g = guessKin(doc, l.from, l.to)
        if (g?.kind === 'parent') {
          const child = g.parent === l.from ? l.to : l.from
          const key = g.parent + '>' + child
          if (!seenParent.has(key)) {
            seenParent.add(key)
            parents.push({ parent: g.parent, child, assumed: true })
          }
        } else if (g?.kind === 'sibling') siblings.push([l.from, l.to])
        else relatives.push([l.from, l.to])
      } else if (type === 'couple') {
        const k = l.from < l.to ? `${l.from}|${l.to}` : `${l.to}|${l.from}`
        byPair.set(k, [...(byPair.get(k) ?? []), l])
      }
    }
    // a parent edge in both directions (a data error): keep neither as certain
    const couples: Couple[] = []
    for (const [k, ls] of byPair) {
      const [a, b] = k.split('|')
      const info = ls.map((l) => {
        const c = categoryOf(doc, l.category)
        const ended = linkEnded(l)
        const dating = datingName(c.label) || datingName(c.labelPast)
        const kind: CoupleKind = dating ? 'date' : ended ? 'past' : 'current'
        const label = (ended && c.labelPast) || c.label
        // approximate dates (≈): the year, marked as roughly
        const ap = linkApprox(l)
        const yStart = yearOf(dateVal(l.t, 'start')), yEnd = yearOf(dateVal(l.t, 'end'))
        const start = yStart && isApprox(ap.start) ? `≈ ${yStart}` : yStart
        const end = yEnd && isApprox(ap.end) ? `≈ ${yEnd}` : yEnd
        const years = ended ? (start && end ? `${start}–${end}` : end ? `bis ${end}` : start ? `ab ${start}` : '') : start ? `seit ${start}` : ''
        return { kind, label, years, start: yStart }
      })
      // the strongest says what the couple is: together now, else past, else dates
      const rank = { current: 0, past: 1, date: 2 }
      info.sort((x, y) => rank[x.kind] - rank[y.kind] || y.start.localeCompare(x.start))
      const best = info[0]
      couples.push({ a, b, kind: best.kind, label: shortCoupleLabel(best.label), years: best.years, title: info.map((i) => [i.label, i.years].filter(Boolean).join(' ')).join(', ') })
    }
    return { parents, siblings, relatives, couples }
  })
}

// ---------------------------------------------------------------- families

/** name: the three most common surnames; names: all of them, most common first */
export type Family = { id: string; name: string; names: string[]; members: string[] }

class UnionFind {
  root = new Map<string, string>()
  find(x: string): string {
    let r = this.root.get(x)
    if (r === undefined) {
      this.root.set(x, x)
      return x
    }
    if (r === x) return x
    r = this.find(r)
    this.root.set(x, r)
    return r
  }
  union(a: string, b: string) {
    const ra = this.find(a), rb = this.find(b)
    if (ra !== rb) this.root.set(ra, rb)
  }
}

const surname = (doc: Y.Doc, id: string) => val(getThing(doc, id), 'familyName').trim()

/** All families, biggest first, and which one each person belongs to. */
export function familiesOf(doc: Y.Doc): { list: Family[]; byPerson: Map<string, Family> } {
  return memoDoc(doc, 'treeFamilies', DEPS, () => {
    const kin = kinOf(doc)
    const uf = new UnionFind()
    const blood = new Set<string>()
    for (const e of kin.parents) {
      uf.union(e.parent, e.child)
      blood.add(e.parent).add(e.child)
    }
    for (const [a, b] of [...kin.siblings, ...kin.relatives]) {
      uf.union(a, b)
      blood.add(a).add(b)
    }
    for (const c of kin.couples) if (c.kind === 'current') uf.union(c.a, c.b)
    const groups = new Map<string, string[]>()
    for (const x of uf.root.keys()) {
      const r = uf.find(x)
      groups.set(r, [...(groups.get(r) ?? []), x])
    }
    const list: Family[] = []
    for (const members of groups.values()) {
      // only what holds now makes a family: blood relatives and current couples (exes and dates can be shown, but don't join)
      if (members.length < 2) continue
      members.sort()
      list.push({ id: members[0], ...familyName(doc, members), members })
    }
    list.sort((a, b) => b.members.length - a.members.length || collator.compare(a.name, b.name))
    const byPerson = new Map<string, Family>()
    for (const f of list) for (const m of f.members) byPerson.set(m, f)
    return { list, byPerson }
  })
}

/** "Valencia", "Rosen · Müller": the surnames most of them share (or of the oldest). */
function familyName(doc: Y.Doc, members: string[]): { name: string; names: string[] } {
  const count = new Map<string, number>()
  for (const m of members) {
    const s = surname(doc, m)
    if (s) count.set(s, (count.get(s) ?? 0) + 1)
  }
  const names = [...count.entries()].sort((a, b) => b[1] - a[1] || collator.compare(a[0], b[0])).map(([s]) => s)
  if (names.length) return { name: names.slice(0, 3).join(' · '), names }
  // nobody has a surname: their first names
  const first = members.map((m) => displayName(getThing(doc, m)))
  return { name: first.slice(0, 3).join(' · '), names: first }
}

// ---------------------------------------------------------------- dates

function yearWithLabel(doc: Y.Doc, id: string, label: string) {
  const p = propsOf(getThing(doc, id), 'date').find(([, p]) => String(p.get('label') ?? '').toLowerCase() === label && propValue(p).trim())
  return (p && parseBirthday(propValue(p[1]).trim())?.y) || undefined
}
export const birthYearOf = (doc: Y.Doc, id: string) => yearWithLabel(doc, id, 'geburtstag')
export const deathYearOf = (doc: Y.Doc, id: string) => yearWithLabel(doc, id, 'todestag')

/** "1940 – 2010", "* 1994", "† 2010" or "". */
export function lifeSpan(doc: Y.Doc, id: string) {
  const b = birthYearOf(doc, id), d = deathYearOf(doc, id)
  return b && d ? `${b} – ${d}` : b ? `* ${b}` : d ? `† ${d}` : ''
}

// ---------------------------------------------------------------- layout

/** Size of a person in the tree: the photo (radius R) and the room for name and years below. */
export const TREE = { R: 30, SLOT: 150, PARTNER_GAP: 30, BLOCK_GAP: 26, LABEL_BOTTOM: 76, ROW_GAP: 110, LANE: 14 }

export type TreeNode = {
  id: string
  x: number
  y: number
  row: number
  /** 1 = the newest generation */
  gen: number
  /** a stand-in parent of siblings whose parents aren't known */
  unknown?: boolean
  /** not part of the family, only shown as a past partner or date */
  guest?: boolean
  /** unknown: the children it stands in for */
  children?: string[]
}
export type LineStyle = 'solid' | 'dashed' | 'dotted'
/** pair: the two people whose connection the line stands for (a click opens it) */
export type TreePath = { d: string; style: LineStyle; kind: 'child' | 'couple' | 'other'; title?: string; pair?: [string, string] }
/** a note on a line: what kind of couple and since when (centred on x, bottom at y) */
export type TreeText = { x: number; y: number; text: string; sub?: string; width: number; kind: 'couple' | 'other'; title?: string; pair?: [string, string] }
export type TreeLayout = {
  family: Family
  nodes: Map<string, TreeNode>
  paths: TreePath[]
  texts: TreeText[]
  /** y of each row (row 0 at the top) */
  rows: number[]
  generations: number
  width: number
  height: number
}

/** The tree of a family (memoised per family and options). */
export function treeLayout(doc: Y.Doc, family: Family, opts: TreeOptions): TreeLayout {
  return memoDoc(doc, `tree:${family.id}:${family.members.length}:${opts.past ? 1 : 0}${opts.dates ? 1 : 0}`, DEPS, () => layout(doc, family, opts))
}

/** The family of a person and their generation in it (1 = newest). */
export function personInTree(doc: Y.Doc, id: string, opts: TreeOptions): { family: Family; gen: number; generations: number } | null {
  const family = familiesOf(doc).byPerson.get(id)
  if (!family) return null
  const t = treeLayout(doc, family, opts)
  const n = t.nodes.get(id)
  return n ? { family, gen: n.gen, generations: t.generations } : null
}

/**
 * Horizontal bars between two rows, each with lines coming from above (`from`) and going down
 * (`to`): which lane each gets (0 = top). Bars that overlap never share a lane, and they are
 * stacked so that as few lines as possible run through someone else's bar.
 */
function barLanes(bars: { from: number[]; to: number[] }[]): { lanes: number[]; count: number } {
  const GAP = 16
  const span = bars.map((b) => ({ lo: Math.min(...b.from, ...b.to), hi: Math.max(...b.from, ...b.to) }))
  const hits = (xs: number[], s: { lo: number; hi: number }) => xs.filter((x) => x > s.lo - 2 && x < s.hi + 2).length
  // lines of the upper one that would go down on top of one coming from above to the lower one
  const onTop = (to: number[], from: number[]) => to.filter((x) => from.some((f) => Math.abs(x - f) < 4)).length
  // crossings of i and j if i is above j
  const cost = bars.map((a, i) => bars.map((b, j) => (i === j ? 0 : hits(b.from, span[i]) + hits(a.to, span[j]) + 3 * onTop(a.to, b.from))))
  const order = bars.map((_, i) => i).sort((i, j) => span[i].lo - span[j].lo)
  // move single bars up or down while that saves crossings
  for (let improved = true, guard = 0; improved && guard < 50; guard++) {
    improved = false
    for (let from = 0; from < order.length; from++) {
      let best = from, gain = 0
      for (const step of [-1, 1])
        for (let to = from + step, d = 0; to >= 0 && to < order.length; to += step) {
          const x = order[from], o = order[to]
          d += step < 0 ? cost[x][o] - cost[o][x] : cost[o][x] - cost[x][o]
          if (d < gain) {
            gain = d
            best = to
          }
        }
      if (best === from) continue
      order.splice(best, 0, ...order.splice(from, 1))
      improved = true
    }
  }
  const lanes = bars.map(() => 0)
  order.forEach((i, n) => {
    for (const o of order.slice(0, n)) if (span[o].lo < span[i].hi + GAP && span[i].lo < span[o].hi + GAP) lanes[i] = Math.max(lanes[i], lanes[o] + 1)
  })
  return { lanes, count: bars.length ? Math.max(...lanes) + 1 : 0 }
}

type Block = { row: number; members: string[]; x: number }

function layout(doc: Y.Doc, family: Family, opts: TreeOptions): TreeLayout {
  const kin = kinOf(doc)
  const members = new Set(family.members)
  const shown = new Set(members)
  const guests = new Set<string>()
  const showCouple = (c: Couple) => c.kind === 'current' || (c.kind === 'past' && opts.past) || (c.kind === 'date' && opts.dates)
  // past partners and dates of the family, if wanted
  for (const c of kin.couples) {
    if (!showCouple(c) || c.kind === 'current') continue
    for (const [x, y] of [[c.a, c.b], [c.b, c.a]])
      if (members.has(x) && !shown.has(y)) {
        shown.add(y)
        guests.add(y)
      }
  }
  const couples = kin.couples.filter((c) => shown.has(c.a) && shown.has(c.b) && showCouple(c))
  const parentEdges = kin.parents.filter((e) => shown.has(e.parent) && shown.has(e.child))
  const unknown = new Set<string>()
  const extras: { a: string; b: string; label: string }[] = []

  // siblings: a shared parent says it already; without one, a stand-in parent
  const parentsOf = (id: string) => parentEdges.filter((e) => e.child === id).map((e) => e.parent)
  const sib = new UnionFind()
  const sibPairs = kin.siblings.filter(([a, b]) => shown.has(a) && shown.has(b))
  for (const [a, b] of sibPairs) sib.union(a, b)
  const sibGroups = new Map<string, string[]>()
  for (const x of sib.root.keys()) sibGroups.set(sib.find(x), [...(sibGroups.get(sib.find(x)) ?? []), x])
  for (const group of sibGroups.values()) {
    group.sort()
    const withParents = group.filter((m) => parentsOf(m).length)
    if (!withParents.length) {
      const u = 'unknown:' + group[0]
      unknown.add(u)
      shown.add(u)
      for (const m of group) parentEdges.push({ parent: u, child: m, assumed: false })
      continue
    }
    // those without known parents are taken to share the parents most of the others have
    const sets = new Map<string, string[]>()
    for (const m of withParents) {
      const ps = parentsOf(m).sort()
      sets.set(ps.join('|'), ps)
    }
    const common = [...sets.values()].sort((a, b) => withParents.filter((m) => parentsOf(m).sort().join('|') === b.join('|')).length - withParents.filter((m) => parentsOf(m).sort().join('|') === a.join('|')).length)[0]
    for (const m of group) if (!parentsOf(m).length) for (const p of common) parentEdges.push({ parent: p, child: m, assumed: true })
  }
  // siblings with known parents but none shared (half siblings whose other parent is missing)
  for (const [a, b] of sibPairs) {
    const pa = parentsOf(a), pb = parentsOf(b)
    if (pa.length && pb.length && !pa.some((p) => pb.includes(p))) extras.push({ a, b, label: 'Geschwister' })
  }
  for (const [a, b] of kin.relatives) if (shown.has(a) && shown.has(b)) extras.push({ a, b, label: 'verwandt' })

  const ids = [...shown]
  const childrenOf = new Map<string, string[]>()
  const parentMap = new Map<string, string[]>()
  for (const e of parentEdges) {
    childrenOf.set(e.parent, [...(childrenOf.get(e.parent) ?? []), e.child])
    parentMap.set(e.child, [...(parentMap.get(e.child) ?? []), e.parent])
  }

  // ------------------------------------------------ generations: one row per generation
  // people who must share a row (partners, co-parents, siblings without a shared parent),
  // unless that contradicts parent → child
  const coParents: [string, string][] = []
  for (const ps of parentMap.values()) for (let i = 1; i < ps.length; i++) coParents.push([ps[0], ps[i]])
  const rank = { current: 0, past: 2, date: 3 }
  const same: [string, string][] = [
    ...extras.filter((e) => e.label === 'Geschwister').map((e): [string, string] => [e.a, e.b]),
    ...couples.filter((c) => c.kind === 'current').map((c): [string, string] => [c.a, c.b]),
    ...coParents,
    ...[...couples].filter((c) => c.kind !== 'current').sort((x, y) => rank[x.kind] - rank[y.kind]).map((c): [string, string] => [c.a, c.b]),
    ...extras.filter((e) => e.label !== 'Geschwister').map((e): [string, string] => [e.a, e.b]),
  ]
  let groupOf = new UnionFind()
  for (const id of ids) groupOf.find(id)
  const acyclic = (uf: UnionFind) => {
    // group graph parent → child must have no loops
    const out = new Map<string, Set<string>>()
    for (const e of parentEdges) {
      const a = uf.find(e.parent), b = uf.find(e.child)
      if (a === b) return false
      out.set(a, (out.get(a) ?? new Set()).add(b))
    }
    const state = new Map<string, number>()
    const visit = (g: string): boolean => {
      const s = state.get(g)
      if (s === 1) return false
      if (s === 2) return true
      state.set(g, 1)
      for (const n of out.get(g) ?? []) if (!visit(n)) return false
      state.set(g, 2)
      return true
    }
    return [...out.keys()].every(visit)
  }
  for (const [a, b] of same) {
    if (groupOf.find(a) === groupOf.find(b)) continue
    const trial = new UnionFind()
    trial.root = new Map(groupOf.root)
    trial.union(a, b)
    if (acyclic(trial)) groupOf = trial
  }
  // longest path from the top, then those without parents move down next to their children
  const gid = (x: string) => groupOf.find(x)
  const groups = new Map<string, string[]>()
  for (const id of ids) groups.set(gid(id), [...(groups.get(gid(id)) ?? []), id])
  const gParents = new Map<string, Set<string>>(), gChildren = new Map<string, Set<string>>()
  for (const e of parentEdges) {
    const a = gid(e.parent), b = gid(e.child)
    gParents.set(b, (gParents.get(b) ?? new Set()).add(a))
    gChildren.set(a, (gChildren.get(a) ?? new Set()).add(b))
  }
  const layer = new Map<string, number>()
  const layerOf = (g: string, seen = new Set<string>()): number => {
    const known = layer.get(g)
    if (known !== undefined) return known
    if (seen.has(g)) return 0
    seen.add(g)
    let l = 0
    for (const p of gParents.get(g) ?? []) l = Math.max(l, layerOf(p, seen) + 1)
    layer.set(g, l)
    return l
  }
  for (const g of groups.keys()) layerOf(g)
  for (let changed = true, guard = 0; changed && guard < 100; guard++) {
    changed = false
    for (const g of groups.keys()) {
      const kids = gChildren.get(g)
      if (!kids?.size) continue
      const parentsDone = Math.max(-1, ...[...(gParents.get(g) ?? [])].map((p) => layer.get(p)!))
      const want = Math.min(...[...kids].map((k) => layer.get(k)!)) - 1
      if (want > layer.get(g)! && want > parentsDone) {
        layer.set(g, want)
        changed = true
      }
    }
  }
  const minLayer = Math.min(...layer.values())
  const rowOf = new Map<string, number>()
  for (const id of ids) rowOf.set(id, layer.get(gid(id))! - minLayer)
  const rowCount = Math.max(...rowOf.values()) + 1

  // ------------------------------------------------ blocks: partners (and co-parents) side by side
  const adj = new Map<string, Set<string>>()
  const link = (a: string, b: string) => {
    if (rowOf.get(a) !== rowOf.get(b)) return
    adj.set(a, (adj.get(a) ?? new Set()).add(b))
    adj.set(b, (adj.get(b) ?? new Set()).add(a))
  }
  for (const c of couples) link(c.a, c.b)
  for (const [a, b] of coParents) link(a, b)
  // vaguely related (or siblings without a shared parent): next to each other, too
  for (const e of extras) link(e.a, e.b)
  const by = (a: string, b: string) => (birthYearOf(doc, a) ?? 9999) - (birthYearOf(doc, b) ?? 9999) || collator.compare(displayName(getThing(doc, a)), displayName(getThing(doc, b)))
  const blockOf = new Map<string, Block>()
  const blocks: Block[] = []
  for (const id of [...ids].sort(by)) {
    if (blockOf.has(id)) continue
    // the partners of one, as a chain where possible: start at an end
    const comp: string[] = []
    const stack = [id]
    const seen = new Set([id])
    while (stack.length) {
      const x = stack.pop()!
      comp.push(x)
      for (const n of adj.get(x) ?? [])
        if (!seen.has(n)) {
          seen.add(n)
          stack.push(n)
        }
    }
    const deg = (x: string) => adj.get(x)?.size ?? 0
    const start = [...comp].sort((a, b) => deg(a) - deg(b) || by(a, b))[0]
    const order: string[] = []
    const placed = new Set<string>()
    const walk = (x: string) => {
      if (placed.has(x)) return
      placed.add(x)
      order.push(x)
      const next = [...(adj.get(x) ?? [])].filter((n) => !placed.has(n)).sort((a, b) => deg(a) - deg(b) || by(a, b))
      for (const n of next) walk(n)
    }
    walk(start)
    const b: Block = { row: rowOf.get(id)!, members: order, x: 0 }
    blocks.push(b)
    for (const m of order) blockOf.set(m, b)
  }

  // ------------------------------------------------ order in each row: depth first from the top
  const kidsSorted = (id: string) => [...new Set(childrenOf.get(id) ?? [])].sort(by)
  const rowsBlocks: Block[][] = Array.from({ length: rowCount }, () => [])
  const visited = new Set<Block>()
  const visit = (b: Block) => {
    if (visited.has(b)) return
    visited.add(b)
    rowsBlocks[b.row].push(b)
    for (const m of b.members) for (const k of kidsSorted(m)) visit(blockOf.get(k)!)
    for (const m of b.members) for (const p of parentMap.get(m) ?? []) visit(blockOf.get(p)!)
  }
  for (const b of [...blocks].sort((x, y) => x.row - y.row || by(x.members[0], y.members[0]))) visit(b)

  // ------------------------------------------------ x positions
  const STEP = TREE.SLOT + TREE.PARTNER_GAP
  const width = (b: Block) => (b.members.length - 1) * STEP
  const offset = (b: Block, m: string) => b.members.indexOf(m) * STEP
  const xOf = (m: string) => {
    const b = blockOf.get(m)!
    return b.x + offset(b, m)
  }
  for (const row of rowsBlocks) {
    let x = 0
    for (const b of row) {
      b.x = x
      x += width(b) + TREE.SLOT + TREE.BLOCK_GAP
    }
  }
  // unions: the parents of a child together (sorted ids) → their children
  const unions = new Map<string, { parents: string[]; children: string[] }>()
  for (const [child, ps] of parentMap) {
    const parents = [...new Set(ps)].sort()
    const key = parents.join('|')
    const u = unions.get(key) ?? { parents, children: [] }
    u.children.push(child)
    unions.set(key, u)
  }
  const unionsAsParent = new Map<string, { parents: string[]; children: string[] }[]>()
  for (const u of unions.values()) for (const p of u.parents) unionsAsParent.set(p, [...(unionsAsParent.get(p) ?? []), u])
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length

  /** Each block wants its left end at `want` (weight w); keep the order and the gaps (isotonic regression). */
  const place = (row: Block[], wants: { want: number; w: number }[]) => {
    const offs: number[] = []
    let o = 0
    for (const b of row) {
      offs.push(o)
      o += width(b) + TREE.SLOT + TREE.BLOCK_GAP
    }
    type Pool = { sum: number; w: number; n: number }
    const pools: Pool[] = []
    row.forEach((_, i) => {
      pools.push({ sum: (wants[i].want - offs[i]) * wants[i].w, w: wants[i].w, n: 1 })
      while (pools.length > 1 && pools[pools.length - 2].sum / pools[pools.length - 2].w > pools[pools.length - 1].sum / pools[pools.length - 1].w) {
        const top = pools.pop()!
        const prev = pools[pools.length - 1]
        prev.sum += top.sum
        prev.w += top.w
        prev.n += top.n
      }
    })
    let i = 0
    for (const p of pools) {
      const y = p.sum / p.w
      for (let k = 0; k < p.n; k++, i++) row[i].x = y + offs[i]
    }
  }
  /** Where a block's left end should be: under the parents of its members. */
  const fromParents = (b: Block) => {
    const xs: number[] = []
    for (const m of b.members) {
      const ps = parentMap.get(m)
      if (ps?.length && ps.every((p) => rowOf.get(p)! < b.row)) xs.push(mean(ps.map(xOf)) - offset(b, m))
    }
    return xs.length ? { want: mean(xs), w: xs.length } : { want: b.x, w: 0.01 }
  }
  /** … or above the middle of their children. */
  const fromChildren = (b: Block) => {
    const xs: number[] = []
    const ws: number[] = []
    const done = new Set<object>()
    for (const m of b.members)
      for (const u of unionsAsParent.get(m) ?? []) {
        if (done.has(u)) continue
        done.add(u)
        const kids = u.children.filter((k) => rowOf.get(k)! > b.row)
        if (!kids.length) continue
        const inBlock = u.parents.filter((p) => blockOf.get(p) === b)
        xs.push(mean(kids.map(xOf)) - mean(inBlock.map((p) => offset(b, p))))
        ws.push(kids.length * (inBlock.length === u.parents.length ? 1 : 0.5))
      }
    if (!xs.length) return { want: b.x, w: 0.01 }
    const w = ws.reduce((s, x) => s + x, 0)
    return { want: xs.reduce((s, x, i) => s + x * ws[i], 0) / w, w }
  }
  /** Sort a row by where its blocks want to be (else by the other direction, else where they are), then place it. */
  const arrange = (r: number, primary: (b: Block) => { want: number; w: number }, secondary: (b: Block) => { want: number; w: number }, reorder: boolean) => {
    const row = rowsBlocks[r]
    const wants = row.map(primary)
    if (reorder) {
      const key = row.map((b, i) => {
        const s = wants[i].w > 0.1 ? wants[i] : secondary(b)
        return (s.w > 0.1 ? s.want : b.x) + width(b) / 2
      })
      const idx = row.map((_, i) => i).sort((i, j) => key[i] - key[j] || i - j)
      rowsBlocks[r] = idx.map((i) => row[i])
      place(rowsBlocks[r], idx.map((i) => wants[i]))
    } else place(row, wants)
  }
  /**
   * Fewer crossing lines: swap neighbouring blocks and turn partner blocks around (e.g. a pair
   * whose one side has its parents on the right) while that lowers the number of crossings.
   */
  const untangle = () => {
    const pos = new Map<string, number>()
    const index = () => {
      for (const row of rowsBlocks) {
        let i = 0
        for (const b of row) for (const m of b.members) pos.set(m, i++)
      }
    }
    const edges = parentEdges.filter((e) => rowOf.get(e.child)! === rowOf.get(e.parent)! + 1)
    const crossings = () => {
      index()
      let n = 0
      for (let i = 0; i < edges.length; i++)
        for (let j = i + 1; j < edges.length; j++) {
          const a = edges[i], b = edges[j]
          if (rowOf.get(a.parent) !== rowOf.get(b.parent)) continue
          const dp = pos.get(a.parent)! - pos.get(b.parent)!, dc = pos.get(a.child)! - pos.get(b.child)!
          if (dp * dc < 0) n++
        }
      return n
    }
    for (const row of rowsBlocks) row.sort((a, b) => a.x - b.x)
    // after a change in one row, the rows below follow their parents (else a better order up
    // here looks worse because the children still sit the old way)
    const follow = (from: number) => {
      for (let r = from + 1; r < rowCount; r++) {
        index()
        const key = (b: Block) => {
          const ps = b.members.flatMap((m) => (parentMap.get(m) ?? []).filter((p) => rowOf.get(p) === r - 1).map((p) => pos.get(p)!))
          return ps.length ? ps.reduce((x, y) => x + y, 0) / ps.length : null
        }
        const row = rowsBlocks[r]
        const keys = new Map(row.map((b, i) => [b, key(b) ?? i]))
        row.sort((x, y) => keys.get(x)! - keys.get(y)!)
      }
    }
    const snapshot = () => rowsBlocks.map((row) => row.map((b) => ({ b, m: [...b.members] })))
    const restore = (snap: ReturnType<typeof snapshot>) =>
      snap.forEach((row, r) => {
        rowsBlocks[r] = row.map(({ b, m }) => {
          b.members = m
          return b
        })
      })
    let best = crossings()
    const trial = (r: number, change: () => void) => {
      const snap = snapshot()
      change()
      follow(r)
      const c = crossings()
      if (c < best) {
        best = c
        return true
      }
      restore(snap)
      return false
    }
    for (let pass = 0; pass < 6 && best > 0; pass++) {
      let improved = false
      for (let r = 0; r < rowCount && best > 0; r++) {
        const len = rowsBlocks[r].length
        for (let i = 0; i < len; i++)
          if (rowsBlocks[r][i].members.length > 1 && trial(r, () => rowsBlocks[r][i].members.reverse())) improved = true
        for (let i = 0; i < len; i++)
          for (let j = 0; j < len; j++) {
            if (i === j) continue
            if (
              trial(r, () => {
                const row = rowsBlocks[r]
                const [b] = row.splice(i, 1)
                row.splice(j, 0, b)
              })
            )
              improved = true
          }
      }
      if (!improved) break
    }
    // keep x in the new order
    for (const row of rowsBlocks) {
      let x = Math.min(...row.map((b) => b.x))
      for (const b of row) {
        b.x = x
        x += width(b) + TREE.SLOT + TREE.BLOCK_GAP
      }
    }
  }
  const sweep = (reorder: boolean) => {
    for (let r = 1; r < rowCount; r++) arrange(r, fromParents, fromChildren, reorder)
    for (let r = rowCount - 2; r >= 0; r--) arrange(r, fromChildren, fromParents, reorder)
  }
  for (let i = 0; i < 4; i++) sweep(true)
  untangle()
  for (let i = 0; i < 6; i++) sweep(false)
  // children last, so they sit under their parents
  for (let r = 1; r < rowCount; r++) place(rowsBlocks[r], rowsBlocks[r].map(fromParents))

  // the tree starts at x = 0 (half a slot of room on the left)
  const minX = Math.min(...blocks.map((b) => b.x)) - TREE.SLOT / 2
  for (const b of blocks) b.x -= minX

  // ------------------------------------------------ lines, and rows tall enough for them
  const { R } = TREE
  const coupleSet = new Map(couples.map((c) => [c.a < c.b ? `${c.a}|${c.b}` : `${c.b}|${c.a}`, c]))
  const coupleOf = (a: string, b: string) => coupleSet.get(a < b ? `${a}|${b}` : `${b}|${a}`)
  const adjacent = (a: string, b: string) => {
    const ba = blockOf.get(a)!, bb = blockOf.get(b)!
    return ba === bb && Math.abs(ba.members.indexOf(a) - ba.members.indexOf(b)) === 1
  }
  type U = { parents: string[]; children: string[]; ux: number; pRow: number; cRow: number; viaCouple: boolean; pLane: number; cLane: number; ports: number[]; plo: number; phi: number }
  const us: U[] = []
  for (const u of unions.values()) {
    const pxs = u.parents.map(xOf)
    const pRow = Math.max(...u.parents.map((p) => rowOf.get(p)!))
    const viaCouple = u.parents.length === 2 && rowOf.get(u.parents[0]) === rowOf.get(u.parents[1]) && adjacent(u.parents[0], u.parents[1]) && !!coupleOf(u.parents[0], u.parents[1])
    const cRow = Math.min(...u.children.map((c) => rowOf.get(c)!))
    us.push({ ...u, ux: mean([Math.min(...pxs), Math.max(...pxs)]), pRow, cRow, viaCouple, pLane: 0, cLane: 0, ports: pxs, plo: 0, phi: 0 })
  }
  // someone with children from several unions gets a line of their own for each (half siblings
  // must not look like siblings): side by side below the name, ordered by where they lead
  const below = new Map<string, U[]>()
  for (const u of us) if (!u.viaCouple) for (const p of u.parents) below.set(p, [...(below.get(p) ?? []), u])
  for (const [p, own] of below) {
    const towards = (u: U) => (u.parents.length > 1 ? u.ux : mean(u.children.map(xOf)))
    own.sort((a, b) => towards(a) - towards(b))
    own.forEach((u, i) => (u.ports[u.parents.indexOf(p)] = xOf(p) + (i - (own.length - 1) / 2) * TREE.LANE))
  }
  const downX = new Map<number, number[]>()
  for (const u of [...us].sort((a, b) => Number(a.parents.length > 1 && !a.viaCouple) - Number(b.parents.length > 1 && !b.viaCouple))) {
    u.plo = Math.min(...u.ports)
    u.phi = Math.max(...u.ports)
    const taken = downX.get(u.pRow) ?? []
    if (u.parents.length === 1) u.ux = u.ports[0]
    // from a bar the line may go down anywhere: not where another one already does
    else if (!u.viaCouple) {
      const free = [0, 1, -1, 2, -2, 3, -3].map((i) => u.ux + i * TREE.LANE).find((x) => x > u.plo && x < u.phi && taken.every((t) => Math.abs(t - x) >= TREE.LANE - 1))
      u.ux = free ?? u.ux
    }
    downX.set(u.pRow, [...taken, u.ux])
  }
  const parentBars = Array.from({ length: rowCount }, (_, r) => {
    const items = us.filter((u) => u.pRow === r && !u.viaCouple && u.parents.length > 1)
    const { lanes, count } = barLanes(items.map((u) => ({ from: u.ports, to: [u.ux] })))
    items.forEach((u, i) => (u.pLane = lanes[i]))
    return count
  })
  const isStraight = (u: U) => u.children.every((c) => Math.abs(xOf(c) - u.ux) < 1)
  const childBars = Array.from({ length: rowCount }, (_, r) => {
    const items = us.filter((u) => u.cRow === r && !isStraight(u))
    const { lanes, count } = barLanes(items.map((u) => ({ from: [u.ux], to: u.children.map(xOf) })))
    // counted from the bottom, just above the children
    items.forEach((u, i) => (u.cLane = count - 1 - lanes[i]))
    return count
  })

  // arcs over the ones between, from shoulder to shoulder: the wider the higher, each on its own level
  type Arc = { a: string; b: string; xa: number; xb: number; level: number }
  const arcs = new Map<object, Arc>()
  for (const e of [...couples, ...extras]) {
    if (rowOf.get(e.a) !== rowOf.get(e.b) || adjacent(e.a, e.b)) continue
    const [a, b] = xOf(e.a) < xOf(e.b) ? [e.a, e.b] : [e.b, e.a]
    arcs.set(e, { a, b, xa: xOf(a), xb: xOf(b), level: 0 })
  }
  const byWidth = [...arcs.values()].sort((x, y) => x.xb - x.xa - (y.xb - y.xa))
  // the widest leaves closest to the top of the photo, so arcs of one person don't touch
  const shoulder = (n: number) => Math.min(12 + n * 8, R)
  for (const [i, c] of byWidth.entries()) {
    const wider = byWidth.slice(i + 1)
    c.xa += shoulder(wider.filter((o) => o.a === c.a).length)
    c.xb -= shoulder(wider.filter((o) => o.b === c.b).length)
  }
  const arcLevels = Array.from({ length: rowCount }, () => 0)
  for (const [i, c] of byWidth.entries()) {
    const r = rowOf.get(c.a)!
    for (const o of byWidth.slice(0, i)) if (rowOf.get(o.a) === r && o.xa < c.xb && c.xa < o.xb) c.level = Math.max(c.level, o.level + 1)
    arcLevels[r] = Math.max(arcLevels[r], c.level + 1)
  }
  const ARC = 20
  const arcRoom = (r: number) => Math.max(0, (arcLevels[r] ?? 0) - 1) * ARC

  const rows: number[] = []
  // room above the first row for arcs between partners that aren't side by side
  let y = R + 60 + arcRoom(0)
  for (let r = 0; r < rowCount; r++) {
    rows.push(y)
    const extra = Math.max(0, parentBars[r] - 1) * TREE.LANE + Math.max(0, (childBars[r + 1] ?? 0) - 1) * TREE.LANE
    y += TREE.ROW_GAP + TREE.LABEL_BOTTOM + R + extra + arcRoom(r + 1)
  }
  const yOf = (id: string) => rows[rowOf.get(id)!]

  const paths: TreePath[] = []
  const texts: TreeText[] = []
  const styleOf = (k: CoupleKind): LineStyle => (k === 'current' ? 'solid' : k === 'past' ? 'dashed' : 'dotted')
  /** The arc's line, and where its note goes (below its middle). */
  const arcLine = ({ a, b, xa, xb, level }: Arc) => {
    const ya = yOf(a)
    const start = (x: number, id: string) => ya - Math.sqrt((R + 5) ** 2 - (x - xOf(id)) ** 2)
    const sa = start(xa, a), sb = start(xb, b)
    // a curve's middle is a quarter of the ends and three quarters of the handles
    const peak = ya - R - 23 - level * ARC
    const handle = (peak - (sa + sb) / 8) / 0.75
    return { d: `M ${xa} ${sa} C ${xa} ${handle} ${xb} ${handle} ${xb} ${sb}`, x: (xa + xb) / 2, y: peak + 17 }
  }
  for (const c of couples) {
    const [a, b] = xOf(c.a) < xOf(c.b) ? [c.a, c.b] : [c.b, c.a]
    const xa = xOf(a), xb = xOf(b), ya = yOf(a), yb = yOf(b)
    if (ya !== yb) {
      paths.push({ d: `M ${xa} ${ya} L ${xb} ${yb}`, style: 'dashed', kind: 'couple', title: c.title, pair: [a, b] })
      continue
    }
    const arc = arcs.get(c)
    if (!arc) {
      paths.push({ d: `M ${xa + R + 6} ${ya} H ${xb - R - 6}`, style: styleOf(c.kind), kind: 'couple', title: c.title, pair: [a, b] })
      texts.push({ x: (xa + xb) / 2, y: ya - 6, text: c.label, sub: c.years || undefined, width: xb - xa - 2 * R - 12, kind: 'couple', title: c.title, pair: [a, b] })
    } else {
      const { d, x, y } = arcLine(arc)
      paths.push({ d, style: styleOf(c.kind), kind: 'couple', title: c.title, pair: [a, b] })
      texts.push({ x, y, text: c.years ? `${c.label} · ${c.years}` : c.label, width: 140, kind: 'couple', title: c.title, pair: [a, b] })
    }
  }
  for (const e of extras) {
    const [a, b] = xOf(e.a) < xOf(e.b) ? [e.a, e.b] : [e.b, e.a]
    const xa = xOf(a), xb = xOf(b), ya = yOf(a), yb = yOf(b)
    const arc = arcs.get(e)
    if (!arc) {
      paths.push({ d: `M ${xa + R + 6} ${ya} L ${xb - R - 6} ${yb}`, style: 'dashed', kind: 'other', title: e.label, pair: [a, b] })
      texts.push({ x: (xa + xb) / 2, y: (ya + yb) / 2 - 6, text: e.label, width: Math.max(60, xb - xa - 2 * R - 12), kind: 'other' })
    } else {
      const { d, x, y } = arcLine(arc)
      paths.push({ d, style: 'dashed', kind: 'other', title: e.label, pair: [a, b] })
      texts.push({ x, y, text: e.label, width: 120, kind: 'other' })
    }
  }
  const assumed = new Set(parentEdges.filter((e) => e.assumed).map((e) => e.parent + '>' + e.child))
  const round = 12
  /** Down from (x1, y1), along the bar at `bar`, down to (x2, y2), with rounded corners. */
  const elbow = (x1: number, y1: number, bar: number, x2: number, y2: number) => {
    const dx = x2 - x1, s = Math.sign(dx)
    if (Math.abs(dx) < 1) return `M ${x1} ${y1} V ${y2}`
    const r1 = Math.min(round, Math.abs(dx) / 2, Math.max(0, bar - y1)), r2 = Math.min(round, Math.abs(dx) / 2, Math.max(0, y2 - bar))
    return `M ${x1} ${y1} V ${bar - r1} Q ${x1} ${bar} ${x1 + s * r1} ${bar} H ${x2 - s * r2} Q ${x2} ${bar} ${x2} ${bar + r2} V ${y2}`
  }
  /** Just below the name (or the second line, if there is one). */
  const labelEnd = (id: string) => yOf(id) + R + (unknown.has(id) || lifeSpan(doc, id) ? 46 : 30)
  for (const u of us) {
    let uy = rows[u.pRow]
    if (!u.viaCouple && u.parents.length === 1) uy = labelEnd(u.parents[0])
    else if (!u.viaCouple) {
      // several parents that aren't a couple side by side: a bar below their names
      uy += R + TREE.LABEL_BOTTOM - 16 + u.pLane * TREE.LANE
      u.parents.forEach((p, i) => paths.push({ d: elbow(u.ports[i], labelEnd(p), uy, u.ux, uy), style: 'solid', kind: 'child' }))
    }
    const barY = rows[u.cRow] - R - 34 - arcRoom(u.cRow) - u.cLane * TREE.LANE
    const real = u.parents.find((p) => !unknown.has(p))
    // each child's line starts at its parents: brothers and sisters share the way until they part
    for (const c of u.children) {
      const dashed = u.parents.some((p) => assumed.has(p + '>' + c))
      paths.push({ d: elbow(u.ux, uy, barY, xOf(c), yOf(c) - R - 4), style: dashed ? 'dashed' : 'solid', kind: 'child', title: dashed ? 'vermutet' : undefined, pair: real ? [real, c] : undefined })
    }
  }

  // ------------------------------------------------ nodes
  const nodes = new Map<string, TreeNode>()
  for (const id of ids) {
    const row = rowOf.get(id)!
    nodes.set(id, { id, x: xOf(id), y: rows[row], row, gen: rowCount - row, unknown: unknown.has(id) || undefined, guest: guests.has(id) || undefined, children: unknown.has(id) ? childrenOf.get(id) : undefined })
  }
  const maxX = Math.max(...ids.map(xOf)) + TREE.SLOT / 2
  return {
    family,
    nodes,
    paths,
    texts,
    rows,
    generations: rowCount,
    width: maxX,
    height: rows[rowCount - 1] + R + TREE.LABEL_BOTTOM + 40,
  }
}
