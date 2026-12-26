import { wordText } from './words'
import { known, tr } from '../i18n'
import type * as Y from 'yjs'
import { ORG_DATE_LABELS } from './fields'
import { orgKindInfo } from './legalForms'
import { categoryOf, collator, dateWithLabel, displayName, endedBy, getThing, isDepartment, kindOf, linkEnded, linksOf, liveThings, memoDoc, personSubInfoParts, propValue, val, VISIBLE_KEYS, type Link, dateVal } from './ops'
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
 * as far as nothing touches. Other connections between two organisations are dashed lines (see
 * looseRoutes). Lines keep the same distance (STEP) to cards and to each other.
 */

/** `loose`: the dashed lines (missing in what older versions saved: on) */
export type OrgChartOptions = { former: boolean; people: boolean; loose?: boolean }
export const DEFAULT_ORG_CHART_OPTIONS: OrgChartOptions = { former: false, people: true, loose: true }

export type OrgPerson = {
  id: string
  name: string
  /** sub-info as in the lists, without the organisations of this chart */
  sub: string
  /** only what is known: just belonging to it says nothing new here */
  roles: string[]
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

const DEPS = { links: true, keys: ['name', 'orgKind', 'legalForm', 'nonprofit', 'date', 'role', ...VISIBLE_KEYS, 'adr', 'fromKinds', 'toKinds', 'roleType'] }

const dissolved = (doc: Y.Doc, id: string) => {
  const d = dateWithLabel(getThing(doc, id), ORG_DATE_LABELS.dissolved)?.[1]
  return !!d && endedBy(propValue(d))
}

function peopleOf(doc: Y.Doc, org: string, former: boolean, inside: Set<string>, orgNames: Set<string>): OrgPerson[] {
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
    const roles = [...new Set(shown.map((l) => wordText(doc, val(l.t, 'role').trim())).filter(Boolean))]
    // who founded it did more than belong to it
    if (!roles.length && shown.some((l) => l.category === 'founded')) roles.push(known('Gründung'))
    const key = shown.map((l) => periodSortKey(dateVal(l.t, 'start'), dateVal(l.t, 'end'))).sort(comparePeriods)[0]
    const t = getThing(doc, id)
    const name = displayName(t)
    const sub = personSubInfoParts(doc, id, t).filter((x) => !orgNames.has(x)).join(' • ')
    return { id, name, sub, lead, former: !now.length, below: !lead && !roles.length && inside.has(id), roles, key }
  })
  return out
    .sort((a, b) => Number(a.former) - Number(b.former) || Number(b.lead) - Number(a.lead) || Number(a.below) - Number(b.below) || Number(!a.roles.length) - Number(!b.roles.length) || comparePeriods(a.key, b.key) || collator.compare(a.name, b.name))
    .map(({ id, name, sub, roles, lead, former, below }) => ({ id, name, sub, roles, lead, former, below }))
}

