import type * as Y from 'yjs'
import { breakLines, FONT_FAMILY } from '@/lib/textWidth'
import { parseBirthday } from './dashboard'
import { datingName, guessKin, knownKin, parentIn } from './kinship'
import { isApprox } from './period'
import { categoryOf, collator, displayName, getThing, kindOf, linkApprox, linkEnded, liveLinks, memoDoc, pairKey, propsOf, propValue, val, type Link, dateVal } from './ops'
import { GENERATION_KEYS, isBornIn, namedGenerations } from './generations'
import { KIND } from './schema'
import { arrange, generationsOf, memberX, PLACE, raisedOf, trioKey, UnionFind, type ArrangeInput, type Arrangement, type Net } from './treeArrange'

/*
 * Family trees (Stammbäume), built only from the types of the categories (see CategoryType):
 * parent / child give the generations, siblings without known parents get a stand-in parent
 * („unbekannt“), couples (current ones always; past ones and dates on request) sit side by side.
 *
 * A family is everyone connected by such connections (parent, child, sibling, relative, current
 * couple). Each generation is a row, newest at the bottom, partners next to each other, children
 * under their parents (who stands where: treeArrange.ts). Here: who is shown, and the lines, which
 * are orthogonal with rounded corners and never lie on each other unless they belong together.
 */

/** step: lines to step-parents; fade: whoever isn't close to the chosen person steps back. Both on unless switched off. */
export type TreeOptions = { past: boolean; dates: boolean; step?: boolean; fade?: boolean }
export const DEFAULT_TREE_OPTIONS: TreeOptions = { past: false, dates: false }

export type CoupleKind = 'current' | 'past' | 'date'
/** One couple (all their couple connections merged): what it is now, its name and years. */
export type Couple = { a: string; b: string; kind: CoupleKind; label: string; years: string; title: string }

type ParentEdge = { parent: string; child: string; assumed: boolean }


const yearOf = (iso: string) => iso.match(/^(\d{4})/)?.[1] ?? ''

/** "ist verheiratet mit" → "verheiratet", "ist Ex von" → "Ex". */
export function shortCoupleLabel(label: string) {
  const s = label
    .trim()
    .replace(/^(ist|sind)\s+/i, '')
    .replace(/\s+(mit|von)$/i, '')
  return s || label
}

/** what a name is made from (and stands in for it) */
const NAME_KEYS = ['additionalName', 'nickname', 'social', 'org', 'email', 'tel']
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
        if (knownKin(doc, l.from, l.to)) continue // the tree shows how already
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
export const TREE = { R: 30, SLOT: PLACE.SLOT, LANE: 14, /** height of a line of the name, and of the years below */ LINE: 16 }
const NAME_FONT = `500 13px ${FONT_FAMILY}`
const NAME_WIDTH = PLACE.SLOT - 10

export type TreeNode = {
  id: string
  x: number
  y: number
  row: number
  /** the name, broken into lines */
  name: string[]
  /** "1940 – 2010" */
  years: string
  /** a stand-in parent of siblings whose parents aren't known */
  unknown?: boolean
  /** not part of the family, only shown as a past partner or date */
  guest?: boolean
  /** unknown: the children it stands in for */
  children?: string[]
  /** nobody has entered them yet, but they are probably there: what they would be */
}
export type LineStyle = 'solid' | 'dashed' | 'dotted'
export type Point = [number, number]
/**
 * A line: corner points (`pts`, only level and upright pieces, drawn with round corners) or a
 * curve from a to b over the people between (`arc`: x and y of the start, height of the handles,
 * x and y of the end). `id` stays the same when the tree changes, so it can move there.
 * pairs: the connections it stands for (a click opens the first one); from, to: everyone at its ends.
 */
export type TreePath = { id: string; pts?: Point[]; arc?: number[]; style: LineStyle; kind: 'child' | 'couple' | 'other'; title?: string; pairs: [string, string][]; from: string[]; to: string[]; /** the point where three partners meet */ dot?: boolean }
/** a note on a line: what kind of couple and since when (centred on x, bottom at y) */
export type TreeText = { id: string; x: number; y: number; text: string; sub?: string; width: number; title?: string; pair?: [string, string] }
/** "0" for the newest generation, "−1" for the one before it. */
export const generationName = (gen: number) => (gen ? `−${gen}` : '0')

