import { tr } from '@/i18n'
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force'

/*
 * Graph layout: groups first, then the people in them. Deterministic (same data → same picture on
 * every device) and fast (well under 500 ms for a few thousand people), computed in a worker.
 *
 * 1. Core members have no pull: they are left out of grouping and forces and are placed last,
 *    next to the group they fit best, with the people who only know them circling around them.
 * 2. Groups are found with Louvain community detection (modularity), each community split into
 *    its connected parts afterwards (like Leiden, so a group is never two unrelated halves).
 *    Shared traits count as invisible anchors (an organisation, a street, a part of town, a
 *    postcode, a town, a family name): every member is tied to the anchor, so people of the same
 *    club end up together even if not every connection between them is entered. Anchors are
 *    never drawn; organisations that are hidden in the graph still pull this way.
 *    People left without a group (they only know core members) join the group they share the
 *    most with (town, region, country …), see `adoptLoners`.
 * 3. Every group is laid out on its own, as an island: a group where (nearly) everybody knows
 *    everybody becomes an even circle; a looser one gets a small force layout, around its anchors;
 *    a big one is split again into sub-groups (islands within the island).
 * 4. The islands are packed with a clear gap between them. Related groups sit close to each other:
 *    connections between them, and shared traits of their people (same organisation, same town,
 *    same postcode area or region), so groups in Bonn end up next to groups in Köln, not Berlin.
 *    After a change, groups stay where they were and the picture is turned back to match the last
 *    one, so the graph does not spin. People who belong to several groups about equally ("bridges")
 *    are not put into one of them: they sit in the gap between their groups.
 * 5. Every node takes the room of its name label (a rectangle, measured text width): no two names
 *    overlap, in groups and between them.
 */

export type NodeInfo = {
  core: boolean
  org: boolean
  label: string
  degree: number
  /** width of the name / sub-info line in px (12px / 10px font); 0 = no sub-info */
  nameW: number
  hintW: number
}
/** group: index of the top-level group (island) the node belongs to, -1 for core, loners and bridges */
export type LayoutNode = SimulationNodeDatum & NodeInfo & { id: string; group: number }
export type LayoutEdge = { key: string; a: string; b: string; weight: number; source: LayoutNode | string; target: LayoutNode | string }
/** a shared trait (organisation, address part, family name): pulls its members together, never drawn */
export type Anchor = { id: string; label: string; weight: number; members: string[]; between?: boolean }
export type LayoutGroup = { x: number; y: number; r: number; label: string; size: number }
/** a top-level group as remembered for the next layout: stable key, fingerprint of its inside, its people */
export type IslandMemory = [key: string, sig: string, ids: string[], full?: string]
export type LayoutResult = { nodes: LayoutNode[]; groups: LayoutGroup[]; islands: IslandMemory[] }

export type LayoutRequest = {
  ids: string[]
  info: NodeInfo[]
  pairs: { key: string; a: string; b: string; weight: number }[]
  anchors: Anchor[]
  /** positions from the last layout, so groups stay roughly where they were */
  previous: [string, number, number][]
  /** the top-level groups of the last layout: they keep their key, place and (if unchanged) their inside */
  previousIslands?: IslandMemory[]
  /** where people live (longitude, latitude; mean of their current addresses): new groups are placed like on a map */
  geo?: [string, number, number][]
  first: boolean
}

/** base size by kind, plus a little more for well-connected people and organisations */
export const radius = (n: { core: boolean; org: boolean; degree?: number }) =>
  (n.core ? 22 : n.org ? 17 : 15) + Math.min(12, Math.max(0, Math.sqrt(n.degree ?? 0) - 1) * 4)

/** Room a node takes: circle plus name (and sub-info) below it, with a little air. */
export type Box = { hw: number; top: number; bottom: number }
export function boxOf(n: NodeInfo): Box {
  const r = radius(n)
  return { hw: Math.max(r, Math.max(n.nameW, n.hintW) / 2) + 7, top: r + 5, bottom: r + (n.hintW ? 31 : 19) + 5 }
}

export function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
const seeded = (seed: number) => {
  let s = seed >>> 0
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296
}

const GROUP_GAP = 110 // free space between top-level groups
const SUB_GAP = 46 // between sub-groups inside a group
const SPLIT_MIN = 16 // groups with more people than this are split into sub-groups (if they have any)
const MAX_DEPTH = 3

// ------------------------------------------------------------------ community detection

type Adj = [number, number][][] // node → [neighbour, weight]

/**
 * Louvain (Blondel et al. 2008): move nodes to the neighbouring community with the best
 * modularity gain until nothing moves, merge communities into nodes, repeat. Deterministic
 * (fixed node order). Returns a community number per node.
 */
export function louvain(n: number, adj: Adj, gamma = 1, init?: number[], movable?: boolean[]): number[] {
  let g = { n, adj, self: new Array<number>(n).fill(0) }
  let of = Array.from({ length: n }, (_, i) => i)
  for (let level = 0; level < 20; level++) {
    const k = g.adj.map((es, i) => es.reduce((s, [, w]) => s + w, g.self[i]))
    const m2 = k.reduce((s, x) => s + x, 0)
    if (!m2) break
    // warm start: the first level begins with the given communities instead of every node alone
    const warm = level === 0 && !!init
    const c = warm ? init!.slice() : Array.from({ length: g.n }, (_, i) => i)
    const tot = new Array<number>(g.n).fill(0)
    for (let i = 0; i < g.n; i++) tot[c[i]] += k[i]
    let improved = warm && new Set(c).size < g.n
    const neigh = new Map<number, number>()
    for (let pass = 0; pass < 30; pass++) {
      let moved = 0
      for (let i = 0; i < g.n; i++) {
        if (warm && movable && !movable[i]) continue
        const ci = c[i]
        neigh.clear()
        for (const [j, w] of g.adj[i]) if (j !== i) neigh.set(c[j], (neigh.get(c[j]) ?? 0) + w)
        tot[ci] -= k[i]
        let best = ci, bestGain = (neigh.get(ci) ?? 0) - (gamma * tot[ci] * k[i]) / m2
        for (const [cc, w] of neigh) {
          const gain = w - (gamma * tot[cc] * k[i]) / m2
          if (gain > bestGain + 1e-10 || (Math.abs(gain - bestGain) <= 1e-10 && cc < best && cc !== ci && gain > 0)) {
            best = cc
            bestGain = gain
          }
        }
        tot[best] += k[i]
        if (best !== ci) {
          c[i] = best
          moved++
        }
      }
      if (!moved) break
      improved = true
    }
    if (!improved) break
    // renumber and merge communities into nodes
    const ids = new Map<number, number>()
    for (const x of c) if (!ids.has(x)) ids.set(x, ids.size)
    const cn = ids.size
    const self = new Array<number>(cn).fill(0)
    const agg = Array.from({ length: cn }, () => new Map<number, number>())
    for (let i = 0; i < g.n; i++) {
      const a = ids.get(c[i])!
      self[a] += g.self[i]
      for (const [j, w] of g.adj[i]) {
        const b = ids.get(c[j])!
        if (a === b) self[a] += w
        else agg[a].set(b, (agg[a].get(b) ?? 0) + w)
      }
    }
    of = of.map((x) => ids.get(c[x])!)
    if (cn === g.n) break
    g = { n: cn, adj: agg.map((m) => [...m.entries()]), self }
  }
  return of
}

// ------------------------------------------------------------------ geometry helpers

type P = { x: number; y: number }

/**
 * Pushes overlapping boxes apart (sweep over x, push along the axis with less overlap).
 * `fixed` nodes don't move. Returns the number of overlaps left.
 */
export function removeOverlaps(ids: number[], pos: P[], box: Box[], fixed?: (i: number) => boolean, rounds = 60) {
  let left = 0
  for (let round = 0; round < rounds; round++) {
    const order = [...ids].sort((a, b) => pos[a].x - box[a].hw - (pos[b].x - box[b].hw))
    left = 0
    for (let s = 0; s < order.length; s++) {
      const a = order[s]
      for (let t = s + 1; t < order.length; t++) {
        const b = order[t]
        if (pos[b].x - box[b].hw >= pos[a].x + box[a].hw) break
        const ox = box[a].hw + box[b].hw - Math.abs(pos[a].x - pos[b].x)
        const oy = Math.min(pos[a].y + box[a].bottom, pos[b].y + box[b].bottom) - Math.max(pos[a].y - box[a].top, pos[b].y - box[b].top)
        if (ox <= 0.01 || oy <= 0.01) continue
        left++
        const fa = fixed?.(a), fb = fixed?.(b)
        if (fa && fb) continue
        const sa = fa ? 0 : fb ? 1 : 0.5, sb = fb ? 0 : fa ? 1 : 0.5
        if (ox < oy) {
          const d = pos[a].x < pos[b].x || (pos[a].x === pos[b].x && a < b) ? -1 : 1
          pos[a].x += d * (ox + 0.5) * sa
          pos[b].x -= d * (ox + 0.5) * sb
        } else {
          const ca = pos[a].y + (box[a].bottom - box[a].top) / 2, cb = pos[b].y + (box[b].bottom - box[b].top) / 2
          const d = ca < cb || (ca === cb && a < b) ? -1 : 1
          pos[a].y += d * (oy + 0.5) * sa
          pos[b].y -= d * (oy + 0.5) * sb
        }
      }
    }
    if (!left) break
  }
  return left
}

