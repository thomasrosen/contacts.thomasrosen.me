import type * as Y from 'yjs'
import { ORG_DATE_LABELS } from './fields'
import { orgKindInfo } from './legalForms'
import { categoryOf, collator, dateWithLabel, displayName, endedBy, getThing, isDepartment, kindOf, linkEnded, linksOf, liveThings, memoDoc, propValue, val, type Link } from './ops'
import { isLead, orgStructure } from './orgTree'
import { comparePeriods, periodSortKey } from './period'
import { KIND } from './schema'

/*
 * Organisation charts: one for every organisation that has none above it. Built only from the
 * connections (see orgTree.ts): what belongs to what, who leads it, who is in it. This file says
 * what is in a chart and where it is drawn; src/components/OrgChart.tsx draws it.
 *
 * An organisation is a card with its people. Its departments hang below it on a line at its left,
 * sub-organisations stand side by side below (small ones without anything below them, when there
 * are many, on top of each other in columns).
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
  departments: OrgNode[]
  subs: OrgNode[]
  people: OrgPerson[]
}
export type OrgChart = { id: string; root: OrgNode; orgs: string[]; people: string[] }

const DEPS = { links: true, keys: ['name', 'orgKind', 'legalForm', 'nonprofit', 'date', 'role', 'start', 'end', 'givenName', 'additionalName', 'familyName', 'nickname', 'categoryType', 'directed', 'fromKinds', 'toKinds', 'label', 'labelPast'] }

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
    const kinds = [...new Set(shown.map((l) => (isLead(doc, l) ? 'Leitung' : withoutObject((linkEnded(l) && categoryOf(doc, l.category).labelPast) || categoryOf(doc, l.category).label))))]
    const text = roles.length ? [...(lead ? ['Leitung'] : []), ...roles].join(', ') : lead ? 'Leitung' : kinds.join(', ')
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
        departments: children.filter((c) => isDepartment(getThing(doc, c.id))),
        subs: children.filter((c) => !isDepartment(getThing(doc, c.id))),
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
      const chart = { id, root, orgs, people: [...new Set(peopleIn(root))] }
      list.push(chart)
      for (const o of orgs) byOrg.set(o, chart)
    }
    list.sort((a, b) => b.orgs.length - a.orgs.length || b.people.length - a.people.length || collator.compare(a.root.name, b.root.name))
    return { list, byOrg }
  })
}

const childrenOf = (n: OrgNode) => [...n.departments, ...n.subs]
const orgsIn = (n: OrgNode): string[] => [n.id, ...childrenOf(n).flatMap(orgsIn)]
const peopleIn = (n: OrgNode): string[] => [...n.people.map((p) => p.id), ...childrenOf(n).flatMap(peopleIn)]

// ---------------------------------------------------------------- where everything is drawn

export const CARD = { W: 252, PERSON: 38, MORE: 30, PAD: 6 }
const RAIL = 14, INDENT = 32, GAP_X = 28, GAP_Y = 14, LEVEL = 26
/** This many people are shown at once, the others on request. */
const SHOWN = 5
/** More small sub-organisations than this are put on top of each other. */
const SIDE_BY_SIDE = 3, PER_COLUMN = 6

export type OrgCard = { node: OrgNode; x: number; y: number; h: number; head: number; people: OrgPerson[]; more: number; open: boolean }
export type OrgPath = { d: string; former: boolean; pair?: [string, string] }
export type OrgChartLayout = { width: number; height: number; cards: Map<string, OrgCard>; paths: OrgPath[] }

/** A part of the drawing with its own origin; `in`: where the line from above arrives, `left`: the left edge of its card. */
type Block = { w: number; h: number; in: number; left: number; cards: OrgCard[]; paths: OrgPath[]; head: number }

const headHeight = (n: OrgNode) => {
  const lines = Math.min(3, Math.ceil(n.name.length / 22))
  return 34 + lines * 18 + (n.also.length ? 14 : 0)
}

const moved = (b: Block, dx: number, dy: number): Pick<Block, 'cards' | 'paths'> => ({
  cards: b.cards.map((c) => ({ ...c, x: c.x + dx, y: c.y + dy })),
  paths: b.paths.map((p) => ({ ...p, d: p.d.replace(/([MLHV])([-\d.]+)(?: ([-\d.]+))?/g, (_, c, a, y) => (c === 'V' ? `V${+a + dy}` : c === 'H' ? `H${+a + dx}` : `${c}${+a + dx} ${+y + dy}`)) })),
})