/** All charts, biggest first: organisations with something below them or somebody who leads them. */
export function orgCharts(doc: Y.Doc, former: boolean): { list: OrgChart[]; byOrg: Map<string, OrgChart> } {
  return memoDoc(doc, 'orgCharts:' + former, DEPS, () => {
    const { above, below } = orgStructure(doc)
    const visible = new Set(liveThings(doc, KIND.org).map(([id]) => id).filter((id) => former || !dissolved(doc, id)))
    const holds = (s: { id: string; l: Link }) => visible.has(s.id) && (former || !linkEnded(s.l))
    const orgNames = new Set([...visible].filter((id) => below.has(id) || above.has(id)).map((id) => displayName(getThing(doc, id))))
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
        text: [(l && wordText(doc, val(l.t, 'role').trim())) || '', orgKindInfo(t)].filter((x, i, all) => x && !(i === 1 && x === tr('legalForm.org') && all[0])).join(' · '),
        l,
        former: dissolved(doc, id) || (!!l && linkEnded(l)),
        also: (above.get(id) ?? []).filter((s) => holds(s) && s.id !== parent && !linkEnded(s.l)).map((s) => displayName(getThing(doc, s.id))),
        children: [true, false].flatMap((d) => children.filter((c) => isDepartment(getThing(doc, c.id)) === d)),
        people: peopleOf(doc, id, former, inside, orgNames),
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

export const CARD = { W: 252, MORE: 30, PAD: 6, CAPTION: 22, DIVIDER: 9 }
/** The least distance between a line and a card, and between two lines side by side. */
const STEP = 22
const GAP_X = 2 * STEP, ROUND = 12
/** This many people are shown at once, the others on request. */
const SHOWN = 5
/** More organisations than this with nothing below them take several rows. */
const ONE_ROW = 6
/** An even number per row: the line to the next row goes through the gap in the middle. */
const perRow = (n: number) => (n <= 12 ? 4 : n <= 24 ? 6 : 8)

/** A person in a card, `y` from the card's top. */
export type OrgRow = { person: OrgPerson; y: number; h: number }
/** `leads`: how many of the rows, from the top, are those who lead; `divider`: where the line below them is. */
export type OrgCard = { node: OrgNode; x: number; y: number; h: number; head: number; rows: OrgRow[]; leads: number; divider?: number; more: number; open: boolean }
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

/** How many lines a text takes, broken at its spaces. */
function linesOf(text: string, perLine: number, max: number) {
  let lines = 1, used = 0
  for (const word of text.split(/\s+/)) {
    if (used && used + 1 + word.length > perLine) {
      lines++
      used = 0
    }
    used += (used ? 1 : 0) + word.length
    while (used > perLine) {
      lines++
      used -= perLine
    }
  }
  return Math.min(lines, max)
}
const rowHeight = (p: OrgPerson) =>
  Math.max(38, 10 + linesOf(p.name, 25, 2) * 17 + (p.sub ? linesOf(p.sub, 29, 2) * 14 : 0) + p.roles.reduce((h, role) => h + linesOf(role, 27, 3) * 14 + 6, 0))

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
  const loose = opts.loose === false ? [] : chart.loose
  // dashed lines run between the rows: where there isn't room for them, the rows move apart
  const room = new Map<string, number>()
  let best: { drawing: Drawing; routes: Route[]; tight: number } | undefined
  for (let i = 0; i <= loose.length * 2; i++) {
    const drawing = arrange(chart, opts, open, room)
    const routes = looseRoutes(loose, drawing)
    const tight = routes.reduce((n, x) => n + x.tight, 0)
    if (!best || tight < best.tight) best = { drawing, routes, tight }
    const grow = new Set(routes.flatMap((x) => (x.tight && x.below ? [x.below] : [])))
    if (!grow.size) break
    for (const id of grow) room.set(id, (room.get(id) ?? 0) + 1)
  }
  const { drawing, routes } = best!
  const cards = new Map(drawing.cards.map((c) => [c.node.id, c]))
  const paths: OrgPath[] = [
    // what is over first, so the others are drawn on top where they share a way
    ...[...drawing.lines].sort((x, y) => Number(y.node.former) - Number(x.node.former)).map(({ points, node }) => ({ d: rounded(points), dashed: node.former, pair: node.l && ([node.l.from, node.l.to] as [string, string]) })),
    ...routes.map(({ points, l, text }) => ({ d: rounded(points), dashed: true, loose: true, title: text, pair: [l.from, l.to] as [string, string] })),
  ]
  // the room a dashed line takes around the outside
  const xs = routes.flatMap((x) => x.points.map((p) => p[0])), ys = routes.flatMap((x) => x.points.map((p) => p[1]))
  return { width: Math.max(drawing.width, ...xs), height: Math.max(drawing.height, ...ys), cards, paths }
}

type Drawing = { width: number; height: number; cards: OrgCard[]; lines: Line[]; parent: Map<string, string> }

/** Where the cards stand and how the solid lines run. `room`: extra steps between an organisation and what is below it. */
function arrange(chart: OrgChart, opts: OrgChartOptions, open: Set<string>, room: Map<string, number>): Drawing {
  const cardOf = (node: OrgNode): OrgCard => {
    const head = headHeight(node)
    const own = node.people.filter((p) => !p.below)
    const all = open.has(node.id)
    const few = Math.max(SHOWN, own.filter((p) => p.lead).length)
    const people = !opts.people ? [] : all ? node.people : own.length > few + 1 ? own.slice(0, few) : own
    const more = opts.people ? node.people.length - people.length : 0
    const button = more > 0 || (all && node.people.length > Math.min(own.length, few))
    const leads = people.filter((p) => p.lead).length
    let y = head + (leads ? CARD.CAPTION : 0)
    let divider: number | undefined
    const rows = people.map((person, i): OrgRow => {
      if (leads && i === leads) {
        divider = y + CARD.DIVIDER / 2
        y += CARD.DIVIDER
      }
      const h = rowHeight(person)
      y += h
      return { person, y: y - h, h }
    })
    if (button) y += CARD.MORE
    return { node, x: 0, y: 0, h: rows.length || button ? y + CARD.PAD : head, head, rows, leads, divider, more, open: all }
  }
  /** Cards without anything below them, in rows; the last one centred. */
  const rowsOf = (nodes: OrgNode[], gap: number): Block => {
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
        const at = x + CARD.W / 2, bus = y - STEP
        out.entries.push({ node: c.node, points: i ? [[middle, 0], [middle, bus], [at, bus], [at, y]] : [[at, 0]] })
      })
      y += Math.max(...row.map((c) => c.h)) + gap
    }
    out.taken.push({ x: 0, y: 0, w: width, h: y - gap })
    return out
  }
  /** `level`: the height to count on for the card, so what is below it lines up with what is below its neighbours. */
  const build = (node: OrgNode, level = 0): Block => {
    const c = cardOf(node)
    const self: Block = { in: CARD.W / 2, entries: [{ node, points: [[CARD.W / 2, 0]] }], cards: [c], lines: [], taken: [{ x: 0, y: 0, w: CARD.W, h: c.h }] }
    if (!node.children.length) return self
    const gap = (2 + (room.get(node.id) ?? 0)) * STEP
    const leaves = node.children.filter((n) => !n.children.length)
    const inRows = leaves.length > ONE_ROW
    const single = node.children.filter((n) => n.children.length || !inRows)
    const deep = Math.max(0, ...single.filter((n) => n.children.length).map((n) => cardOf(n).h))
    const blocks = [...single.map((n) => build(n, deep)), ...(inRows ? [rowsOf(leaves, gap)] : [])]
    // side by side, each as far left as the ones before it leave room
    const placed: Block[] = []
    for (const b of blocks) {
      let x = placed.length ? -Infinity : 0
      for (const a of placed.flatMap((p) => p.taken)) for (const t of b.taken) if (a.y < t.y + t.h + STEP && t.y < a.y + a.h + STEP) x = Math.max(x, a.x + a.w + GAP_X - t.x)
      placed.push(moved(b, x, 0))
    }
    const ends = placed.flatMap((b) => b.entries.map((e) => (e.points.length > 1 ? b.in : e.points[0][0])))
    const middle = (Math.min(...ends) + Math.max(...ends)) / 2
    const top = Math.max(c.h, level) + gap, bus = top - STEP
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
  const parent = new Map<string, string>()
  const walk = (n: OrgNode) =>
    n.children.forEach((c) => {
      parent.set(c.id, n.id)
      walk(c)
    })
  walk(chart.root)
  return { width: Math.max(...b.taken.map((r) => r.x + r.w)), height: Math.max(...b.taken.map((r) => r.y + r.h)), cards: b.cards, lines: b.lines, parent }
}