/** Centre and radius of a circle around all boxes. */
function enclose(ids: number[], pos: P[], box: Box[]) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const i of ids) {
    x0 = Math.min(x0, pos[i].x - box[i].hw)
    x1 = Math.max(x1, pos[i].x + box[i].hw)
    y0 = Math.min(y0, pos[i].y - box[i].top)
    y1 = Math.max(y1, pos[i].y + box[i].bottom)
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  let r = 0
  for (const i of ids)
    for (const [dx, dy] of [[-box[i].hw, -box[i].top], [box[i].hw, -box[i].top], [-box[i].hw, box[i].bottom], [box[i].hw, box[i].bottom]])
      r = Math.max(r, Math.hypot(pos[i].x + dx - cx, pos[i].y + dy - cy))
  return { cx, cy, r }
}

/** A uniform grid of boxes, to find free spots quickly. */
class BoxGrid {
  cells = new Map<string, number[]>()
  pos: P[]
  box: Box[]
  size: number
  constructor(pos: P[], box: Box[], size = 160) {
    this.pos = pos
    this.box = box
    this.size = size
  }
  private keys(x0: number, y0: number, x1: number, y1: number) {
    const out: string[] = []
    for (let gx = Math.floor(x0 / this.size); gx <= Math.floor(x1 / this.size); gx++)
      for (let gy = Math.floor(y0 / this.size); gy <= Math.floor(y1 / this.size); gy++) out.push(gx + ',' + gy)
    return out
  }
  add(i: number) {
    const p = this.pos[i], b = this.box[i]
    for (const k of this.keys(p.x - b.hw, p.y - b.top, p.x + b.hw, p.y + b.bottom)) {
      const c = this.cells.get(k)
      if (c) c.push(i)
      else this.cells.set(k, [i])
    }
  }
  free(p: P, b: Box) {
    for (const k of this.keys(p.x - b.hw, p.y - b.top, p.x + b.hw, p.y + b.bottom))
      for (const j of this.cells.get(k) ?? []) {
        const q = this.pos[j], c = this.box[j]
        if (Math.abs(p.x - q.x) < b.hw + c.hw && Math.min(p.y + b.bottom, q.y + c.bottom) > Math.max(p.y - b.top, q.y - c.top)) return false
      }
    return true
  }
}

// ------------------------------------------------------------------ the layout

type Ctx = {
  n: number // real nodes are 0..n-1, anchors n..
  ids: string[]
  info: NodeInfo[]
  box: Box[]
  adj: Adj // without core members; real ↔ real and real ↔ anchor
  pos: P[]
  anchorLabel: string[]
  anchorId: string[]
  /** where people live, as unit vectors (for the map-like arrangement of the groups) */
  geo: Map<number, [number, number, number]>
  /** shared traits (anchors and wider areas) by member, to arrange the top-level groups */
  traits: { weight: number; members: number[] }[]
}
type Placed = { ids: number[]; r: number } // positions in ctx.pos, centred on (0, 0)

const isReal = (c: Ctx, i: number) => i < c.n

/** Groups within `members`: Louvain on the subgraph, split into connected parts, biggest first. */
/** Modularity of a partition (how much more weight lies inside the communities than by chance). */
export function modularity(adj: Adj, comm: number[], gamma = 1) {
  const k = adj.map((es) => es.reduce((s, [, w]) => s + w, 0))
  const m2 = k.reduce((s, x) => s + x, 0)
  if (!m2) return 0
  let inside = 0
  const tot = new Map<number, number>()
  adj.forEach((es, i) => {
    tot.set(comm[i], (tot.get(comm[i]) ?? 0) + k[i])
    for (const [j, w] of es) if (comm[j] === comm[i]) inside += w
  })
  let expected = 0
  for (const t of tot.values()) expected += t * t
  return inside / m2 - (gamma * expected) / (m2 * m2)
}

/** Every community split into its connected parts (like Leiden: a group is never two unrelated halves). */
function connectedParts(adj: Adj, comm: number[]) {
  const n = adj.length
  const part = new Array<number>(n).fill(-1)
  let parts = 0
  for (let s = 0; s < n; s++) {
    if (part[s] >= 0) continue
    const stack = [s]
    part[s] = parts
    while (stack.length) {
      const i = stack.pop()!
      for (const [j] of adj[i])
        if (part[j] < 0 && comm[j] === comm[s]) {
          part[j] = parts
          stack.push(j)
        }
    }
    parts++
  }
  return part
}

/**
 * Groups within `members`: Louvain on the subgraph, split into connected parts, biggest first.
 * Top level, with the groups of last time (`previous`: group key by node, `unchanged`: nodes whose
 * old group is exactly as it was, connections to the outside included): Louvain starts from those
 * groups and only the people around a change may move at first (like dynamic Leiden), so a
 * small change moves a few people instead of reshuffling all groups, and no change moves nobody.
 * The fresh result is taken instead only if it is clearly better (3 % more modularity).
 */
function communities(c: Ctx, members: number[], previous?: Map<number, string>, unchanged?: Set<number>): number[][] {
  const local = new Map(members.map((g, i) => [g, i]))
  const adj: Adj = members.map((g) => c.adj[g].filter(([j]) => local.has(j)).map(([j, w]) => [local.get(j)!, w]))
  let comm = connectedParts(adj, louvain(members.length, adj))
  if (previous?.size) {
    // every old group starts as one community (named after its first member), new people alone
    const first = new Map<string, number>()
    const init = members.map((g, i) => {
      const key = previous.get(g)
      if (key == null) return i
      if (!first.has(key)) first.set(key, i)
      return first.get(key)!
    })
    // who may move: everybody whose old group changed, and the people they know (not through
    // shared traits: a country everybody has would make everybody movable)
    const movable = members.map((g) => !unchanged?.has(g))
    for (let i = 0; i < members.length; i++)
      if (!unchanged?.has(members[i]) && isReal(c, members[i])) for (const [j] of adj[i]) if (isReal(c, members[j])) movable[j] = true
    const warm = connectedParts(adj, louvain(members.length, adj, 1, init, movable))
    const qc = modularity(adj, comm), qw = modularity(adj, warm)
    if (qw >= qc - 0.03 * Math.abs(qc)) comm = warm
  }
  const byPart = new Map<number, number[]>()
  members.forEach((g, i) => byPart.set(comm[i], [...(byPart.get(comm[i]) ?? []), g]))
  const out = [...byPart.values()]
  const realCount = (g: number[]) => g.filter((i) => isReal(c, i)).length
  return out.sort((a, b) => realCount(b) - realCount(a) || Math.min(...a) - Math.min(...b))
}

/** Everybody on one even circle, neighbours next to each other (for groups where all know all). */
function circleLayout(c: Ctx, real: number[]): Placed {
  const inGroup = new Set(real)
  const w = (i: number, j: number) => c.adj[i].find(([x]) => x === j)?.[1] ?? 0
  const strength = (i: number) => c.adj[i].reduce((s, [j, x]) => s + (inGroup.has(j) ? x : 0), 0)
  const order: number[] = []
  const left = new Set(real)
  let cur = [...real].sort((a, b) => strength(b) - strength(a) || a - b)[0]
  while (left.size) {
    order.push(cur)
    left.delete(cur)
    let next = -1, best = -1
    for (const j of left) {
      const x = w(cur, j)
      if (x > best || (x === best && j < next)) {
        best = x
        next = j
      }
    }
    cur = next
  }
  // every node gets an arc as long as its box is along the circle (wide at top and bottom, tall at the sides)
  const place = (R: number) => {
    const angle0 = (k: number) => -Math.PI / 2 + (k / order.length) * Math.PI * 2
    const need = order.map((i, k) => {
      const a = angle0(k)
      return Math.abs(Math.sin(a)) * 2 * c.box[i].hw + Math.abs(Math.cos(a)) * (c.box[i].top + c.box[i].bottom) + 12
    })
    const total = need.reduce((s, x) => s + x, 0)
    let a = -Math.PI / 2 - (need[0] / total) * Math.PI
    order.forEach((i, k) => {
      const span = (need[k] / total) * Math.PI * 2
      c.pos[i] = { x: Math.cos(a + span / 2) * R, y: Math.sin(a + span / 2) * R }
      a += span
    })
    return total
  }
  const total = place(1)
  place(Math.max(total / (2 * Math.PI), 50))
  removeOverlaps(order, c.pos, c.box)
  return centre(c, order)
}

/** Moves the nodes so their enclosing circle sits at (0, 0). */
function centre(c: Ctx, ids: number[], extra: number[] = []): Placed {
  const real = ids.filter((i) => isReal(c, i))
  const { cx, cy, r } = enclose(real, c.pos, c.box)
  for (const i of [...ids, ...extra]) c.pos[i] = { x: c.pos[i].x - cx, y: c.pos[i].y - cy }
  return { ids: real, r }
}

type SimNode = SimulationNodeDatum & { i: number }

/** d3 force that keeps boxes apart (soft, during the simulation). */
function forceBoxes(c: Ctx, strength = 0.7) {
  let nodes: SimNode[] = []
  const force = () => {
    const pos = nodes.map((n) => ({ x: n.x!, y: n.y! }))
    const boxes = nodes.map((n) => c.box[n.i])
    const ids = nodes.map((_, k) => k).filter((k) => isReal(c, nodes[k].i))
    const before = pos.map((p) => ({ ...p }))
    removeOverlaps(ids, pos, boxes, undefined, 1)
    nodes.forEach((n, k) => {
      n.vx! += (pos[k].x - before[k].x) * strength
      n.vy! += (pos[k].y - before[k].y) * strength
    })
  }
  force.initialize = (ns: SimNode[]) => void (nodes = ns)
  return force
}