/** gen: how many generations above the newest one; years: first and last known year of birth; names: what people born then are called */
export type TreeRow = { y: number; gen: number; years?: [number, number]; names: string[] }
export type TreeLayout = {
  family: Family
  nodes: Map<string, TreeNode>
  paths: TreePath[]
  texts: TreeText[]
  /** who belongs together, as shown: [parent, child], couples, and others beside each other */
  links: { parents: [string, string][]; couples: [string, string][]; others: [string, string][] }
  /** row 0 at the top */
  rows: TreeRow[]
  width: number
  height: number
}

type Extra = { a: string; b: string; label: string }
/** Who is shown and how they belong together: what the layout is made from. */
type Shown = {
  ids: string[]
  couples: Couple[]
  parentEdges: ParentEdge[]
  unknown: Set<string>
  guests: Set<string>
  extras: Extra[]
  input: ArrangeInput
}

const treeKey = (family: Family, opts: TreeOptions) => `${family.id}:${family.members.length}:${opts.past ? 1 : 0}${opts.dates ? 1 : 0}${opts.step !== false ? 1 : 0}`

/** The tree of a family (memoised per family and options). */
export function treeLayout(doc: Y.Doc, family: Family, opts: TreeOptions): TreeLayout {
  return memoDoc(doc, `tree:${treeKey(family, opts)}`, { ...DEPS, keys: [...DEPS.keys, ...NAME_KEYS, ...GENERATION_KEYS] }, () => layout(doc, family, opts))
}

const shownOf = (doc: Y.Doc, family: Family, opts: TreeOptions) => memoDoc(doc, `treeShown:${treeKey(family, opts)}`, DEPS, () => whoIsShown(doc, family, opts))

/** The family of a person and their generation in it (0 = the newest one). */
export function personInTree(doc: Y.Doc, id: string, opts: TreeOptions): { family: Family; gen: number; generations: number } | null {
  const family = familiesOf(doc).byPerson.get(id)
  if (!family) return null
  const { rowOf, rows } = memoDoc(doc, `treeGen:${treeKey(family, opts)}`, DEPS, () => generationsOf(shownOf(doc, family, opts).input))
  const row = rowOf.get(id)
  return row === undefined ? null : { family, gen: rows - 1 - row, generations: rows }
}

/**
 * Horizontal bars between two rows, each with lines coming from above (`from`) and going down
 * (`to`): which lane each gets (0 = top). Bars that overlap never share a lane, a line going down
 * never lies on one coming from above, and as few lines as possible run through someone else's bar.
 */
function barLanes(bars: { from: number[]; to: number[] }[]): { lanes: number[]; count: number } {
  const GAP = 16
  const span = bars.map((b) => ({ lo: Math.min(...b.from, ...b.to), hi: Math.max(...b.from, ...b.to) }))
  const hits = (xs: number[], s: { lo: number; hi: number }) => xs.filter((x) => x > s.lo - 2 && x < s.hi + 2).length
  const cost = bars.map((a, i) => bars.map((b, j) => (i === j ? 0 : hits(b.from, span[i]) + hits(a.to, span[j]) + 1000 * onTop(a.to, b.from))))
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
/** Upright lines closer than this would look like one. */
const APART = 9
const onTop = (to: number[], from: number[]) => to.filter((x) => from.some((f) => Math.abs(x - f) < APART)).length

function whoIsShown(doc: Y.Doc, family: Family, opts: TreeOptions): Shown {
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
  const extras: Extra[] = []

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
    for (const m of group) if (!parentsOf(m).length) for (const p of common) if (p !== m) parentEdges.push({ parent: p, child: m, assumed: true })
  }
  // siblings with known parents but none shared (half siblings whose other parent is missing)
  for (const [a, b] of sibPairs) {
    const pa = parentsOf(a), pb = parentsOf(b)
    if (pa.length && pb.length && !pa.some((p) => pb.includes(p))) extras.push({ a, b, label: 'Geschwister' })
  }
  for (const [a, b] of kin.relatives) if (shown.has(a) && shown.has(b)) extras.push({ a, b, label: 'verwandt' })

  // older ones first; who has no birth year stays in the order they were added, so that typing a
  // name doesn't move anyone
  const born = new Map<string, number>()
  for (const id of shown) {
    const y = birthYearOf(doc, id)
    if (y) born.set(id, y)
  }
  const added = (id: string) => (getThing(doc, unknown.has(id) ? id.slice('unknown:'.length) : id)?.get('createdAt') as number) ?? 0
  const ids = [...shown].sort((a, b) => (born.get(a) ?? 9999) - (born.get(b) ?? 9999) || added(a) - added(b) || (a < b ? -1 : 1))

  // who must share a row: partners, parents of the same child, siblings without a shared parent
  const coParents: [string, string][] = []
  const parentMap = new Map<string, string[]>()
  for (const e of parentEdges) parentMap.set(e.child, [...(parentMap.get(e.child) ?? []), e.parent])
  for (const ps of parentMap.values()) for (let i = 1; i < ps.length; i++) coParents.push([ps[0], ps[i]])
  const pairs = (list: { a: string; b: string }[]) => list.map((c): [string, string] => [c.a, c.b])
  const input: ArrangeInput = {
    ids,
    parents: parentEdges.map(({ parent, child }) => ({ parent, child })),
    same: [...pairs(couples.filter((c) => c.kind === 'current')), ...coParents, ...pairs(extras.filter((e) => e.label === 'Geschwister'))],
    near: [...pairs(couples.filter((c) => c.kind === 'past')), ...pairs(couples.filter((c) => c.kind === 'date')), ...pairs(extras.filter((e) => e.label !== 'Geschwister'))],
    born,
  }
  input.trios = triosOf(couples)
  // a partner of a parent who isn't entered as a parent: a step-parent (or the other parent, still missing)
  if (opts.step !== false) {
    const step: ArrangeInput['step'] = []
    for (const [child, ps] of parentMap)
      for (const c of couples) {
        if (c.kind !== 'current') continue
        for (const [p, other] of [[c.a, c.b], [c.b, c.a]]) if (ps.includes(p) && !ps.includes(other) && other !== child && !step.some((s) => s.parent === other && s.child === child)) step.push({ parent: other, child })
      }
    input.step = step
  }
  return { ids, couples, parentEdges, unknown, guests, extras, input }
}

