import type * as Y from 'yjs'
import { ORG_DATE_LABELS } from './fields'
import { orgKindInfo } from './legalForms'
import { categoryOf, collator, dateWithLabel, displayName, endedBy, getThing, isDepartment, kindOf, linkEnded, linksOf, liveThings, memoDoc, propValue, val, type Link } from './ops'
import { isLead, orgOrder, orgStructure } from './orgTree'
import { comparePeriods, periodSortKey } from './period'
import { KIND } from './schema'

/*
 * Organisation charts: one for every organisation that has none above it. Built only from the
 * connections (see orgTree.ts): what belongs to what, who leads it, who is in it. This file says
 * what is in a chart and where it is drawn; src/components/OrgChart.tsx draws it.
 *
 * It always reads from top to bottom: an organisation is a card with its people, what belongs to
 * it stands side by side below, departments first. Many without anything below them take several
 * rows, reached through a gap in the middle of the rows above. Parts of the drawing move together
 * as far as nothing touches. Other connections between two organisations are dashed lines.
 */

export type OrgChartOptions = { former: boolean; people: boolean }
export const DEFAULT_ORG_CHART_OPTIONS: OrgChartOptions = { former: false, people: true }

export type OrgPerson = {
  id: string
  /** role, or how they are connected when there is none */
  text: string
  lead: boolean
  former: boolean
  /** has no role here and is also in something below: only shown when all people are */
  below: boolean
}
export type OrgNode = {
  id: string
  name: string
  /** what it is, or what it is to the one above ("Landesverband") */
  text: string
  /** the connection to the one above */
  l?: Link
  /** dissolved, or no longer part of the one above */
  former: boolean
  /** other organisations it also belongs to (it is drawn once) */
  also: string[]
  /** what belongs to it, departments first */
  children: OrgNode[]
  people: OrgPerson[]
}
/** `loose`: connections between two of its organisations that don't put one below the other */
export type OrgChart = { id: string; root: OrgNode; orgs: string[]; people: string[]; loose: { l: Link; text: string }[] }

const DEPS = { links: true, keys: ['name', 'orgKind', 'legalForm', 'nonprofit', 'date', 'role', 'start', 'end', 'givenName', 'additionalName', 'familyName', 'nickname', 'categoryType', 'directed', 'fromKinds', 'toKinds', 'label', 'labelPast', 'lead'] }

const dissolved = (doc: Y.Doc, id: string) => {
  const d = dateWithLabel(getThing(doc, id), ORG_DATE_LABELS.dissolved)?.[1]
  return !!d && endedBy(propValue(d))
}

/** "ist Mitglied von" → "ist Mitglied": the organisation is the card it stands in. */
const withoutObject = (label: string) => label.replace(/\s+(von|bei|in|für|mit|zu|an)$/i, '')

function peopleOf(doc: Y.Doc, org: string, former: boolean, inside: Set<string>): OrgPerson[] {
  const byPerson = new Map<string, Link[]>()
  for (const l of linksOf(doc, org)) {
    const other = l.from === org ? l.to : l.from
    if (kindOf(getThing(doc, other)) !== KIND.person || (!former && linkEnded(l))) continue
    byPerson.set(other, [...(byPerson.get(other) ?? []), l])
  }
  const out = [...byPerson].map(([id, links]) => {
    const now = links.filter((l) => !linkEnded(l))
    const shown = now.length ? now : links
    const lead = now.some((l) => isLead(doc, l))
    const roles = [...new Set(shown.map((l) => val(l.t, 'role').trim()).filter(Boolean))]
    const kinds = [...new Set(shown.map((l) => withoutObject((linkEnded(l) && categoryOf(doc, l.category).labelPast) || categoryOf(doc, l.category).label)))]
    const text = (roles.length ? roles : kinds).join(', ')
    const key = shown.map((l) => periodSortKey(val(l.t, 'start'), val(l.t, 'end'))).sort(comparePeriods)[0]
    return { id, text, lead, former: !now.length, below: !lead && !roles.length && inside.has(id), roles: roles.length, key, name: displayName(getThing(doc, id)) }
  })
  return out
    .sort((a, b) => Number(a.former) - Number(b.former) || Number(b.lead) - Number(a.lead) || Number(a.below) - Number(b.below) || Number(!a.roles) - Number(!b.roles) || comparePeriods(a.key, b.key) || collator.compare(a.name, b.name))
    .map(({ id, text, lead, former, below }) => ({ id, text, lead, former, below }))
}