/** A small force layout for a loose group, around its anchors. */
function forceLayout(c: Ctx, members: number[], dens = 0, prev?: Map<number, P>): Placed {
  const real = members.filter((i) => isReal(c, i))
  const inGroup = new Set(members)
  // starting spots: the best-connected (anchors first) in the middle, then everyone next to the
  // people they know who are already placed (breadth first), so contacts start out close together
  const strength = (i: number) => c.adj[i].reduce((s, [j, w]) => s + (inGroup.has(j) ? w : 0), 0)
  const byStrength = [...members].sort((a, b) => Number(isReal(c, a)) - Number(isReal(c, b)) || strength(b) - strength(a) || a - b)
  const start = new Map<number, P>()
  // warm start: people who were here before start where they were (only the others are placed
  // anew, next to the people they know), and the simulation only settles what changed
  const warm = !!prev && real.filter((i) => prev.has(i)).length >= real.length / 2
  if (warm) {
    for (const i of real) if (prev!.has(i)) start.set(i, { ...prev!.get(i)! })
    for (let round = 0, added = 1; round < 6 && added; round++) {
      added = 0
      for (const i of members) {
        if (start.has(i)) continue
        const placed = c.adj[i].filter(([j]) => start.has(j) && inGroup.has(j)).map(([j]) => start.get(j)!)
        if (!placed.length) continue
        const m = placed.reduce((s, q) => ({ x: s.x + q.x / placed.length, y: s.y + q.y / placed.length }), { x: 0, y: 0 })
        const a = (hash(String(i)) % 360) * (Math.PI / 180)
        start.set(i, isReal(c, i) ? { x: m.x + Math.cos(a) * 50, y: m.y + Math.sin(a) * 50 } : m)
        added++
      }
    }
  }
  let ring = 0
  for (const root of byStrength) {
    if (start.has(root)) continue
    const a0 = ring * 2.399963
    start.set(root, ring ? { x: Math.cos(a0) * 60 * Math.sqrt(ring), y: Math.sin(a0) * 60 * Math.sqrt(ring) } : { x: 0, y: 0 })
    ring++
    const queue = [root]
    while (queue.length) {
      const i = queue.shift()!
      const next = c.adj[i].filter(([j]) => inGroup.has(j) && !start.has(j)).sort((x, y) => y[1] - x[1] || x[0] - y[0])
      for (const [j] of next) {
        const placed = c.adj[j].filter(([k]) => start.has(k)).map(([k]) => start.get(k)!)
        const m = placed.reduce((s, q) => ({ x: s.x + q.x / placed.length, y: s.y + q.y / placed.length }), { x: 0, y: 0 })
        const a = (hash(String(j)) % 360) * (Math.PI / 180)
        start.set(j, { x: m.x + Math.cos(a) * 50, y: m.y + Math.sin(a) * 50 })
        queue.push(j)
      }
    }
  }
  const nodes: SimNode[] = byStrength.map((i) => ({ i, ...start.get(i)! }))
  const byI = new Map(nodes.map((n) => [n.i, n]))
  const links: { source: SimNode; target: SimNode; w: number; anchor: boolean }[] = []
  for (const i of members)
    for (const [j, w] of c.adj[i])
      if (i < j && inGroup.has(j)) links.push({ source: byI.get(i)!, target: byI.get(j)!, w, anchor: !isReal(c, i) || !isReal(c, j) })
  const deg = new Map<number, number>()
  for (const l of links) for (const n of [l.source, l.target]) deg.set(n.i, (deg.get(n.i) ?? 0) + 1)
  const sim = forceSimulation<SimNode>(nodes)
    .randomSource(seeded(7))
    .alphaDecay(0.035)
    .velocityDecay(0.4)
    .force(
      'link',
      forceLink<SimNode, (typeof links)[number]>(links)
        .distance((l) => (l.anchor ? 60 : Math.max(80, (c.box[l.source.i].hw + c.box[l.target.i].hw) * 0.75) * (1 + dens)))
        .strength((l) => Math.min(1, l.w) / Math.min(deg.get(l.source.i)!, deg.get(l.target.i)!) * (l.anchor ? 0.6 : 1)),
    )
    .force('charge', forceManyBody<SimNode>().strength((n) => (isReal(c, n.i) ? -220 : -40)).distanceMax(500))
    .force('x', forceX<SimNode>(0).strength(0.06))
    .force('y', forceY<SimNode>(0).strength(0.06))
    .force('boxes', forceBoxes(c))
    .stop()
  if (warm) sim.alpha(0.6)
  const ticks = Math.min(260, 120 + Math.round(4000 / Math.max(10, nodes.length)))
  for (let t = 0; t < ticks; t++) sim.tick()
  for (const n of nodes) c.pos[n.i] = { x: n.x!, y: n.y! }
  untangle(c, real)
  removeOverlaps(real, c.pos, c.box)
  return centre(c, real, members.filter((i) => !isReal(c, i)))
}

/** Close together on a sunflower spiral (for many unconnected people of one group). */
function packLayout(c: Ctx, real: number[]): Placed {
  const order = [...real].sort((a, b) => (c.info[a].label < c.info[b].label ? -1 : c.info[a].label > c.info[b].label ? 1 : a - b))
  const avg = order.reduce((s, i) => s + Math.sqrt(2 * c.box[i].hw * (c.box[i].top + c.box[i].bottom)), 0) / order.length
  order.forEach((i, k) => {
    const rr = avg * 0.62 * Math.sqrt(k + 0.5), a = k * 2.399963
    c.pos[i] = { x: Math.cos(a) * rr * 1.3, y: Math.sin(a) * rr }
  })
  removeOverlaps(order, c.pos, c.box)
  return centre(c, order)
}

const cross = (o: P, a: P, b: P) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
/** proper intersection of segments p1-p2 and p3-p4 */
function intersects(p1: P, p2: P, p3: P, p4: P) {
  const d1 = cross(p3, p4, p1), d2 = cross(p3, p4, p2), d3 = cross(p1, p2, p3), d4 = cross(p1, p2, p4)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}
function segDist(p: P, a: P, b: P) {
  const dx = b.x - a.x, dy = b.y - a.y
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}

/**
 * Fewer crossing lines inside a loose group (the force layout stops in the first calm state it
 * finds, which can leave someone on the far side of the people they know). Every person, the
 * least connected first, tries spots around their contacts and takes the one where their lines
 * cross least, no name is covered, no line runs through someone else, and lines stay short.
 * Only within the group, so the rest of the picture stays as it is.
 */
function untangle(c: Ctx, real: number[], passes = 3) {
  if (real.length < 3 || real.length > 40) return
  const set = new Set(real)
  const nb = new Map(real.map((i) => [i, c.adj[i].filter(([j]) => set.has(j)).map(([j]) => j)]))
  const edges: [number, number][] = []
  for (const i of real) for (const j of nb.get(i)!) if (i < j) edges.push([i, j])
  const overlaps = (i: number, p: P, j: number) => {
    const q = c.pos[j], a = c.box[i], b = c.box[j]
    return Math.abs(p.x - q.x) < a.hw + b.hw && Math.min(p.y + a.bottom, q.y + b.bottom) > Math.max(p.y - a.top, q.y - b.top)
  }
  const cost = (i: number, p: P) => {
    let k = 0
    const mine = nb.get(i)!
    for (const o of mine)
      for (const [a, b] of edges) {
        if (a === i || b === i || a === o || b === o) continue
        if (intersects(p, c.pos[o], c.pos[a], c.pos[b])) k += 100
      }
    const r = radius(c.info[i]) + 8
    for (const [a, b] of edges) if (a !== i && b !== i && segDist(p, c.pos[a], c.pos[b]) < r) k += 50
    for (const j of real) {
      if (j === i) continue
      if (overlaps(i, p, j)) k += 200
      for (const o of mine) if (o !== j && segDist(c.pos[j], p, c.pos[o]) < radius(c.info[j]) + 6) k += 30
    }
    for (const o of mine) k += Math.hypot(c.pos[o].x - p.x, c.pos[o].y - p.y) / 30
    return k
  }
  const order = [...real].sort((a, b) => nb.get(a)!.length - nb.get(b)!.length || a - b)
  for (let pass = 0; pass < passes; pass++) {
    let moved = 0
    for (const i of order) {
      const mine = nb.get(i)!
      if (!mine.length) continue
      const here = c.pos[i]
      let best = here, bestCost = cost(i, here)
      if (bestCost < 20) continue
      const m = mine.reduce((s, o) => ({ x: s.x + c.pos[o].x / mine.length, y: s.y + c.pos[o].y / mine.length }), { x: 0, y: 0 })
      for (const rr of mine.length === 1 ? [80, 120, 170] : [0, 60, 110, 170])
        for (let k = 0; k < (rr ? 12 : 1); k++) {
          const a = (k / 12) * Math.PI * 2 + pass * 0.25
          const p = { x: m.x + Math.cos(a) * rr, y: m.y + Math.sin(a) * rr }
          const pc = cost(i, p)
          if (pc < bestCost - 5) {
            best = p
            bestCost = pc
          }
        }
      if (best !== here) {
        c.pos[i] = best
        moved++
      }
    }
    if (!moved) break
  }
}