/** Three people who are all together with each other. */
function triosOf(couples: Couple[]): string[][] {
  const by = new Map<string, Set<string>>()
  for (const c of couples) {
    if (c.kind !== 'current') continue
    for (const [a, b] of [[c.a, c.b], [c.b, c.a]]) by.set(a, (by.get(a) ?? new Set()).add(b))
  }
  const out: string[][] = []
  for (const [a, as] of by) for (const b of as) if (b > a) for (const c of by.get(b)!) if (c > b && as.has(c)) out.push([a, b, c])
  return out
}

/**
 * Arrangements already made, by what they were made from (so typing a name or a date doesn't
 * arrange anew), and where everyone stood last, so that a change moves as few people as possible.
 */
const arranged = new WeakMap<Y.Doc, { done: Map<string, Arrangement>; last: Map<string, number> }>()

function arrangementOf(doc: Y.Doc, input: ArrangeInput): Arrangement {
  let known = arranged.get(doc)
  if (!known) arranged.set(doc, (known = { done: new Map(), last: new Map() }))
  const key = JSON.stringify([input.ids, input.parents.map((e) => [e.parent, e.child]), input.same, input.near, [...input.born], input.step, input.trios])
  let a = known.done.get(key)
  if (!a) {
    a = arrange(input, known.last)
    if (known.done.size > 30) known.done.clear()
    known.done.set(key, a)
  }
  for (const id of input.ids) known.last.set(id, memberX(a.itemOf.get(id)!, id))
  return a
}