/** All charts, biggest first: organisations with something below them or somebody who leads them. */
export function orgCharts(doc: Y.Doc, former: boolean): { list: OrgChart[]; byOrg: Map<string, OrgChart> } {
  return memoDoc(doc, 'orgCharts:' + former, DEPS, () => {
    const { above, below } = orgStructure(doc)
    const visible = new Set(liveThings(doc, KIND.org).map(([id]) => id).filter((id) => former || !dissolved(doc, id)))
    const holds = (s: { id: string; l: Link }) => visible.has(s.id) && (former || !linkEnded(s.l))
    const seen = new Set<string>()
    const node = (id: string, l?: Link, parent?: string): OrgNode => {
      seen.add(id)
      const t = getThing(doc, id)
      const steps = (below.get(id) ?? [])
        .filter(holds)
        // ones that still hold first, so an organisation that moved stands where it is now
        .sort((a, b) => Number(linkEnded(a.l) || dissolved(doc, a.id)) - Number(linkEnded(b.l) || dissolved(doc, b.id)) || collator.compare(displayName(getThing(doc, a.id)), displayName(getThing(doc, b.id))))
      const children: OrgNode[] = []
      for (const s of steps) {
        if (seen.has(s.id)) continue
        // former here, but part of another one now: it is drawn there
        if (linkEnded(s.l) && (above.get(s.id) ?? []).some((x) => x.id !== id && holds(x) && !linkEnded(x.l))) continue
        children.push(node(s.id, s.l, id))
      }
      const inside = new Set(children.flatMap(peopleIn))
      return {
        id,
        name: displayName(t),
        text: [(l && val(l.t, 'role').trim()) || '', orgKindInfo(t)].filter((x, i, all) => x && !(i === 1 && x === 'Organisation' && all[0])).join(' · '),
        l,
        former: dissolved(doc, id) || (!!l && linkEnded(l)),
        also: (above.get(id) ?? []).filter((s) => holds(s) && s.id !== parent && !linkEnded(s.l)).map((s) => displayName(getThing(doc, s.id))),
        children: [true, false].flatMap((d) => children.filter((c) => isDepartment(getThing(doc, c.id)) === d)),
        people: peopleOf(doc, id, former, inside),
      }
    }
    const roots = [...visible].filter((id) => !(above.get(id) ?? []).some(holds))
    const list: OrgChart[] = []
    const byOrg = new Map<string, OrgChart>()
    // whatever is left after the ones without anything above goes in circles: start anywhere
    for (const id of [...roots, ...visible]) {
      if (seen.has(id)) continue
      const root = node(id)
      const orgs = orgsIn(root)
      if (orgs.length === 1 && !root.people.some((p) => p.lead)) continue
      const inside = new Set(orgs)
      const loose = orgs.flatMap((o) =>
        linksOf(doc, o)
          .filter((l) => l.from === o && l.to !== o && inside.has(l.to) && !orgOrder(doc, l) && (former || !linkEnded(l)))
          .map((l) => {
            const c = categoryOf(doc, l.category)
            return { l, text: (linkEnded(l) && c.labelPast) || c.label }
          }),
      )
      const chart = { id, root, orgs, people: [...new Set(peopleIn(root))], loose }
      list.push(chart)
      for (const o of orgs) byOrg.set(o, chart)
    }
    list.sort((a, b) => b.orgs.length - a.orgs.length || b.people.length - a.people.length || collator.compare(a.root.name, b.root.name))
    return { list, byOrg }
  })
}

const orgsIn = (n: OrgNode): string[] => [n.id, ...n.children.flatMap(orgsIn)]
const peopleIn = (n: OrgNode): string[] => [...n.people.map((p) => p.id), ...n.children.flatMap(peopleIn)]

// ---------------------------------------------------------------- where everything is drawn

export const CARD = { W: 252, PERSON: 38, MORE: 30, PAD: 6 }
const GAP_X = 28, LEVEL = 28, ROUND = 14
/** This many people are shown at once, the others on request. */
const SHOWN = 5
/** More organisations than this with nothing below them take several rows. */
const ONE_ROW = 6
/** An even number per row: the line to the next row goes through the gap in the middle. */
const perRow = (n: number) => (n <= 12 ? 4 : n <= 24 ? 6 : 8)

export type OrgCard = { node: OrgNode; x: number; y: number; h: number; head: number; people: OrgPerson[]; more: number; open: boolean }
/** `dashed`: over, or a loose connection. */
export type OrgPath = { d: string; dashed: boolean; loose?: boolean; title?: string; pair?: [string, string] }
export type OrgChartLayout = { width: number; height: number; cards: Map<string, OrgCard>; paths: OrgPath[] }

type Point = [number, number]
type Line = { points: Point[]; node: OrgNode }
type Rect = { x: number; y: number; w: number; h: number }
/**
 * A part of the drawing with its own origin: `in` is where the line from above arrives (at y 0),
 * `entries` the ways from there to its topmost cards, `taken` the room it needs.
 */
type Block = { in: number; entries: Line[]; cards: OrgCard[]; lines: Line[]; taken: Rect[] }