/** density of connections between the real members */
function density(c: Ctx, real: number[]) {
  if (real.length < 2) return 1
  const set = new Set(real)
  let e = 0
  for (const i of real) for (const [j] of c.adj[i]) if (i < j && set.has(j)) e++
  return e / ((real.length * (real.length - 1)) / 2)
}

function leafLayout(c: Ctx, members: number[], prev?: Map<number, P>): Placed {
  const real = members.filter((i) => isReal(c, i))
  if (real.length === 1) {
    c.pos[real[0]] = { x: 0, y: 0 }
    return centre(c, real)
  }
  const dens = density(c, real)
  // people who only share a trait (same town …) but aren't connected: packed closely around it
  if (dens === 0) return real.length <= 16 ? circleLayout(c, real) : packLayout(c, real)
  if (real.length >= 4 && ((real.length <= 40 && dens >= 0.6) || (real.length <= 20 && dens >= 0.45))) return circleLayout(c, real)
  return forceLayout(c, members, dens, prev)
}

/**
 * Packs islands (circles) with `gap` between them; connected islands attract each other,
 * everything is pulled gently to the middle. `fixed` islands stay where they are.
 */
function packCircles(items: { r: number; x?: number; y?: number; fixed?: boolean; home?: boolean; pull?: number }[], links: [number, number, number][], gap: number) {
  type N = SimulationNodeDatum & { k: number; r: number }
  const nodes: N[] = items.map((it, k) => ({ k, r: it.r, x: it.x, y: it.y, ...(it.fixed ? { fx: it.x ?? 0, fy: it.y ?? 0 } : {}) }))
  // starting spots (where the group was before, if it was): one after the other, the group most
  // related to those already placed next, as close as possible to the ones it is related to
  const sim: Map<number, number>[] = items.map(() => new Map())
  for (const [a, b, w] of links) {
    sim[a].set(b, (sim[a].get(b) ?? 0) + w)
    sim[b].set(a, (sim[b].get(a) ?? 0) + w)
  }
  const placed: number[] = []
  const pull = new Array<number>(items.length).fill(0)
  const place = (k: number) => {
    placed.push(k)
    for (const [j, w] of sim[k]) pull[j] += w
  }
  for (let k = 0; k < items.length; k++) if (nodes[k].x != null && nodes[k].y != null) place(k)
  const left = new Set(items.map((_, k) => k).filter((k) => !placed.includes(k)))
  while (left.size) {
    let next = -1
    for (const k of left) if (next < 0 || pull[k] > pull[next] + 1e-9 || (Math.abs(pull[k] - pull[next]) <= 1e-9 && (items[k].r > items[next].r || (items[k].r === items[next].r && k < next)))) next = k
    left.delete(next)
    const n = nodes[next]
    let tx = 0, ty = 0, tw = 0
    for (const j of placed) {
      const w = sim[next].get(j)
      if (!w) continue
      tx += nodes[j].x! * w
      ty += nodes[j].y! * w
      tw += w
    }
    const target = tw ? { x: tx / tw, y: ty / tw } : { x: 0, y: 0 }
    const step = Math.max(6, n.r * 0.15)
    let spot = target
    for (let t = 0; t < 20000 && placed.length; t++) {
      const rr = step * Math.sqrt(t), a = t * 2.399963
      const p = { x: target.x + Math.cos(a) * rr, y: target.y + Math.sin(a) * rr }
      if (placed.every((j) => Math.hypot(p.x - nodes[j].x!, p.y - nodes[j].y!) >= nodes[j].r + n.r + gap)) {
        spot = p
        break
      }
    }
    n.x = spot.x
    n.y = spot.y
    place(next)
  }
  if (items.length > 1) {
    const maxW = Math.max(1, ...links.map((l) => l[2]))
    const free = (k: number) => (items[k].fixed || (items[k].home && (items[k].pull ?? 0.4) >= 0.4) ? 0 : items[k].home ? 0.15 : 1)
    const sim = forceSimulation<N>(nodes)
      .randomSource(seeded(11))
      .alphaDecay(0.03)
      .velocityDecay(0.45)
      .force('collide', forceCollide<N>((n) => n.r + gap / 2).strength(1).iterations(3))
      .force(
        'link',
        forceLink<N, { source: N | number; target: N | number; w: number }>(links.map(([a, b, w]) => ({ source: a, target: b, w })))
          .distance((l) => (l.source as N).r + (l.target as N).r + gap)
          // groups that have their spot already (old place, map) are held by it, not by their relations
          .strength((l) => (0.04 + 0.25 * (l.w / maxW)) * Math.min(free((l.source as N).k), free((l.target as N).k))),
      )
      // groups that were there before stay close to their old place, the others are pulled to the middle
      .force('x', forceX<N>((n) => (items[n.k].home ? items[n.k].x! : 0)).strength((n) => (items[n.k].home ? (items[n.k].pull ?? 0.4) : 0.05)))
      .force('y', forceY<N>((n) => (items[n.k].home ? items[n.k].y! : 0)).strength((n) => (items[n.k].home ? (items[n.k].pull ?? 0.4) : 0.05)))
      .stop()
    for (let t = 0; t < 240; t++) sim.tick()
  }
  // make sure: no two islands closer than the gap
  for (let round = 0; round < 200; round++) {
    let moved = false
    for (let a = 0; a < nodes.length; a++)
      for (let b = a + 1; b < nodes.length; b++) {
        const A = nodes[a], B = nodes[b]
        let dx = B.x! - A.x!, dy = B.y! - A.y!
        let d = Math.hypot(dx, dy)
        const min = A.r + B.r + gap
        if (d >= min - 0.5) continue
        if (d < 1e-6) {
          dx = Math.cos(a + b)
          dy = Math.sin(a + b)
          d = 1
        }
        const push = min - d + 0.5
        const fa = items[a].fixed, fb = items[b].fixed
        const sa = fa ? 0 : fb ? 1 : 0.5, sb = fb ? 0 : fa ? 1 : 0.5
        A.x! -= (dx / d) * push * sa
        A.y! -= (dy / d) * push * sa
        B.x! += (dx / d) * push * sb
        B.y! += (dy / d) * push * sb
        moved = true
      }
    if (!moved) break
  }
  return nodes.map((n) => ({ x: n.x!, y: n.y! }))
}

/**
 * Lays out `members` (real nodes and anchors) around (0, 0): split into groups, every group an
 * island (recursively), islands packed, bridges in between.
 */
function layoutCluster(c: Ctx, members: number[], depth: number, prev?: Map<number, P>): Placed {
  const real = members.filter((i) => isReal(c, i))
  // a trait (nearly) everybody here shares says nothing about sub-groups: left out inside
  // (so a group of Berliners splits by part of town, workplace or age, not by "Berlin")
  if (real.length <= SPLIT_MIN || depth >= MAX_DEPTH) return leafLayout(c, members, prev)
  const inside = new Set(members)
  const telling = depth > 0 ? members.filter((i) => isReal(c, i) || c.adj[i].filter(([j]) => inside.has(j)).length < real.length * 0.9) : members
  const groups = communities(c, telling).filter((g) => g.some((i) => isReal(c, i)))
  if (groups.length < 2) return leafLayout(c, members, prev)
  return islands(c, groups, depth, SUB_GAP, { previous: prev })
}

/** Previous positions of a group's people relative to their middle (if at least half of them were there). */
function relativeTo(prev: Map<number, P> | undefined, real: number[]): Map<number, P> | undefined {
  if (!prev) return undefined
  const known = real.filter((i) => prev.has(i))
  if (!known.length || known.length < real.length / 2) return undefined
  const mx = known.reduce((s, i) => s + prev.get(i)!.x, 0) / known.length
  const my = known.reduce((s, i) => s + prev.get(i)!.y, 0) / known.length
  return new Map(known.map((i) => [i, { x: prev.get(i)!.x - mx, y: prev.get(i)!.y - my }]))
}

/** Fingerprint of a group with everything it is connected to (also outside): did anything change around it? */
function fullSignature(c: Ctx, members: number[]) {
  const name = (i: number) => (isReal(c, i) ? c.ids[i] : 'a:' + c.anchorId[i - c.n])
  const parts = members.map((i) => name(i) + ':' + c.adj[i].map(([j, w]) => name(j) + '*' + w.toFixed(3)).sort().join(',')).sort()
  return (hash(parts.join(';')) >>> 0).toString(36) + '.' + members.length
}

/** Fingerprint of a group's inside: its people and traits, their connections and the size of their names. */
function signature(c: Ctx, members: number[]) {
  const name = (i: number) => (isReal(c, i) ? c.ids[i] : 'a:' + c.anchorId[i - c.n])
  const inside = new Set(members)
  const parts = members
    .map((i) => {
      const es = c.adj[i].filter(([j]) => inside.has(j)).map(([j, w]) => name(j) + '*' + w.toFixed(3)).sort()
      const b = c.box[i]
      return name(i) + '@' + [b.hw, b.top, b.bottom].map((x) => x.toFixed(1)).join('/') + ':' + es.join(',')
    })
    .sort()
  return (hash(parts.join(';')) >>> 0).toString(36) + '.' + members.length
}