export function orgChartLayout(chart: OrgChart, opts: OrgChartOptions, open: Set<string>): OrgChartLayout {
  const card = (node: OrgNode): Block => {
    const head = headHeight(node)
    const own = node.people.filter((p) => !p.below)
    const all = open.has(node.id)
    const people = !opts.people ? [] : all ? node.people : own.length > SHOWN + 1 ? own.slice(0, SHOWN) : own
    const more = opts.people ? node.people.length - people.length : 0
    const rows = people.length * CARD.PERSON + (more || (all && node.people.length > Math.min(own.length, SHOWN)) ? CARD.MORE : 0)
    const h = head + (rows ? rows + CARD.PAD : 0)
    return { w: CARD.W, h, in: CARD.W / 2, left: 0, head, cards: [{ node, x: 0, y: 0, h, head, people, more, open: all }], paths: [] }
  }
  const pairOf = (n: OrgNode): [string, string] | undefined => n.l && [n.l.from, n.l.to]
  /** Blocks on top of each other, each with a line from the rail at the left. */
  const stack = (blocks: Block[], top: number): Pick<Block, 'w' | 'h' | 'cards' | 'paths'> => {
    const cards: OrgCard[] = [], paths: OrgPath[] = []
    let y = top, w = 0, from = 0
    for (const b of blocks) {
      const m = moved(b, INDENT, y)
      const n = b.cards[0].node
      const at = y + Math.min(b.head / 2, 28)
      cards.push(...m.cards)
      paths.push({ d: `M${RAIL} ${from} V${at} H${INDENT + b.left}`, former: n.former, pair: pairOf(n) }, ...m.paths)
      from = at
      w = Math.max(w, INDENT + b.w)
      y += b.h + GAP_Y
    }
    return { w, h: y - GAP_Y, cards, paths }
  }
  const build = (node: OrgNode): Block => {
    const c = card(node)
    let upper = c
    if (node.departments.length) {
      const s = stack(node.departments.map(build), 0)
      const m = moved({ ...c, ...s }, 0, c.h + GAP_Y)
      // the rail starts at the card
      const first = m.paths[0]
      m.paths[0] = { ...first, d: first.d.replace(/^M\S+ \S+/, `M${RAIL} ${c.h}`) }
      upper = { ...c, w: Math.max(c.w, s.w), h: c.h + GAP_Y + s.h, cards: [...c.cards, ...m.cards], paths: m.paths }
    }
    if (!node.subs.length) return upper
    const leaf = (n: OrgNode) => !n.subs.length && !n.departments.length
    const small = node.subs.filter(leaf)
    const columns: { block: Block; first?: OrgNode }[] = []
    for (const n of node.subs) if (!leaf(n) || small.length <= SIDE_BY_SIDE) columns.push({ block: build(n), first: n })
    if (small.length > SIDE_BY_SIDE) {
      const cols = Math.ceil(small.length / PER_COLUMN), per = Math.ceil(small.length / cols)
      for (let i = 0; i < small.length; i += per) {
        const s = stack(small.slice(i, i + per).map(build), 0)
        columns.push({ block: { ...s, in: RAIL, left: 0, head: 0 } })
      }
    }
    // side by side, each below the line that connects them
    const bus = upper.h + LEVEL, top = bus + LEVEL
    let x = 0
    const placed = columns.map((c) => {
      const at = { ...c, x }
      x += c.block.w + GAP_X
      return at
    })
    const rowW = x - GAP_X
    const ins = placed.map((p) => p.x + p.block.in)
    const middle = (ins[0] + ins[ins.length - 1]) / 2
    let left = middle - CARD.W / 2
    const shift = Math.max(0, -left)
    left += shift
    const spine = left + (node.departments.length ? RAIL : CARD.W / 2)
    const up = moved(upper, left, 0)
    const cards = [...up.cards], paths = [...up.paths]
    const live = placed.some((p) => !p.first || !p.first.former)
    const xs = [spine, ...ins.map((i) => i + shift)]
    paths.push({ d: `M${spine} ${node.departments.length ? c.h : upper.h} V${bus}`, former: !live })
    if (Math.max(...xs) - Math.min(...xs) > 0.5) paths.push({ d: `M${Math.min(...xs)} ${bus} H${Math.max(...xs)}`, former: !live })
    for (const p of placed) {
      const m = moved(p.block, p.x + shift, top)
      cards.push(...m.cards)
      paths.push({ d: `M${p.x + p.block.in + shift} ${bus} V${top}`, former: !!p.first?.former, pair: p.first && pairOf(p.first) }, ...m.paths)
    }
    return { w: Math.max(rowW + shift, left + upper.w), h: top + Math.max(...placed.map((p) => p.block.h)), in: left + CARD.W / 2, left, head: c.head, cards, paths }
  }
  const b = build(chart.root)
  return { width: b.w, height: b.h, cards: new Map(b.cards.map((c) => [c.node.id, c])), paths: b.paths }
}