function layout(doc: Y.Doc, family: Family, opts: TreeOptions): TreeLayout {
  const { ids, couples, parentEdges, unknown, guests, extras, input } = shownOf(doc, family, opts)
  const { rowOf, rows: items, nets, itemOf } = arrangementOf(doc, input)
  const rowCount = items.length
  const { R, LANE } = TREE
  const row = (id: string) => rowOf.get(id)!

  // the tree starts at x = 0 (half a slot of room on the left)
  const left = Math.min(...ids.map((id) => memberX(itemOf.get(id)!, id)), ...nets.flatMap((n) => [...n.via.values()].map((v) => v.x + PLACE.SLOT / 2 - LANE))) - PLACE.SLOT / 2
  const xs = new Map(ids.map((id) => [id, memberX(itemOf.get(id)!, id) - left]))
  const xOf = (id: string) => xs.get(id)!
  const mean = (list: number[]) => list.reduce((s, x) => s + x, 0) / list.length

  // three together: one stands above the other two, and their lines meet in one point
  const raised = new Set<string>()
  const trios: { ids: [string, string, string]; key: string }[] = []
  for (const item of new Set(itemOf.values()))
    for (const m of raisedOf(item)) {
      const k = item.members.indexOf(m)
      raised.add(m)
      const three = [item.members[k - 1], m, item.members[k + 1]] as [string, string, string]
      trios.push({ ids: three, key: trioKey(three) })
    }
  const inTrio = new Set(trios.flatMap(({ ids: [a, b, c] }) => [pairKey(a, b), pairKey(b, c), pairKey(a, c)]))
  const isTrio = new Set(trios.map((t) => t.key))
  const adjacent = (a: string, b: string) => {
    const ia = itemOf.get(a)!, ib = itemOf.get(b)!
    return ia === ib && Math.abs(ia.members.indexOf(a) - ia.members.indexOf(b)) === 1 && !inTrio.has(pairKey(a, b))
  }
  const coupleSet = new Map(couples.map((c) => [pairKey(c.a, c.b), c]))
  const label = new Map(
    ids.map((id) => {
      if (unknown.has(id)) return [id, { name: ['Unbekannt'], years: '' }]
      return [id, { name: breakLines(displayName(getThing(doc, id)), NAME_FONT, NAME_WIDTH), years: lifeSpan(doc, id) }]
    }),
  )
  /** Just below the name and the years, if there are any. */
  const labelRoom = (id: string) => R + 14 + TREE.LINE * (label.get(id)!.name.length + (label.get(id)!.years ? 1 : 0))
  const rowRoom = Array.from({ length: rowCount }, (_, r) => Math.max(R + 46, ...ids.filter((id) => row(id) === r && !raised.has(id)).map(labelRoom)))
  /** How far the raised ones of a row stand above it: their name fits in between. */
  const lift = Array.from({ length: rowCount }, (_, r) => Math.max(0, ...[...raised].filter((id) => row(id) === r).map((id) => labelRoom(id) + 22)))

  // ------------------------------------------------ where the lines leave and arrive
  type U = Net & {
    /** from the middle of the line between two partners side by side (or where three meet) */
    viaCouple: boolean
    /** x below each parent, and x of the line down from there */
    ports: number[]
    ux: number
    /** x at each row between, and at each child */
    pass: Map<number, number>
    ends: Map<string, number>
    pLane: number
    /** lane by row of the start */
    lanes: Map<number, number>
  }
  const us: U[] = nets.map((n) => {
    const ports = n.parents.map(xOf)
    const viaCouple = n.kin && n.parents.length === 3 ? isTrio.has(trioKey(n.parents)) : n.kin && n.parents.length === 2 && adjacent(n.parents[0], n.parents[1]) && coupleSet.has(pairKey(n.parents[0], n.parents[1]))
    return {
      ...n,
      viaCouple,
      ports,
      ux: (Math.min(...ports) + Math.max(...ports)) / 2,
      pass: new Map([...n.via].map(([r, v]) => [r, v.x - left])),
      ends: new Map(n.children.map((c) => [c, xOf(c)])),
      pLane: 0,
      lanes: new Map(),
    }
  })
  // several lines from (or to) one person: side by side, ordered by where they lead
  const below = new Map<string, U[]>(), above = new Map<string, U[]>()
  for (const u of us) {
    if (!u.viaCouple) for (const p of u.parents) below.set(p, [...(below.get(p) ?? []), u])
    for (const c of u.children) above.set(c, [...(above.get(c) ?? []), u])
  }
  for (const [p, own] of below) {
    const towards = (u: U) => (u.parents.length > 1 ? u.ux : u.pass.get(u.row + 1) ?? mean(u.children.map(xOf)))
    own.sort((a, b) => towards(a) - towards(b))
    // below a raised one the middle belongs to all three
    const half = own.length >> 1
    own.forEach((u, i) => (u.ports[u.parents.indexOf(p)] = xOf(p) + (raised.has(p) ? (i < half ? i - half : i - half + 1) : i - (own.length - 1) / 2) * LANE))
  }
  for (const [c, own] of above) {
    if (own.length < 2) continue
    const from = (u: U) => u.pass.get(row(c) - 1) ?? u.ux
    own.sort((a, b) => from(a) - from(b))
    own.forEach((u, i) => u.ends.set(c, xOf(c) + (i - (own.length - 1) / 2) * LANE))
  }
  // a line from a bar below several parents may go down anywhere: not where another one already does
  const downX = new Map<number, number[]>()
  const isBar = (u: U) => !u.viaCouple && u.parents.length > 1
  for (const u of us) {
    for (const [r, x] of u.pass) downX.set(r, [...(downX.get(r) ?? []), x])
    if (!isBar(u)) {
      if (u.parents.length === 1) u.ux = u.ports[0]
      downX.set(u.row, [...(downX.get(u.row) ?? []), u.ux])
    }
  }
  for (const u of us) {
    if (!isBar(u)) continue
    const lo = Math.min(...u.ports), hi = Math.max(...u.ports)
    const taken = [...(downX.get(u.row) ?? []), ...us.filter((o) => isBar(o) && o.row === u.row).flatMap((o) => o.ports)]
    u.ux = [0, 1, -1, 2, -2, 3, -3, 4, -4].map((i) => u.ux + i * LANE).find((x) => x > lo && x < hi && taken.every((t) => Math.abs(t - x) >= LANE - 1)) ?? u.ux
    downX.set(u.row, [...(downX.get(u.row) ?? []), u.ux])
  }
  // almost straight: make it straight, start and end give in a little (never so far that the line
  // comes close to a person or another line)
  const NEAR = 24
  const free = (r: number, x: number, own: U) => ids.every((id) => row(id) !== r || Math.abs(xOf(id) - x) > PLACE.SLOT / 2 + 4) && us.every((o) => o === own || !o.pass.has(r) || Math.abs(o.pass.get(r)! - x) >= LANE - 2)
  for (const u of us) {
    const movable = u.viaCouple || (u.parents.length === 1 && below.get(u.parents[0])!.length === 1 && !raised.has(u.parents[0]))
    for (let r = u.row; r + 1 < rowCount; r++) {
      const from = u.pass.get(r) ?? u.ux
      const ends = u.children.filter((c) => row(c) === r + 1 && above.get(c)!.length === 1).map((c) => ({ c, d: xOf(c) - from }))
      const near = ends.sort((a, b) => Math.abs(a.d) - Math.abs(b.d))[0]
      if (near && Math.abs(near.d) <= NEAR) {
        const mid = from + (near.d * (r === u.row && movable ? 0.5 : 0))
        if (Math.abs(xOf(near.c) - mid) <= NEAR / 2) {
          if (r === u.row) u.ux = mid
          u.ends.set(near.c, mid)
          continue
        }
      }
      const on = u.pass.get(r + 1)
      if (on !== undefined && Math.abs(on - from) <= NEAR && free(r + 1, from, u)) u.pass.set(r + 1, from)
    }
  }

  // ------------------------------------------------ lanes, and rows tall enough for them
  const parentLanes = Array.from({ length: rowCount }, (_, r) => {
    const bars = us.filter((u) => u.row === r && isBar(u))
    const { lanes, count } = barLanes(bars.map((u) => ({ from: u.ports, to: [u.ux] })))
    bars.forEach((u, i) => (u.pLane = lanes[i]))
    return count
  })
  /** The lines of a net from row r to the next: where from, and to where. */
  const step = (u: U, r: number) => {
    const to = u.children.filter((c) => row(c) === r + 1).map((c) => u.ends.get(c)!)
    const on = u.pass.get(r + 1)
    return { from: u.pass.get(r) ?? u.ux, to: on === undefined ? to : [...to, on] }
  }
  const childLanes = Array.from({ length: rowCount }, (_, r) => {
    const here = us.filter((u) => u.row <= r && step(u, r).to.length)
    const arrange = () => {
      const bars = here.map((u) => ({ u, ...step(u, r) })).filter((b) => b.to.some((x) => Math.abs(x - b.from) >= 1))
      const { lanes, count } = barLanes(bars.map((b) => ({ from: [b.from], to: b.to })))
      bars.forEach((b, i) => b.u.lanes.set(r, lanes[i]))
      return { bars, lanes, count }
    }
    for (let guard = 0; ; guard++) {
      const { bars, lanes, count } = arrange()
      // a line going down on top of one that comes from above further down: move its end aside
      let moved = false
      for (const [i, a] of bars.entries())
        for (const [j, b] of bars.entries()) {
          if (i === j || lanes[i] >= lanes[j] || !onTop(a.to, [b.from])) continue
          const aside = b.from + (b.to.some((x) => x > b.from) ? -APART : APART)
          for (const c of a.u.children) if (row(c) === r + 1 && Math.abs(a.u.ends.get(c)! - b.from) < APART) {
            const others = above.get(c)!.filter((o) => o !== a.u).map((o) => o.ends.get(c)!)
            a.u.ends.set(c, [aside, 2 * b.from - aside].find((x) => others.every((o) => Math.abs(o - x) >= APART)) ?? aside)
          }
          if (a.u.pass.has(r + 1) && Math.abs(a.u.pass.get(r + 1)! - b.from) < APART) a.u.pass.set(r + 1, aside)
          moved = true
        }
      if (!moved || guard > 3) return count
    }
  })

  // arcs over the ones between, from shoulder to shoulder: the wider the higher, each on its own level
  type Arc = { a: string; b: string; xa: number; xb: number; level: number }
  const arcs = new Map<object, Arc>()
  for (const e of [...couples, ...extras]) {
    if (row(e.a) !== row(e.b) || adjacent(e.a, e.b) || inTrio.has(pairKey(e.a, e.b))) continue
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
    const r = row(c.a)
    for (const o of byWidth.slice(0, i)) if (row(o.a) === r && o.xa < c.xb && c.xa < o.xb) c.level = Math.max(c.level, o.level + 1)
    arcLevels[r] = Math.max(arcLevels[r], c.level + 1)
  }
  const ARC = 20
  const arcRoom = (r: number) => Math.max(0, (arcLevels[r] ?? 0) - 1) * ARC

  /** First parent bar and first child bar below a row, last child bar above one. */
  const parentBar = (r: number) => rowRoom[r] + 14
  const firstBar = (r: number) => parentBar(r) + (parentLanes[r] ? (parentLanes[r] - 1) * LANE + 38 : 28)
  const lastBar = (r: number) => R + 58 + arcRoom(r) + (lift[r] ?? 0)
  const rowYs: number[] = []
  // room above the first row for arcs between partners that aren't side by side
  let y = R + 30 + (arcLevels[0] ? 20 : 0) + arcRoom(0) + lift[0]
  for (let r = 0; r < rowCount; r++) {
    rowYs.push(y)
    y += firstBar(r) + Math.max(0, childLanes[r] - 1) * LANE + lastBar(r + 1)
  }
  const yOf = (id: string) => rowYs[row(id)] - (raised.has(id) ? lift[row(id)] : 0)
  const barY = (u: U, r: number) => rowYs[r] + firstBar(r) + (u.lanes.get(r) ?? 0) * LANE

  // ------------------------------------------------ lines
  const paths: TreePath[] = []
  const texts: TreeText[] = []
  const styleOf = (k: CoupleKind): LineStyle => (k === 'current' ? 'solid' : k === 'past' ? 'dashed' : 'dotted')
  /** The arc's line, and where its note goes (below its middle). */
  const arcLine = ({ a, b, xa, xb, level }: Arc) => {
    const ya = Math.min(yOf(a), yOf(b))
    const start = (x: number, id: string) => yOf(id) - Math.sqrt((R + 5) ** 2 - (x - xOf(id)) ** 2)
    const sa = start(xa, a), sb = start(xb, b)
    // a curve's middle is a quarter of the ends and three quarters of the handles
    const peak = ya - R - 23 - level * ARC
    return { arc: [xa, sa, (peak - (sa + sb) / 8) / 0.75, xb, sb], x: (xa + xb) / 2, y: peak + 17 }
  }
  const beside: { e: { a: string; b: string }; style: LineStyle; kind: 'couple' | 'other'; text: string; years: string; title: string }[] = [
    ...couples.map((c) => ({ e: c, style: styleOf(c.kind), kind: 'couple' as const, text: c.label, years: c.years, title: c.title })),
    ...extras.map((e) => ({ e, style: 'dashed' as const, kind: 'other' as const, text: e.label, years: '', title: e.label })),
  ]
  /** what is said about two people who don't share a row */
  const apart = new Map<string, (typeof beside)[number]>()
  for (const c of beside) {
    const [a, b] = xOf(c.e.a) < xOf(c.e.b) ? [c.e.a, c.e.b] : [c.e.b, c.e.a]
    const id = `${c.kind}:${pairKey(a, b)}`
    // nothing to open where one isn't entered
    const pair: [string, string] = [a, b]
    const pairs = pair ? [pair] : []
    if (inTrio.has(pairKey(a, b)) && c.kind === 'couple') continue
    if (row(a) !== row(b)) {
      if (!apart.has(pairKey(a, b))) apart.set(pairKey(a, b), c)
      continue
    }
    const ya = yOf(a), xa = xOf(a), xb = xOf(b)
    const arc = arcs.get(c.e)
    if (!arc) {
      paths.push({ id, pts: [[xa + R + 6, ya], [xb - R - 6, ya]], style: c.style, kind: c.kind, title: c.title, pairs, from: [a], to: [b] })
      if (c.text) texts.push({ id, x: (xa + xb) / 2, y: ya - 6, text: c.text, sub: c.years || undefined, width: Math.max(60, xb - xa - 2 * R - 12), title: c.title, pair })
    } else {
      const line = arcLine(arc)
      paths.push({ id, arc: line.arc, style: c.style, kind: c.kind, title: c.title, pairs, from: [a], to: [b] })
      if (c.text) texts.push({ id, x: line.x, y: line.y, text: c.years ? `${c.text} · ${c.years}` : c.text, width: 140, title: c.title, pair })
    }
  }
  for (const { ids: [a, up, b], key } of trios) {
    const y = rowYs[row(a)], x = xOf(up)
    const all = [pairKey(a, up), pairKey(up, b), pairKey(a, b)].map((k) => coupleSet.get(k)!)
    const same = (k: 'label' | 'years') => (all.every((c) => c[k] === all[0][k]) ? all[0][k] : '')
    const title = all.map((c) => c.title).join('\n')
    // each line opens another one of the three connections
    const lines: [string, Point, [string, string]][] = [[a, [xOf(a) + R + 6, y], [up, b]], [up, [x, yOf(up) + labelRoom(up)], [b, a]], [b, [xOf(b) - R - 6, y], [a, up]]]
    for (const [p, from, others] of lines) paths.push({ id: `trio:${key}:${p}`, pts: [from, [x, y]], style: 'solid', kind: 'couple', title, pairs: others.map((o) => [p, o]), from: [p], to: others })
    paths.push({ id: `trio:${key}`, pts: [[x, y]], dot: true, style: 'solid', kind: 'couple', pairs: [], from: [a], to: [up, b] })
    // that they are together is plain to see; below the line, as the name of the third is above it
    const says = [same('label'), same('years')].filter((t) => t && t !== 'zusammen')
    if (says.length) texts.push({ id: `trio:${key}`, x: (xOf(a) + R + 6 + x) / 2, y: y + 4 + 13 * says.length, text: says[0], sub: says[1], width: x - xOf(a) - R - 6, title, pair: [a, b] })
  }
  const assumed = new Set(parentEdges.filter((e) => e.assumed).map((e) => e.parent + '>' + e.child))
  for (const u of us) {
    const real = u.parents.filter((p) => !unknown.has(p))
    let uy = rowYs[u.row]
    if (isBar(u)) {
      // several parents that aren't a couple side by side: a bar below their names
      uy += parentBar(u.row) + u.pLane * LANE
      u.parents.forEach((p, i) =>
        paths.push({ id: `port:${u.id}:${p}`, pts: [[u.ports[i], yOf(p) + labelRoom(p)], [u.ports[i], uy], [u.ux, uy]], style: 'solid', kind: 'child', pairs: unknown.has(p) ? [] : u.children.map((c) => [p, c]), from: [p], to: u.children }),
      )
    } else if (!u.viaCouple) uy = yOf(u.parents[0]) + labelRoom(u.parents[0])
    // each child's line starts at its parents: brothers and sisters share the way until they part
    for (const c of u.children) {
      const pts: Point[] = [[u.ux, uy]]
      for (let r = u.row; r < row(c); r++) {
        const to = r + 1 === row(c) ? u.ends.get(c)! : u.pass.get(r + 1)!
        pts.push([pts[pts.length - 1][0], barY(u, r)], [to, barY(u, r)])
      }
      pts.push([pts[pts.length - 1][0], yOf(c) - R - 4])
      if (u.kin) {
        const guessed = u.parents.some((p) => assumed.has(p + '>' + c))
        paths.push({ id: above.get(c)!.filter((o) => o.kin).length < 2 ? `child:${c}` : `child:${c}:${u.id}`, pts, style: guessed ? 'dashed' : 'solid', kind: 'child', title: guessed ? 'vermutet' : undefined, pairs: real.map((p) => [p, c]), from: u.parents, to: [c] })
        continue
      }
      if (u.step) {
        const [p] = u.parents
        const name = (id: string) => displayName(getThing(doc, id))
        const via = couples.filter((o) => o.kind === 'current' && (o.a === p || o.b === p)).map((o) => (o.a === p ? o.b : o.a)).find((o) => parentEdges.some((e) => e.parent === o && e.child === c))
        paths.push({ id: `step:${p}>${c}`, pts, style: 'dashed', kind: 'other', title: `${name(p)} ist nicht als Elternteil von ${name(c)} eingetragen${via ? `, aber mit ${name(via)} zusammen` : ''}`, pairs: [[p, c]], from: [p], to: [c] })
        continue
      }
      const what = apart.get(pairKey(u.parents[0], c))
      const pair: [string, string] = [u.parents[0], c]
      const id = `apart:${pairKey(...pair)}`
      paths.push({ id, pts, style: what?.style === 'dotted' ? 'dotted' : 'dashed', kind: 'other', title: what?.title ?? 'Widerspruch: beide sind als Elternteil des anderen eingetragen', pairs: [pair], from: [pair[0]], to: [pair[1]] })
      // the note: on the last level piece, or beside the line where that is too short
      const [from, to] = [pts[pts.length - 3], pts[pts.length - 2]]
      const wide = Math.abs(from[0] - to[0]) >= 70
      if (what) texts.push({ id, x: wide ? (from[0] + to[0]) / 2 : to[0] + 60, y: wide ? to[1] - 5 : to[1] + 18, text: what.years ? `${what.text} · ${what.years}` : what.text, width: 110, title: what.title, pair })
    }
  }

  // ------------------------------------------------ people
  const nodes = new Map<string, TreeNode>()
  for (const id of ids)
    nodes.set(id, {
      id,
      x: xOf(id),
      y: yOf(id),
      row: row(id),
      ...label.get(id)!,
      unknown: unknown.has(id) || undefined,
      guest: guests.has(id) || undefined,
      children: unknown.has(id) ? parentEdges.filter((e) => e.parent === id).map((e) => e.child) : undefined,
    })
  return {
    family,
    nodes,
    paths,
    texts,
    links: { parents: parentEdges.map((e) => [e.parent, e.child]), couples: couples.map((c) => [c.a, c.b]), others: extras.map((e) => [e.a, e.b]) },
    rows: rowYs.map((y, r) => {
      const born = ids.filter((id) => row(id) === r).flatMap((id) => birthYearOf(doc, id) ?? [])
      return { y, gen: rowCount - 1 - r, years: born.length ? [Math.min(...born), Math.max(...born)] : undefined, names: namedGenerations(doc).filter((g) => g.label && born.some((b) => isBornIn(g, b))).map((g) => g.label) }
    }),
    width: Math.max(...ids.map(xOf)) + PLACE.SLOT / 2,
    height: rowYs[rowCount - 1] + rowRoom[rowCount - 1] + 40,
  }
}