/** Which group every node is in, and who is a bridge (belongs to several groups about equally). */
function findBridges(c: Ctx, groups: number[][]) {
  const groupOf = new Map<number, number>()
  groups.forEach((g, k) => g.forEach((i) => groupOf.set(i, k)))
  const bridges = new Set<number>()
  for (const [i, k] of groupOf) {
    if (!isReal(c, i)) continue
    const per = new Map<number, number>()
    for (const [j, w] of c.adj[i]) {
      const gj = groupOf.get(j)
      if (gj != null) per.set(gj, (per.get(gj) ?? 0) + w)
    }
    const total = [...per.values()].reduce((s, x) => s + x, 0)
    if (per.size >= 2 && (per.get(k) ?? 0) < total * 0.5) bridges.add(i)
  }
  return { groupOf, bridges }
}

/** Islands for the given groups, packed; bridges placed between their groups. */
type V3 = [number, number, number]
const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const norm3 = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
/** longitude, latitude (degrees) → point on the unit sphere */
export const unitOf = (lon: number, lat: number): V3 => {
  const a = (lon * Math.PI) / 180, b = (lat * Math.PI) / 180
  return [Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)]
}

/**
 * Spots for top-level groups that have no old place (`items[k].home` unset), deterministic:
 * 1. Groups whose people have addresses: like on a map around the middle of everybody, north up,
 *    the distance squeezed (logarithmic: a few km between parts of town count about as much as
 *    hundreds between cities). Fitted (turn, scale, shift) onto the groups that kept their old
 *    place, so new groups land on the side of the picture where their region already is.
 * 2. Groups without addresses: between the groups they are related to (connections, shared
 *    traits), like rubber bands, repeated until it settles.
 * 3. The rest: on a ring outside, at an angle that comes from their key.
 * The groups are then pulled towards these spots while packing.
 */
function placeTargets(c: Ctx, laid: { ids: number[]; key?: string }[], items: { r: number; x?: number; y?: number; home?: boolean; pull?: number }[], links: [number, number, number][], gap: number) {
  const K = laid.length
  if (!K) return
  // map position of every group (mean of its people's places)
  const sum: V3 = [0, 0, 0]
  const where = laid.map((p) => {
    const v: V3 = [0, 0, 0]
    let n = 0
    for (const i of p.ids) {
      const g = c.geo.get(i)
      if (!g) continue
      v[0] += g[0]; v[1] += g[1]; v[2] += g[2]
      n++
    }
    sum[0] += v[0]; sum[1] += v[1]; sum[2] += v[2]
    return n ? norm3(v) : null
  })
  const spot: (P | null)[] = items.map((it) => (it.home ? { x: it.x!, y: it.y! } : null))
  if (where.some(Boolean)) {
    const ref = norm3(sum)
    const east = norm3(Math.abs(ref[2]) > 0.999 ? [1, 0, 0] : [-ref[1], ref[0], 0])
    const north: V3 = [ref[1] * east[2] - ref[2] * east[1], ref[2] * east[0] - ref[0] * east[2], ref[0] * east[1] - ref[1] * east[0]]
    const flat = where.map((v) => {
      if (!v) return null
      const km = Math.acos(Math.max(-1, Math.min(1, dot3(v, ref)))) * 6371
      const e = dot3(v, east), n = dot3(v, north), l = Math.hypot(e, n)
      const r = Math.log1p(km / 3)
      return l < 1e-12 ? { x: 0, y: 0 } : { x: (e / l) * r, y: (-n / l) * r }
    })
    // size: about the radius the packed groups will take
    const R = Math.sqrt(items.reduce((s, it) => s + (it.r + gap / 2) ** 2, 0))
    const far = Math.max(1e-9, ...flat.map((q) => (q ? Math.hypot(q.x, q.y) : 0)))
    let geo = flat.map((q) => q && { x: (q.x / far) * R, y: (q.y / far) * R })
    const both = items.map((_, k) => k).filter((k) => spot[k] && geo[k])
    if (both.length >= 2) {
      // turn, scale (and maybe mirror) the map onto the old picture: least squares (Procrustes)
      const m = (f: (k: number) => P) => both.reduce((s, k) => ({ x: s.x + f(k).x / both.length, y: s.y + f(k).y / both.length }), { x: 0, y: 0 })
      const a = m((k) => geo[k]!), b = m((k) => spot[k]!)
      let best = { mir: 1, ang: 0, sc: 1, score: -1 }
      for (const mir of [1, -1]) {
        let sc = 0, ss = 0, nn = 0
        for (const k of both) {
          const px = (geo[k]!.x - a.x) * mir, py = geo[k]!.y - a.y
          const qx = spot[k]!.x - b.x, qy = spot[k]!.y - b.y
          sc += px * qx + py * qy
          ss += px * qy - py * qx
          nn += px * px + py * py
        }
        const score = Math.hypot(sc, ss)
        if (score > best.score * (mir === 1 ? 1 : 1.05)) best = { mir, ang: Math.atan2(ss, sc), sc: nn ? score / nn : 1, score }
      }
      const sc = Math.max(0.2, Math.min(5, best.sc)), cos = Math.cos(best.ang), sin = Math.sin(best.ang)
      geo = geo.map((q) => {
        if (!q) return null
        const x = (q.x - a.x) * best.mir * sc, y = (q.y - a.y) * sc
        return { x: b.x + x * cos - y * sin, y: b.y + x * sin + y * cos }
      })
    } else if (both.length === 1) {
      const k = both[0], dx = spot[k]!.x - geo[k]!.x, dy = spot[k]!.y - geo[k]!.y
      geo = geo.map((q) => q && { x: q.x + dx, y: q.y + dy })
    } else if (spot.some(Boolean)) geo = geo.map(() => null) // no way to relate the map to the old picture
    for (let k = 0; k < K; k++) if (!spot[k] && geo[k]) spot[k] = geo[k]
  }
  if (!spot.some(Boolean)) return // nothing to go by: packed by relations alone, as before
  const fixedSpot = spot.map(Boolean)
  const nb: [number, number][][] = items.map(() => [])
  for (const [a, b, w] of links) {
    nb[a].push([b, w])
    nb[b].push([a, w])
  }
  const placedR = Math.max(...spot.map((q, k) => (q ? Math.hypot(q.x, q.y) + items[k].r : 0)))
  const ring = (k: number) => {
    const a = ((hash(laid[k].key ?? String(k)) % 3600) / 3600) * Math.PI * 2
    const r = placedR + items[k].r + gap
    return { x: Math.cos(a) * r, y: Math.sin(a) * r }
  }
  const cur = spot.map((q) => q)
  for (let round = 0; round < 40; round++)
    for (let k = 0; k < K; k++) {
      if (fixedSpot[k]) continue
      let x = 0, y = 0, w = 0
      for (const [j, wj] of nb[k]) {
        if (!cur[j]) continue
        x += cur[j]!.x * wj
        y += cur[j]!.y * wj
        w += wj
      }
      cur[k] = w ? { x: x / w, y: y / w } : ring(k)
    }
  items.forEach((it, k) => {
    if (it.home || !cur[k]) return
    it.x = cur[k]!.x
    it.y = cur[k]!.y
    it.home = true
    it.pull = fixedSpot[k] ? 0.25 : 0.12
  })
}

type Island = { cx: number; cy: number; r: number; ids: number[]; all: number[]; key?: string; sig?: string }

/**
 * Islands for the given groups, packed; bridges placed between their groups.
 * Top level (`keys`): a group that is unchanged since last time (same key, same fingerprint) keeps
 * its inside and its place exactly; a changed one is laid out again, starting from where its people
 * were, near its old place; a new one goes where it fits best (see `placeTargets`).
 */