const headHeight = (n: OrgNode) => {
  const lines = Math.min(3, Math.ceil(n.name.length / 22))
  return 34 + lines * 18 + (n.also.length ? 14 : 0)
}

const movedLine = (l: Line, dx: number, dy: number): Line => ({ ...l, points: l.points.map(([x, y]) => [x + dx, y + dy]) })
const moved = (b: Block, dx: number, dy: number): Block => ({
  in: b.in + dx,
  entries: b.entries.map((l) => movedLine(l, dx, dy)),
  cards: b.cards.map((c) => ({ ...c, x: c.x + dx, y: c.y + dy })),
  lines: b.lines.map((l) => movedLine(l, dx, dy)),
  taken: b.taken.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })),
})

/** A line through these points (straight across or down), its corners rounded like in the family tree. */
function rounded(points: Point[]) {
  const p = points.filter((a, i) => !i || Math.abs(a[0] - points[i - 1][0]) + Math.abs(a[1] - points[i - 1][1]) > 0.5)
  let d = `M${p[0][0]} ${p[0][1]}`
  for (let i = 1; i < p.length; i++) {
    const [x, y] = p[i], [px, py] = p[i - 1]
    const next = p[i + 1]
    if (!next) return `${d} L${x} ${y}`
    const before = Math.hypot(x - px, y - py), after = Math.hypot(next[0] - x, next[1] - y)
    const r = Math.min(ROUND, before / 2, after / 2)
    d += ` L${x - ((x - px) / before) * r} ${y - ((y - py) / before) * r} Q${x} ${y} ${x + ((next[0] - x) / after) * r} ${y + ((next[1] - y) / after) * r}`
  }
  return d
}

export function orgChartLayout(chart: OrgChart, opts: OrgChartOptions, open: Set<string>): OrgChartLayout {
  const cardOf = (node: OrgNode): OrgCard => {
    const head = headHeight(node)
    const own = node.people.filter((p) => !p.below)
    const all = open.has(node.id)
    const people = !opts.people ? [] : all ? node.people : own.length > SHOWN + 1 ? own.slice(0, SHOWN) : own
    const more = opts.people ? node.people.length - people.length : 0
    const rows = people.length * CARD.PERSON + (more || (all && node.people.length > Math.min(own.length, SHOWN)) ? CARD.MORE : 0)
    return { node, x: 0, y: 0, h: head + (rows ? rows + CARD.PAD : 0), head, people, more, open: all }
  }
  /** Cards without anything below them, in rows; the last one centred. */
  const rowsOf = (nodes: OrgNode[]): Block => {
    const n = perRow(nodes.length)
    const width = n * CARD.W + (n - 1) * GAP_X
    const middle = width / 2
    const out: Block = { in: middle, entries: [], cards: [], lines: [], taken: [] }
    let y = 0
    for (let i = 0; i < nodes.length; i += n) {
      const row = nodes.slice(i, i + n).map(cardOf)
      const left = middle - (row.length * CARD.W + (row.length - 1) * GAP_X) / 2
      row.forEach((c, k) => {
        const x = left + k * (CARD.W + GAP_X)
        out.cards.push({ ...c, x, y })
        // the first row hangs on the line all of them share, the others on one of their own
        const at = x + CARD.W / 2, bus = y - LEVEL
        out.entries.push({ node: c.node, points: i ? [[middle, 0], [middle, bus], [at, bus], [at, y]] : [[at, 0]] })
      })
      y += Math.max(...row.map((c) => c.h)) + 2 * LEVEL
    }
    out.taken.push({ x: 0, y: 0, w: width, h: y - 2 * LEVEL })
    return out
  }
  /** `level`: the height to count on for the card, so what is below it lines up with what is below its neighbours. */
  const build = (node: OrgNode, level = 0): Block => {
    const c = cardOf(node)
    const self: Block = { in: CARD.W / 2, entries: [{ node, points: [[CARD.W / 2, 0]] }], cards: [c], lines: [], taken: [{ x: 0, y: 0, w: CARD.W, h: c.h }] }
    if (!node.children.length) return self
    const leaves = node.children.filter((n) => !n.children.length)
    const inRows = leaves.length > ONE_ROW
    const single = node.children.filter((n) => n.children.length || !inRows)
    const deep = Math.max(0, ...single.filter((n) => n.children.length).map((n) => cardOf(n).h))
    const blocks = [...single.map((n) => build(n, deep)), ...(inRows ? [rowsOf(leaves)] : [])]
    // side by side, each as far left as the ones before it leave room
    const placed: Block[] = []
    for (const b of blocks) {
      let x = placed.length ? -Infinity : 0
      for (const a of placed.flatMap((p) => p.taken)) for (const t of b.taken) if (a.y < t.y + t.h + LEVEL && t.y < a.y + a.h + LEVEL) x = Math.max(x, a.x + a.w + GAP_X - t.x)
      placed.push(moved(b, x, 0))
    }
    const ends = placed.flatMap((b) => b.entries.map((e) => (e.points.length > 1 ? b.in : e.points[0][0])))
    const middle = (Math.min(...ends) + Math.max(...ends)) / 2
    const top = Math.max(c.h, level) + 2 * LEVEL, bus = top - LEVEL
    const out: Block = { in: middle, entries: [{ node, points: [[middle, 0]] }], cards: [{ ...c, x: middle - CARD.W / 2 }], lines: [], taken: [{ x: middle - CARD.W / 2, y: 0, w: CARD.W, h: c.h }, { x: middle - 1, y: c.h, w: 2, h: bus - c.h }] }
    out.taken.push({ x: Math.min(middle, ...ends), y: bus - 1, w: Math.max(middle, ...ends) - Math.min(middle, ...ends), h: 2 })
    for (const p of placed) {
      const b = moved(p, 0, top)
      out.cards.push(...b.cards)
      out.taken.push(...b.taken)
      out.lines.push(...b.lines)
      for (const e of b.entries) out.lines.push({ node: e.node, points: [[middle, c.h], [middle, bus], [e.points[0][0], bus], ...e.points] })
    }
    return out
  }
  const raw = build(chart.root)
  const left = Math.min(...raw.taken.map((r) => r.x))
  const b = moved(raw, -left, 0)
  const cards = new Map(b.cards.map((c) => [c.node.id, c]))
  const paths: OrgPath[] = b.lines
    // what is over first, so the others are drawn on top where they share a way
    .sort((x, y) => Number(y.node.former) - Number(x.node.former))
    .map(({ points, node }) => ({ d: rounded(points), dashed: node.former, pair: node.l && [node.l.from, node.l.to] }))
  for (const [i, { l, text }] of chart.loose.entries()) {
    const [x, y] = [cards.get(l.from), cards.get(l.to)].sort((p, q) => (p?.x ?? 0) - (q?.x ?? 0))
    if (x && y) paths.push({ d: looseLine(x, y, b.cards, i), dashed: true, loose: true, title: text, pair: [l.from, l.to] })
  }
  return { width: Math.max(...b.taken.map((r) => r.x + r.w)), height: Math.max(...b.taken.map((r) => r.y + r.h)), cards, paths }
}