/** A line as an SVG path: corner points with round corners, or a curve. */
export function pathData({ pts, arc }: Pick<TreePath, 'pts' | 'arc'>): string {
  if (arc) {
    const [xa, ya, h, xb, yb] = arc
    return `M ${xa} ${ya} C ${xa} ${h} ${xb} ${h} ${xb} ${yb}`
  }
  const ps = (pts ?? []).filter((p, i, all) => !i || Math.abs(p[0] - all[i - 1][0]) + Math.abs(p[1] - all[i - 1][1]) > 0.5)
  if (!ps.length) return ''
  // a dot: the round end of a line without length
  if (ps.length === 1) return `M ${ps[0][0]} ${ps[0][1]} h 0.01`
  let d = `M ${ps[0][0]} ${ps[0][1]}`
  for (let i = 1; i < ps.length; i++) {
    const [x, y] = ps[i], next = ps[i + 1]
    if (!next) {
      d += ` L ${x} ${y}`
      continue
    }
    const [px, py] = ps[i - 1]
    const before = Math.hypot(x - px, y - py), after = Math.hypot(next[0] - x, next[1] - y)
    const r = Math.min(12, before / 2, after / 2)
    d += ` L ${x + ((px - x) / before) * r} ${y + ((py - y) / before) * r} Q ${x} ${y} ${x + ((next[0] - x) / after) * r} ${y + ((next[1] - y) / after) * r}`
  }
  return d
}