function islands(c: Ctx, groups: number[][], depth: number, gap: number, opts: { centre?: Placed; previous?: Map<number, P>; arrange?: boolean; keys?: string[]; prevSig?: Map<string, string> } = {}): Placed & { islands: Island[]; anchored: boolean } {
  const { bridges } = findBridges(c, groups)
  const kept = groups.map((g, k) => ({ g: g.filter((i) => !bridges.has(i)), key: opts.keys?.[k] })).filter((x) => x.g.some((i) => isReal(c, i)))
  const parts = kept.map((x) => x.g)
  const prev = opts.previous
  const laid = kept.map(({ g, key }) => {
    const real = g.filter((i) => isReal(c, i))
    const sig = key != null ? signature(c, g) : undefined
    if (key != null && prev && opts.prevSig?.get(key) === sig && real.every((i) => prev.has(i))) {
      // unchanged: exactly the old picture, around its old middle
      for (const i of real) c.pos[i] = { ...prev.get(i)! }
      const { cx, cy, r } = enclose(real, c.pos, c.box)
      for (const i of g) c.pos[i] = isReal(c, i) ? { x: c.pos[i].x - cx, y: c.pos[i].y - cy } : { x: 0, y: 0 }
      return { ids: real, r, all: g, key, sig, keep: { x: cx, y: cy } as P | null }
    }
    const p = layoutCluster(c, g, depth + 1, relativeTo(prev, real))
    return { ...p, all: g, key, sig, keep: null as P | null }
  })
  // links between islands (sum of connection weights)
  const islandOf = new Map<number, number>()
  parts.forEach((g, k) => g.forEach((i) => islandOf.set(i, k)))
  const lw = new Map<string, number>()
  for (const [i, k] of islandOf)
    for (const [j, w] of c.adj[i]) {
      const kj = islandOf.get(j)
      if (kj == null || kj <= k) continue
      // top level: shared traits are counted below, by members (not through the anchor's island)
      if (opts.arrange && (!isReal(c, i) || !isReal(c, j))) continue
      lw.set(k + ',' + kj, (lw.get(k + ',' + kj) ?? 0) + w)
    }
  // top level: groups whose people share traits belong near each other (same organisation, same
  // town, same area): per trait, its weight × the number of members the smaller side has
  if (opts.arrange)
    for (const t of c.traits) {
      const per = new Map<number, number>()
      for (const i of t.members) {
        const k = islandOf.get(i)
        if (k != null) per.set(k, (per.get(k) ?? 0) + 1)
      }
      const ks = [...per.keys()].sort((x, y) => x - y)
      for (let s = 0; s < ks.length; s++)
        for (let u = s + 1; u < ks.length; u++) {
          const key = ks[s] + ',' + ks[u]
          lw.set(key, (lw.get(key) ?? 0) + t.weight * Math.min(per.get(ks[s])!, per.get(ks[u])!))
        }
    }
  // a bridge ties its islands together, too
  for (const b of bridges) {
    const ks = [...new Set(c.adj[b].map(([j]) => islandOf.get(j)).filter((k): k is number => k != null))].sort((x, y) => x - y)
    for (let s = 0; s < ks.length; s++) for (let t = s + 1; t < ks.length; t++) lw.set(ks[s] + ',' + ks[t], (lw.get(ks[s] + ',' + ks[t]) ?? 0) + 1)
  }
  const off = opts.centre ? 1 : 0
  const links: [number, number, number][] = [...lw.entries()].map(([key, w]) => {
    const [a, b] = key.split(',').map(Number)
    return [a + off, b + off, w]
  })
  const items: { r: number; x?: number; y?: number; fixed?: boolean; home?: boolean; pull?: number }[] = laid.map((p) => {
    if (p.keep) return { r: p.r, x: p.keep.x, y: p.keep.y, fixed: true, home: true }
    // where the group was before (if most of it was there)
    const was = prev && p.ids.map((i) => prev.get(i)).filter((x): x is P => !!x)
    const at = was && was.length >= p.ids.length / 2 ? { x: was.reduce((s, q) => s + q.x, 0) / was.length, y: was.reduce((s, q) => s + q.y, 0) / was.length } : {}
    return { r: p.r, ...at, home: 'x' in at }
  })
  // top level: groups that are new get a spot of their own (map-like, or between their relatives)
  if (opts.arrange && !opts.centre) placeTargets(c, laid, items, links, gap)
  const anchored = items.some((it) => it.home)
  const centres = packCircles(opts.centre ? [{ r: opts.centre.r, x: 0, y: 0, fixed: true }, ...items] : items, links, gap)
  const result: Island[] = []
  laid.forEach((p, k) => {
    const { x, y } = centres[k + off]
    for (const i of p.all) c.pos[i] = { x: c.pos[i].x + x, y: c.pos[i].y + y }
    result.push({ cx: x, cy: y, r: p.r, ids: p.ids, all: p.all, key: p.key, sig: p.sig })
  })
  // bridges: as close as possible to the middle of their contacts, in the free space between islands
  const placed = [...laid.flatMap((p) => p.ids), ...(opts.centre?.ids ?? [])]
  const grid = new BoxGrid(c.pos, c.box)
  for (const i of placed) grid.add(i)
  const circles = [...result.map((r) => ({ x: r.cx, y: r.cy, r: r.r - 12 })), ...(opts.centre ? [{ x: 0, y: 0, r: opts.centre.r - 12 }] : [])]
  const done = new Set(placed)
  const bridgeList = [...bridges].sort((a, b) => c.adj[b].length - c.adj[a].length || a - b)
  for (const b of bridgeList) {
    let sx = 0, sy = 0, sw = 0
    for (const [j, w] of c.adj[b])
      if (done.has(j)) {
        sx += c.pos[j].x * w
        sy += c.pos[j].y * w
        sw += w
      }
    const target = sw ? { x: sx / sw, y: sy / sw } : { x: 0, y: 0 }
    let spot = target
    for (let t = 0; t < 3000; t++) {
      const rr = 9 * Math.sqrt(t), a = t * 2.399963
      const p = { x: target.x + Math.cos(a) * rr, y: target.y + Math.sin(a) * rr }
      if (circles.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < q.r)) continue
      if (!grid.free(p, c.box[b])) continue
      spot = p
      break
    }
    c.pos[b] = spot
    grid.add(b)
    done.add(b)
  }
  const all = [...placed, ...bridgeList]
  // groups that stay where they were are not moved by centring the whole picture
  if (opts.centre || (opts.arrange && anchored)) return { ids: all, r: enclose(all, c.pos, c.box).r, islands: result, anchored }
  return { ...centre(c, all, laid.flatMap((p) => p.all.filter((i) => !isReal(c, i)))), islands: result, anchored }
}

/**
 * Turns (and if need be mirrors) the arrangement of the groups so it matches the last picture as
 * well as possible: a change in the data should not make the whole graph spin. Every group moves
 * as a whole (its inside keeps its shape and its names stay level), people between the groups
 * move with the turn. Least squares fit (Procrustes) of the people who were there before.
 */
function alignTo(c: Ctx, res: Placed & { islands: { cx: number; cy: number; ids: number[]; all: number[] }[] }, previous: Map<number, P>) {
  const pts = res.ids.filter((i) => isReal(c, i) && previous.has(i))
  if (pts.length < 3) return
  let ax = 0, ay = 0, bx = 0, by = 0
  for (const i of pts) {
    ax += c.pos[i].x
    ay += c.pos[i].y
    bx += previous.get(i)!.x
    by += previous.get(i)!.y
  }
  ax /= pts.length
  ay /= pts.length
  bx /= pts.length
  by /= pts.length
  // best rotation, plain and mirrored (x → −x)
  const fit = (m: number) => {
    let sc = 0, ss = 0
    for (const i of pts) {
      const px = (c.pos[i].x - ax) * m, py = c.pos[i].y - ay
      const qx = previous.get(i)!.x - bx, qy = previous.get(i)!.y - by
      sc += px * qx + py * qy
      ss += px * qy - py * qx
    }
    return { m, angle: Math.atan2(ss, sc), score: Math.hypot(sc, ss) }
  }
  const plain = fit(1), mirrored = fit(-1)
  const { m, angle } = mirrored.score > plain.score * 1.05 ? mirrored : plain
  const cos = Math.cos(angle), sin = Math.sin(angle)
  const map = (p: P) => {
    const x = (p.x - ax) * m, y = p.y - ay
    return { x: bx + x * cos - y * sin, y: by + x * sin + y * cos }
  }
  const inIsland = new Set<number>()
  for (const isl of res.islands) {
    // the group's own centre goes where the turn puts it; its people keep their places around it
    const to = map({ x: isl.cx, y: isl.cy })
    const dx = to.x - isl.cx, dy = to.y - isl.cy
    for (const i of isl.all) {
      c.pos[i] = { x: c.pos[i].x + dx, y: c.pos[i].y + dy }
      inIsland.add(i)
    }
    isl.cx = to.x
    isl.cy = to.y
  }
  for (const i of res.ids) if (!inIsland.has(i)) c.pos[i] = map(c.pos[i])
}

/** A core member with the people who only know them (or nobody) on rings around them. */
function sunLayout(c: Ctx, centre: number | null, loners: number[]): Placed {
  const ids = centre == null ? [...loners] : [centre, ...loners]
  if (centre != null) c.pos[centre] = { x: 0, y: 0 }
  let inner = centre != null ? Math.hypot(c.box[centre].hw, c.box[centre].bottom) : 0
  const sorted = [...loners].sort((a, b) => (c.info[a].label < c.info[b].label ? -1 : c.info[a].label > c.info[b].label ? 1 : a - b))
  let k = 0
  while (k < sorted.length) {
    const R = centre == null && k === 0 && sorted.length === 1 ? 0 : inner + 40
    const circ = 2 * Math.PI * R
    const ring: number[] = []
    let used = 0
    while (k < sorted.length) {
      const need = 2 * c.box[sorted[k]].hw + 8
      if (ring.length && used + need > circ) break
      ring.push(sorted[k++])
      used += need
    }
    let a = -Math.PI / 2
    for (const i of ring) {
      const span = ((2 * c.box[i].hw + 8) / used) * Math.PI * 2
      c.pos[i] = { x: Math.cos(a + span / 2) * R, y: Math.sin(a + span / 2) * R }
      a += span
    }
    inner = R + Math.max(...ring.map((i) => c.box[i].top + c.box[i].bottom)) + 10
  }
  removeOverlaps(ids, c.pos, c.box, (i) => i === centre)
  const { r } = enclose(ids, c.pos, c.box)
  return { ids, r: Math.max(r, ...ids.map((i) => Math.hypot(c.pos[i].x, c.pos[i].y) + Math.hypot(c.box[i].hw, c.box[i].bottom))) }
}

/**
 * Core members have no pull of their own and are placed last, where they fit best: next to the
 * group they know the largest share of (shared traits break ties, then the number of
 * connections), with the people who only know them around them. People who know nobody (or
 * only several core members) form their own small circle. Nothing is fixed in the middle.
 */