// ---------------------------------------------------------------- dashed lines

/** `tight`: how often it comes too close to something; `below`: the organisation under which more room would help. */
type Route = { l: Link; text: string; points: Point[]; tight: number; below?: string }
type Segment = { x1: number; y1: number; x2: number; y2: number }

const segmentsOf = (points: Point[]): Segment[] =>
  points.slice(1).map(([x, y], i) => ({ x1: Math.min(x, points[i][0]), y1: Math.min(y, points[i][1]), x2: Math.max(x, points[i][0]), y2: Math.max(y, points[i][1]) })).filter((s) => s.x2 - s.x1 + s.y2 - s.y1 > 0.5)

/**
 * The ways of the dashed lines, one after the other: straight across to a neighbour, else through
 * the space above the lower card, around the side, or underneath. Of all of these the one that
 * keeps its distance to cards and to the lines drawn so far, crosses few of them and is short.
 */
function looseRoutes(loose: OrgChart['loose'], drawing: Drawing): Route[] {
  const byId = new Map(drawing.cards.map((c) => [c.node.id, c]))
  const drawn = drawing.lines.flatMap((l) => segmentsOf(l.points))
  const near = STEP - 0.5
  const cost = (points: Point[], a: OrgCard, b: OrgCard) => {
    const segments = segmentsOf(points)
    let tight = 0, crossed = 0, length = 0
    segments.forEach((s, i) => {
      length += s.x2 - s.x1 + s.y2 - s.y1
      const flat = s.y2 - s.y1 < 0.5
      const end = (c: OrgCard) => (i === 0 && c === a) || (i === segments.length - 1 && c === b)
      for (const c of drawing.cards) {
        if (end(c)) continue
        if (s.x2 > c.x && s.x1 < c.x + CARD.W && s.y2 > c.y && s.y1 < c.y + c.h) tight += 20
        else if (s.x2 > c.x - near && s.x1 < c.x + CARD.W + near && s.y2 > c.y - near && s.y1 < c.y + c.h + near) tight++
      }
      for (const o of drawn) {
        const oFlat = o.y2 - o.y1 < 0.5
        if (oFlat !== flat) {
          if (s.x1 < o.x2 && s.x2 > o.x1 && s.y1 < o.y2 && s.y2 > o.y1) crossed++
        } else if (flat ? Math.abs(s.y1 - o.y1) < near && s.x1 < o.x2 + near && s.x2 > o.x1 - near : Math.abs(s.x1 - o.x1) < near && s.y1 < o.y2 && s.y2 > o.y1) tight++
      }
    })
    return { tight, score: tight * 10000 + crossed * 60 + length + points.length * 20 }
  }
  const steps = [...Array(6).keys()]
  // where a line can leave a card at its top or bottom: beside the solid one in the middle
  const ports = (c: OrgCard, towards: number) => [-4, -3, -2, -1, 1, 2, 3, 4].map((i) => c.x + CARD.W / 2 + i * STEP).sort((p, q) => Math.abs(p - towards) - Math.abs(q - towards)).slice(0, 5)
  const middle = (c: OrgCard) => c.x + CARD.W / 2
  return loose.flatMap(({ l, text }): Route[] => {
    const [a, b] = [byId.get(l.from), byId.get(l.to)].sort((p, q) => (p?.x ?? 0) - (q?.x ?? 0))
    if (!a || !b) return []
    const [upper, lower] = a.y <= b.y ? [a, b] : [b, a]
    const ways: { points: Point[]; a: OrgCard; b: OrgCard }[] = []
    if (b.x > a.x + CARD.W && Math.abs(a.y - b.y) < 1) {
      const y = a.y + Math.min(a.head, b.head) / 2
      ways.push({ points: [[a.x + CARD.W, y], [b.x, y]], a, b })
    }
    for (const p of ports(upper, middle(lower)))
      for (const q of ports(lower, middle(upper)))
        for (const i of steps) {
          const y = lower.y - (i + 2) * STEP
          if (y < upper.y + upper.h && y > upper.y) continue
          ways.push({ points: [[p, y > upper.y ? upper.y + upper.h : upper.y], [p, y], [q, y], [q, lower.y]], a: upper, b: lower })
          const low = Math.max(a.y + a.h, b.y + b.h) + (i + 1) * STEP
          ways.push({ points: [[p, upper.y + upper.h], [p, low], [q, low], [q, lower.y + lower.h]], a: upper, b: lower })
        }
    for (const i of steps) {
      const right = Math.max(a.x, b.x) + CARD.W + (i + 1) * STEP, left = Math.min(a.x, b.x) - (i + 1) * STEP
      for (const k of [0, 1]) {
        const ya = a.y + a.head / 2 + k * STEP, yb = b.y + b.head / 2 + k * STEP
        if (ya > a.y + a.h - 8 || yb > b.y + b.h - 8 || Math.abs(ya - yb) < 1) continue
        ways.push({ points: [[a.x + CARD.W, ya], [right, ya], [right, yb], [b.x + CARD.W, yb]], a, b }, { points: [[a.x, ya], [left, ya], [left, yb], [b.x, yb]], a, b })
      }
    }
    const rated = ways.map((w) => ({ ...w, ...cost(w.points, w.a, w.b) }))
    const best = rated.reduce((x, y) => (y.score < x.score ? y : x))
    drawn.push(...segmentsOf(best.points))
    return [{ l, text, points: best.points, tight: best.tight, below: drawing.parent.get(lower.node.id) }]
  })
}