/**
 * Between two cards, `a` being the left one: straight across to a neighbour, else over the top of
 * the lower one, around the side or underneath; the first way that runs behind no card, so it
 * never looks like it ends at another one. `n` keeps several of them apart.
 */
function looseLine(a: OrgCard, b: OrgCard, all: OrgCard[], n: number) {
  const shift = ((n % 3) - 1) * 6
  const ya = a.y + a.head / 2 + shift, yb = b.y + b.head / 2 + shift
  const [upper, lower] = a.y <= b.y ? [a, b] : [b, a]
  const port = (c: OrgCard) => (c === a ? c.x + CARD.W - 40 + shift : c.x + 40 + shift)
  const over = lower.y - 1.5 * LEVEL + shift, under = Math.max(a.y + a.h, b.y + b.h) + LEVEL / 2 + shift
  const right = Math.max(a.x, b.x) + CARD.W + GAP_X / 2 + shift, left = Math.min(a.x, b.x) - GAP_X / 2 + shift
  const ways: Point[][] = [
    ...(b.x > a.x + CARD.W && Math.abs(a.y - b.y) < 1 ? [[[a.x + CARD.W, Math.min(ya, yb)], [b.x, Math.min(ya, yb)]] as Point[]] : []),
    [[port(upper), over > upper.y + upper.h ? upper.y + upper.h : upper.y], [port(upper), over], [port(lower), over], [port(lower), lower.y]],
    [[a.x + CARD.W, ya], [right, ya], [right, yb], [b.x + CARD.W, yb]],
    [[a.x, ya], [left, ya], [left, yb], [b.x, yb]],
    [[port(a), a.y + a.h], [port(a), under], [port(b), under], [port(b), b.y + b.h]],
  ]
  const hits = (way: Point[]) =>
    all.filter((c) =>
      way.slice(1).some(([x, y], i) => {
        const [px, py] = way[i]
        // the ends touch their own cards
        const gap = c === a || c === b ? -1 : 6
        return Math.max(x, px) > c.x - gap && Math.min(x, px) < c.x + CARD.W + gap && Math.max(y, py) > c.y - gap && Math.min(y, py) < c.y + c.h + gap
      }),
    ).length
  const best = ways.map((way) => ({ way, n: hits(way) })).reduce((x, y) => (y.n < x.n ? y : x))
  return rounded(best.way)
}