function placeCore(c: Ctx, core: number[], loners: number[], req: LayoutRequest, index: Map<string, number>, circles: { x: number; y: number; r: number; ids: number[] }[]) {
  // the core member each loner hangs on (the first one they know)
  const coreSet = new Set(core)
  const linked = new Map<number, Set<number>>(core.map((i) => [i, new Set<number>()]))
  for (const p of req.pairs) {
    const a = index.get(p.a), b = index.get(p.b)
    if (a == null || b == null) continue
    if (coreSet.has(a) && !coreSet.has(b)) linked.get(a)!.add(b)
    if (coreSet.has(b) && !coreSet.has(a)) linked.get(b)!.add(a)
  }
  const lonerOf = new Map<number, number[]>(core.map((i) => [i, []]))
  const free: number[] = []
  for (const l of loners) {
    const owner = core.find((k) => linked.get(k)!.has(l))
    if (owner != null) lonerOf.get(owner)!.push(l)
    else free.push(l)
  }
  // shared traits of core members (anchors are not tied to them in the layout)
  const traits = new Map<number, Set<string>>()
  for (const a of req.anchors) for (const m of a.members) if (coreSet.has(index.get(m) ?? -1)) traits.set(index.get(m)!, new Set([...(traits.get(index.get(m)!) ?? []), a.id]))
  const memberTraits = new Map<number, Set<string>>()
  for (const a of req.anchors) for (const m of a.members) {
    const i = index.get(m)
    if (i != null && !coreSet.has(i)) memberTraits.set(i, new Set([...(memberTraits.get(i) ?? []), a.id]))
  }
  const groupCircles = circles.filter((g) => g.ids.length > 1 || circles.length === 1)
  const centroid = circles.length ? { x: circles.reduce((s, g) => s + g.x, 0) / circles.length, y: circles.reduce((s, g) => s + g.y, 0) / circles.length } : { x: 0, y: 0 }
  const taken = [...circles]
  const put = (centre: number | null, ls: number[], target: P | null) => {
    if (centre == null && !ls.length) return
    const sun = sunLayout(c, centre, ls)
    const gap = taken.length ? GROUP_GAP * 0.6 : 0
    // start right next to the target group, on its outer side, then spiral outwards to a free spot
    let start = { x: 0, y: 0 }
    if (target) start = target
    else if (taken.length) {
      const far = Math.max(...taken.map((t) => Math.hypot(t.x - centroid.x, t.y - centroid.y) + t.r))
      start = { x: centroid.x, y: centroid.y + far + sun.r + gap }
    }
    let spot = start
    const step = Math.max(8, sun.r * 0.12)
    for (let t = 0; t < 100000; t++) {
      const rr = step * Math.sqrt(t), a = t * 2.399963
      const p = { x: start.x + Math.cos(a) * rr, y: start.y + Math.sin(a) * rr }
      if (taken.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= q.r + sun.r + (q.ids.length > 1 || sun.ids.length > 1 ? gap : 16))) {
        spot = p
        break
      }
    }
    for (const i of sun.ids) c.pos[i] = { x: c.pos[i].x + spot.x, y: c.pos[i].y + spot.y }
    taken.push({ ...spot, r: sun.r, ids: sun.ids })
  }
  // most connected core member first
  const order = [...core].sort((a, b) => linked.get(b)!.size - linked.get(a)!.size || a - b)
  for (const k of order) {
    const knows = linked.get(k)!
    let best: (typeof groupCircles)[number] | null = null, bestScore = -1
    for (const g of groupCircles) {
      const known = g.ids.filter((i) => knows.has(i)).length
      if (!known) continue
      const shared = g.ids.filter((i) => [...(traits.get(k) ?? [])].some((t) => memberTraits.get(i)?.has(t))).length
      const score = known / g.ids.length + (0.5 * shared) / g.ids.length + known * 1e-4
      if (score > bestScore) {
        best = g
        bestScore = score
      }
    }
    let target: P | null = null
    if (best) {
      // on the side of the group that faces the rest of the people this member knows
      let sx = 0, sy = 0, sn = 0
      for (const i of knows)
        if (!best.ids.includes(i) && !lonerOf.get(k)!.includes(i)) {
          sx += c.pos[i].x
          sy += c.pos[i].y
          sn++
        }
      const towards = sn ? { x: sx / sn, y: sy / sn } : centroid
      const d = Math.hypot(towards.x - best.x, towards.y - best.y)
      const dx = d < 1 ? 0 : towards.x - best.x, dy = d < 1 ? 1 : towards.y - best.y
      target = { x: best.x + (dx / Math.max(d, 1)) * best.r, y: best.y + (dy / Math.max(d, 1)) * best.r }
    }
    put(k, lonerOf.get(k)!, target)
  }
  put(null, free, null)
}

/** A name for a group: its most shared trait (organisation, place, family), else its best-connected person. */
function groupLabel(c: Ctx, all: number[], real: number[]): string {
  const inGroup = new Set(real)
  let best = '', bestCount = 0, bestScore = 0
  for (const i of all) {
    if (isReal(c, i) && !c.info[i].org) continue
    const es = c.adj[i].filter(([j]) => inGroup.has(j))
    const count = es.length
    const score = count + (es[0]?.[1] ?? 0) * 0.9 // ties: the more specific trait (organisation, street …)
    const label = isReal(c, i) ? c.info[i].label : c.anchorLabel[i - c.n]
    if (score > bestScore || (score === bestScore && label < best)) {
      best = label
      bestCount = count
      bestScore = score
    }
  }
  if (best && bestCount >= Math.max(2, real.length * 0.4)) return best
  const top = [...real].sort((a, b) => c.adj[b].length - c.adj[a].length || a - b)[0]
  return tr('graph.around', { x: c.info[top].label })
}

/**
 * People without a group of their own (no connection except to core members, no trait they share
 * with just a few) still often share something wider with a group: the same town, region or
 * country, the same family name. They join the group that fits best, instead of sitting next to
 * the core member they know: per group, every shared trait counts with its weight times the
 * share of the group's people that have it (so a small group where everybody lives in Dresden
 * beats a big one with a single person from Dresden). In the group they hang on (up to three of)
 * the people with the trait that fits best, with a light invisible tie, so they sit next to them.
 * Changes `groups` and `c.adj`; returns the people placed this way.
 */
function adoptLoners(c: Ctx, groups: number[][], loners: number[], anchors: Anchor[], index: Map<string, number>) {
  const adopted = new Set<number>()
  if (!groups.length || !loners.length) return adopted
  const lonerSet = new Set(loners)
  const traitsOf = new Map<number, Anchor[]>()
  for (const a of anchors)
    for (const m of a.members) {
      const i = index.get(m)
      if (i != null && lonerSet.has(i)) traitsOf.set(i, [...(traitsOf.get(i) ?? []), a])
    }
  const groupOf = new Map<number, number>()
  groups.forEach((g, k) => g.forEach((i) => groupOf.set(i, k)))
  const size = groups.map((g) => g.filter((i) => isReal(c, i)).length)
  const TIE = 0.5 // weight of the invisible tie (a connection counts 1)
  for (const l of loners) {
    const traits = traitsOf.get(l)
    if (!traits) continue
    // per group: score, and per trait the members of the group that have it
    const per = new Map<number, { score: number; best: { value: number; members: number[] } | null }>()
    for (const t of traits) {
      const byGroup = new Map<number, number[]>()
      for (const m of t.members) {
        const i = index.get(m)
        if (i == null || i === l || c.info[i].core) continue
        const k = groupOf.get(i)
        if (k != null) byGroup.set(k, [...(byGroup.get(k) ?? []), i])
      }
      for (const [k, ms] of byGroup) {
        const value = (t.weight * ms.length) / size[k]
        const g = per.get(k) ?? { score: 0, best: null }
        g.score += value
        if (!g.best || value > g.best.value + 1e-12) g.best = { value, members: ms }
        per.set(k, g)
      }
    }
    let bestK = -1, bestScore = 0
    for (const [k, g] of per)
      if (g.score > bestScore + 1e-12 || (Math.abs(g.score - bestScore) <= 1e-12 && bestK >= 0 && (size[k] > size[bestK] || (size[k] === size[bestK] && k < bestK)))) {
        bestK = k
        bestScore = g.score
      }
    if (bestK < 0) continue
    const ties = [...per.get(bestK)!.best!.members].sort((a, b) => c.adj[b].length - c.adj[a].length || a - b).slice(0, 3)
    for (const j of ties) {
      c.adj[l].push([j, TIE])
      c.adj[j].push([l, TIE])
    }
    groups[bestK].push(l)
    adopted.add(l)
  }
  return adopted
}

/** Layout to rest: returns nodes with x/y and the top-level groups (for labels when zoomed out). */
export function computeLayout(req: LayoutRequest): LayoutResult {
  const n = req.ids.length
  const index = new Map(req.ids.map((id, i) => [id, i]))
  const nonCore = (a: Anchor) => a.members.map((m) => index.get(m)).filter((i): i is number => i != null && !req.info[i].core)
  const anchors = req.anchors.filter((a) => !a.between && nonCore(a).length >= 2)
  const c: Ctx = {
    n,
    ids: req.ids,
    info: req.info,
    box: req.info.map(boxOf),
    adj: Array.from({ length: n + anchors.length }, () => []),
    pos: Array.from({ length: n + anchors.length }, () => ({ x: 0, y: 0 })),
    anchorLabel: anchors.map((a) => a.label),
    anchorId: anchors.map((a) => a.id),
    geo: new Map((req.geo ?? []).filter(([id]) => index.has(id)).map(([id, lon, lat]) => [index.get(id)!, unitOf(lon, lat)])),
    traits: req.anchors.map((a) => ({ weight: a.weight, members: nonCore(a) })).filter((t) => t.members.length >= 2),
  }
  // anchors have no box (they are never drawn)
  for (let k = 0; k < anchors.length; k++) c.box.push({ hw: 0, top: 0, bottom: 0 })
  const isCore = (i: number) => req.info[i].core
  const weights = new Map<string, number>()
  for (const p of req.pairs) {
    const a = index.get(p.a), b = index.get(p.b)
    if (a == null || b == null || a === b || isCore(a) || isCore(b)) continue
    const key = a < b ? a + ',' + b : b + ',' + a
    weights.set(key, (weights.get(key) ?? 0) + p.weight)
  }
  for (const [key, w] of weights) {
    const [a, b] = key.split(',').map(Number)
    c.adj[a].push([b, w])
    c.adj[b].push([a, w])
  }
  anchors.forEach((an, k) => {
    const ai = n + k
    for (const m of an.members) {
      const i = index.get(m)
      if (i == null || isCore(i)) continue
      c.adj[i].push([ai, an.weight])
      c.adj[ai].push([i, an.weight])
    }
  })
  const core: number[] = [], loners: number[] = [], rest: number[] = []
  for (let i = 0; i < n; i++) (isCore(i) ? core : c.adj[i].length ? rest : loners).push(i)
  for (let k = 0; k < anchors.length; k++) if (c.adj[n + k].length) rest.push(n + k)
  const previous = new Map<number, P>()
  if (!req.first) for (const [id, x, y] of req.previous) if (index.has(id)) previous.set(index.get(id)!, { x, y })
  // the groups of last time: by person, and the fingerprints of their insides
  const prevKey = new Map<number, string>()
  const anchorIndex = new Map(anchors.map((a, k) => [a.id, n + k]))
  const nameOf = (i: number) => (isReal(c, i) ? c.ids[i] : 'a:' + c.anchorId[i - n])
  const unchanged = new Set<number>()
  const prevSig = new Map<string, string>()
  if (!req.first)
    for (const [key, sig, ids, full] of req.previousIslands ?? []) {
      prevSig.set(key, sig)
      const found: number[] = []
      for (const id of ids) {
        const i = id.startsWith('a:') ? anchorIndex.get(id.slice(2)) : index.get(id)
        if (i != null) {
          prevKey.set(i, key)
          found.push(i)
        }
      }
      if (full && found.length === ids.length && fullSignature(c, found) === full) for (const i of found) unchanged.add(i)
    }
  const groups = rest.length ? communities(c, rest, prevKey, unchanged).filter((g) => g.some((i) => isReal(c, i))) : []
  const adopted = adoptLoners(c, groups, loners, req.anchors, index)
  if (adopted.size) loners.splice(0, loners.length, ...loners.filter((i) => !adopted.has(i)))
  const keys = groupKeys(c, groups, prevKey)
  const out: LayoutGroup[] = []
  const memory: IslandMemory[] = []
  const group = new Array<number>(n).fill(-1)
  const circles: { x: number; y: number; r: number; ids: number[] }[] = []
  if (groups.length) {
    const res = islands(c, groups, 0, GROUP_GAP, { previous, arrange: true, keys, prevSig })
    if (previous.size && !res.anchored) alignTo(c, res, previous)
    // remembered whole (with the people between groups and the traits), so the next grouping
    // starts from exactly these groups; `full` says whether a group changed, inside or outside
    const sigOf = new Map(res.islands.map((isl) => [isl.key, isl.sig]))
    groups.forEach((g, k) => memory.push([keys[k], sigOf.get(keys[k]) ?? '', g.map(nameOf).sort(), fullSignature(c, g)]))
    res.islands.forEach((isl, k) => {
      for (const i of isl.ids) group[i] = k
      const { cx, cy, r } = enclose(isl.ids, c.pos, c.box)
      circles.push({ x: cx, y: cy, r, ids: isl.ids })
      if (isl.ids.length >= 3) out.push({ x: cx, y: cy, r, label: groupLabel(c, isl.all, isl.ids), size: isl.ids.length })
    })
    // bridges between the groups take room, too
    const inIsland = new Set(res.islands.flatMap((x) => x.ids))
    for (const i of res.ids) if (!inIsland.has(i)) circles.push({ x: c.pos[i].x, y: c.pos[i].y, r: Math.hypot(c.box[i].hw, c.box[i].bottom), ids: [i] })
  }
  placeCore(c, core, loners, { ...req, anchors: req.anchors.filter((a) => !a.between) }, index, circles)
  // last safety net: no overlapping names anywhere
  const all = Array.from({ length: n }, (_, i) => i)
  removeOverlaps(all, c.pos, c.box, undefined, 30)
  const nodes: LayoutNode[] = req.ids.map((id, i) => ({ ...req.info[i], id, group: group[i], x: c.pos[i].x, y: c.pos[i].y, vx: 0, vy: 0 }))
  return { nodes, groups: out, islands: memory }
}

/**
 * A stable key for every group: the key of the old group most of its people were in (at least
 * half of them; if two groups claim the same old one, the one with more of its people wins),
 * else a new key from its first person.
 */
function groupKeys(c: Ctx, groups: number[][], prevKey: Map<number, string>) {
  const claims: { k: number; key: string; count: number }[] = []
  groups.forEach((g, k) => {
    const real = g.filter((i) => isReal(c, i))
    const per = new Map<string, number>()
    for (const i of real) {
      const key = prevKey.get(i)
      if (key != null) per.set(key, (per.get(key) ?? 0) + 1)
    }
    let best: string | null = null, count = 0
    for (const [key, x] of per) if (x > count || (x === count && best != null && key < best)) [best, count] = [key, x]
    if (best != null && count >= real.length / 2) claims.push({ k, key: best, count })
  })
  claims.sort((a, b) => b.count - a.count || a.k - b.k)
  const keys: (string | undefined)[] = groups.map(() => undefined)
  const taken = new Set<string>()
  for (const cl of claims)
    if (!taken.has(cl.key)) {
      keys[cl.k] = cl.key
      taken.add(cl.key)
    }
  groups.forEach((g, k) => {
    if (keys[k] != null) return
    const first = g.filter((i) => isReal(c, i)).map((i) => c.ids[i]).sort()[0]
    let key = 'g:' + first
    for (let t = 2; taken.has(key); t++) key = 'g:' + first + '#' + t
    keys[k] = key
    taken.add(key)
  })
  return keys as string[]
}

// ------------------------------------------------------------------ dragging

/**
 * Live simulation while a node is dragged: the node follows the pointer, contacts that hang only
 * on it (no other connection) come along, and whoever is in the way steps aside just enough.
 * Nothing else moves, so the picture keeps its shape.
 */
export function dragSimulation(all: LayoutNode[], edges: { a: string; b: string }[], id: string) {
  const byId = new Map(all.map((n) => [n.id, n]))
  const dragged = byId.get(id)!
  const deg = new Map<string, number>()
  for (const e of edges) {
    if (byId.get(e.a)?.core || byId.get(e.b)?.core) continue
    for (const x of [e.a, e.b]) deg.set(x, (deg.get(x) ?? 0) + 1)
  }
  const hangers = dragged.core
    ? []
    : edges
        .map((e) => (e.a === id ? e.b : e.b === id ? e.a : null))
        .map((x) => (x ? byId.get(x) : undefined))
        .filter((n): n is LayoutNode => !!n && !n.core && deg.get(n.id) === 1)
  const links = hangers.map((n) => ({ source: dragged, target: n, d: Math.hypot((n.x ?? 0) - (dragged.x ?? 0), (n.y ?? 0) - (dragged.y ?? 0)) }))
  const boxes = all.map(boxOf)
  const allIds = all.map((_, i) => i)
  const keepClear = () => {
    const pos = all.map((n) => ({ x: n.x ?? 0, y: n.y ?? 0 }))
    removeOverlaps(allIds, pos, boxes, (i) => all[i] === dragged || all[i].fx != null, 2)
    all.forEach((n, i) => {
      if (n === dragged) return
      n.vx! += (pos[i].x - n.x!) * 0.5
      n.vy! += (pos[i].y - n.y!) * 0.5
    })
  }
  return forceSimulation<LayoutNode>(all)
    .alphaDecay(0.06)
    .velocityDecay(0.55)
    .force('link', forceLink<LayoutNode, (typeof links)[number]>(links).distance((l) => l.d).strength(0.5))
    .force('clear', keepClear)
    .stop()
}

/** View transform that fits all nodes (and the names of the groups) into the viewport. */
export function fitView(nodes: LayoutNode[], w: number, h: number, groups: LayoutGroup[] = []) {
  if (!nodes.length) return { x: 0, y: 0, k: 1 }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const g of groups) y0 = Math.min(y0, g.y - g.r - 24)
  for (const n of nodes) {
    const b = boxOf(n)
    x0 = Math.min(x0, (n.x ?? 0) - b.hw)
    x1 = Math.max(x1, (n.x ?? 0) + b.hw)
    y0 = Math.min(y0, (n.y ?? 0) - b.top)
    y1 = Math.max(y1, (n.y ?? 0) + b.bottom)
  }
  // more room at the top and at the bottom, where the buttons are
  const pad = 40, top = 72, bottom = 72
  const k = Math.max(0.03, Math.min(1.5, Math.min((w - pad * 2) / (x1 - x0 || 1), (h - bottom - top) / (y1 - y0 || 1))))
  return { k, x: -((x0 + x1) / 2) * k, y: -((y0 + y1) / 2) * k + (top - bottom) / 2 }
}
