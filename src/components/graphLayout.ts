import { forceCollide, forceLink, forceManyBody, forceSimulation, type Simulation, type SimulationNodeDatum } from 'd3-force'

/*
 * Graph layout, made calm and repeatable:
 * - every node starts at a position derived from its id (no Math.random), and the simulation uses
 *   a seeded random source → the same data gives the same picture on every device
 * - each connected group gets its own area (largest group, with the core members, in the middle;
 *   smaller groups and loners around it on a spiral), so unrelated groups don't overlap
 * - inside a group, circles of friends (label propagation) get their own sub-area
 * - collision radius includes the name label, so labels don't sit on top of each other
 * - the layout is computed to rest before it is shown (no jiggling); dragging still animates
 */

/** ax/ay: centre of the node's group; ring: target distance from that centre (tree depth) */
export type LayoutNode = SimulationNodeDatum & { id: string; core: boolean; org: boolean; label: string; degree: number; group: number; ax: number; ay: number; ring: number }
export type LayoutEdge = { key: string; a: string; b: string; weight: number; source: LayoutNode | string; target: LayoutNode | string }

/** base size by kind, plus a little more for well-connected people and organisations */
export const radius = (n: { core: boolean; org: boolean; degree?: number }) =>
  (n.core ? 22 : n.org ? 17 : 15) + Math.min(12, Math.max(0, Math.sqrt(n.degree ?? 0) - 1) * 4)
/** rough half width of the name label at 12px */
const labelHalf = (label: string) => Math.min(70, label.length * 3.4 + 6)
export const collideRadius = (n: LayoutNode) => Math.max(radius(n) + 18, labelHalf(n.label))

export function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
const seeded = (seed: number) => {
  let s = seed >>> 0
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296
}

/** Connected groups (union-find), biggest first (groups with core members before others of equal size). */
function groups(ids: string[], edges: { a: string; b: string }[], core: (id: string) => boolean) {
  const parent = new Map(ids.map((id) => [id, id]))
  const find = (x: string): string => {
    let r = x
    while (parent.get(r) !== r) r = parent.get(r)!
    parent.set(x, r)
    return r
  }
  for (const e of edges) parent.set(find(e.a), find(e.b))
  const by = new Map<string, string[]>()
  for (const id of ids) by.set(find(id), [...(by.get(find(id)) ?? []), id])
  return [...by.values()]
    .map((members) => members.sort())
    .sort((x, y) => y.length - x.length || Number(y.some(core)) - Number(x.some(core)) || (x[0] < y[0] ? -1 : 1))
}

const RING = 150 // distance between tree levels
const SPOT = 80 // room per node on a ring

/**
 * Radial tree layout of one connected group: the best-connected member (preferably a core member)
 * sits in the middle, its contacts on the first ring, their contacts further out. Every branch gets
 * an angular sector proportional to its size, so a chain or a small cluster stays together and
 * strands point outwards instead of crossing the middle.
 */
function radialTree(members: string[], adj: Map<string, string[]>, info: (id: string) => { core: boolean; degree: number }) {
  const score = (id: string) => (info(id).core ? 1000 : 0) + info(id).degree
  const root = [...members].sort((a, b) => score(b) - score(a) || (a < b ? -1 : 1))[0]
  const children = new Map<string, string[]>(members.map((id) => [id, []]))
  const depth = new Map<string, number>([[root, 0]])
  let frontier = [root]
  while (frontier.length) {
    const next: string[] = []
    for (const n of frontier)
      for (const m of [...(adj.get(n) ?? [])].sort((a, b) => score(b) - score(a) || (a < b ? -1 : 1)))
        if (!depth.has(m)) {
          depth.set(m, depth.get(n)! + 1)
          children.get(n)!.push(m)
          next.push(m)
        }
    frontier = next
  }
  const size = new Map<string, number>()
  const sizeOf = (id: string): number => {
    if (size.has(id)) return size.get(id)!
    const v = 1 + children.get(id)!.reduce((s, c) => s + sizeOf(c), 0)
    size.set(id, v)
    return v
  }
  sizeOf(root)
  // ring radii: far enough apart, and big enough to give every node on the ring some room
  const perRing = new Map<number, number>()
  for (const d of depth.values()) perRing.set(d, (perRing.get(d) ?? 0) + 1)
  const radii = [0]
  for (let d = 1; d <= Math.max(...depth.values()); d++) radii[d] = Math.max(radii[d - 1] + RING, ((perRing.get(d) ?? 0) * SPOT) / (2 * Math.PI))
  // sectors
  const angle = new Map<string, number>()
  const place = (id: string, from: number, to: number) => {
    angle.set(id, (from + to) / 2)
    const kids = children.get(id)!
    const total = kids.reduce((s, c) => s + sizeOf(c), 0)
    let a = from
    for (const c of kids) {
      const span = ((to - from) * sizeOf(c)) / total
      place(c, a, a + span)
      a += span
    }
  }
  place(root, 0, Math.PI * 2)
  const pos = new Map<string, { x: number; y: number; ring: number }>()
  for (const id of members) {
    const r = radii[depth.get(id)!]
    pos.set(id, { x: Math.cos(angle.get(id)!) * r, y: Math.sin(angle.get(id)!) * r, ring: r })
  }
  return { pos, extent: radii[radii.length - 1] + 80 }
}

/** Place groups as islands: the biggest in the middle, the others around it without overlapping. */
function packIslands(extents: number[]) {
  const placed: { x: number; y: number; r: number }[] = []
  extents.forEach((r, i) => {
    if (i === 0) return placed.push({ x: 0, y: 0, r })
    for (let step = 0; ; step++) {
      const a = i * 2.399963 + step * 0.35
      const dist = placed[0].r + r + 60 + step * 25
      const c = { x: Math.cos(a) * dist, y: Math.sin(a) * dist, r }
      if (placed.every((p) => Math.hypot(p.x - c.x, p.y - c.y) > p.r + r + 40)) return placed.push(c)
    }
  })
  return placed
}

export function buildLayout(
  ids: string[],
  info: (id: string) => { core: boolean; org: boolean; label: string; degree: number },
  pairs: { key: string; a: string; b: string; weight: number }[],
  previous: Map<string, LayoutNode>,
) {
  const adj = new Map<string, string[]>(ids.map((id) => [id, []]))
  for (const p of pairs) {
    adj.get(p.a)?.push(p.b)
    adj.get(p.b)?.push(p.a)
  }
  const gs = groups(ids, pairs, (id) => info(id).core)
  const trees = gs.map((members) => radialTree(members, adj, info))
  const islands = packIslands(trees.map((t) => t.extent))
  const nodes = new Map<string, LayoutNode>()
  gs.forEach((members, gi) => {
    const { x: cx, y: cy } = islands[gi]
    for (const id of members) {
      const t = trees[gi].pos.get(id)!
      const prev = previous.get(id)
      nodes.set(id, { ...info(id), id, group: gi, ax: cx, ay: cy, ring: t.ring, x: prev?.x ?? cx + t.x, y: prev?.y ?? cy + t.y })
    }
  })
  const edges: LayoutEdge[] = pairs.map((p) => ({ ...p, source: p.a, target: p.b }))
  return { nodes, edges, fresh: ids.filter((id) => !previous.has(id)).length }
}

/** Keeps each node near its tree ring around its group's centre (angles stay free). */
function forceRing(strength = 0.12) {
  let nodes: LayoutNode[] = []
  const force = (alpha: number) => {
    for (const n of nodes) {
      const dx = (n.x ?? 0) - n.ax, dy = (n.y ?? 0) - n.ay
      const d = Math.hypot(dx, dy)
      if (n.ring === 0) {
        n.vx! -= dx * strength * alpha
        n.vy! -= dy * strength * alpha
        continue
      }
      if (d < 1e-6) continue
      const k = ((n.ring - d) / d) * strength * alpha
      n.vx! += dx * k
      n.vy! += dy * k
    }
  }
  force.initialize = (ns: LayoutNode[]) => void (nodes = ns)
  return force
}

/**
 * Keeps nodes off lines they don't belong to: if a node is closer to a foreign edge than its
 * collision radius, node and edge are pushed apart (positions corrected like a collision).
 */
function forceNodeEdge(edges: LayoutEdge[], gap = 10) {
  let nodes: LayoutNode[] = []
  const force = (alpha: number) => {
    if (nodes.length * edges.length > 400_000) return // too big: skip (keeps the UI responsive)
    const k = Math.max(0.3, alpha * 4)
    for (const e of edges) {
      const a = e.source as LayoutNode, b = e.target as LayoutNode
      if (typeof a !== 'object' || typeof b !== 'object') continue
      const ax = a.x!, ay = a.y!, dx = b.x! - ax, dy = b.y! - ay
      const len2 = dx * dx + dy * dy || 1
      for (const n of nodes) {
        if (n === a || n === b) continue
        const t = Math.max(0, Math.min(1, ((n.x! - ax) * dx + (n.y! - ay) * dy) / len2))
        const px = ax + t * dx, py = ay + t * dy
        let ox = n.x! - px, oy = n.y! - py
        let d = Math.hypot(ox, oy)
        const min = radius(n) + gap
        if (d >= min) continue
        if (d < 1e-6) {
          // exactly on the line: push perpendicular, direction from the id (deterministic)
          ox = -dy
          oy = dx
          d = Math.sqrt(len2)
          if (hash(n.id) & 1) (ox = -ox), (oy = -oy)
        }
        const push = ((min - Math.min(d, min)) / (d || 1)) * k
        n.x! += ox * push * 0.7
        n.y! += oy * push * 0.7
        // the edge gives way a little, too
        const wa = (1 - t) * 0.3 * push, wb = t * 0.3 * push
        a.x! -= ox * wa
        a.y! -= oy * wa
        b.x! -= ox * wb
        b.y! -= oy * wb
      }
    }
  }
  force.initialize = (ns: LayoutNode[]) => void (nodes = ns)
  return force
}

/** from this many nodes on, the layout takes shortcuts */
const BIG = 2000

export function configure(sim: Simulation<LayoutNode, LayoutEdge>, nodes: LayoutNode[], edges: LayoutEdge[]) {
  const degree = new Map<string, number>()
  for (const e of edges) for (const id of [e.a, e.b]) degree.set(id, (degree.get(id) ?? 0) + 1)
  const deg = (id: string) => degree.get(id) ?? 0
  sim
    .randomSource(seeded(42))
    .nodes(nodes)
    .force(
      'link',
      forceLink<LayoutNode, LayoutEdge>(edges)
        .id((d) => d.id)
        // someone who knows only one person sits close to that person
        .distance((e) => (Math.min(deg(e.a), deg(e.b)) === 1 ? 60 : 90 + 8 * e.weight))
        .strength((e) => (Math.min(deg(e.a), deg(e.b)) === 1 ? 0.9 : 0.25)),
    )
    // big networks: coarser (but still good) forces, so the background layout finishes in seconds
    .force('charge', forceManyBody<LayoutNode>().strength(-350).distanceMax(450).theta(nodes.length > BIG ? 1.5 : 0.9))
    .force('collide', forceCollide<LayoutNode>(collideRadius).strength(1).iterations(nodes.length > BIG ? 1 : 3))
    .force('ring', forceRing(0.18))
    .force('nodeEdge', forceNodeEdge(edges))
    .force('x', null)
    .force('y', null)
}

// ---------------------------------------------------------------- untangling (post-processing)

type P = { x: number; y: number }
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
 * Local search after the force layout ("beautification"): every node, the ones with few
 * connections first, tries spots around its contacts and moves to the one where its own lines are
 * crossed least, it doesn't sit on a foreign line or on another node, and it stays close to its
 * contacts. Deterministic. Skipped for very big graphs.
 */
export function untangle(nodes: LayoutNode[], edges: LayoutEdge[], passes = 5) {
  if (nodes.length * edges.length > 120_000) return
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const adj = new Map<string, string[]>(nodes.map((n) => [n.id, []]))
  for (const e of edges) {
    adj.get(e.a)?.push(e.b)
    adj.get(e.b)?.push(e.a)
  }
  const pos = (id: string): P => {
    const n = byId.get(id)!
    return { x: n.x ?? 0, y: n.y ?? 0 }
  }
  const cost = (n: LayoutNode, p: P) => {
    const mine = adj.get(n.id)!
    let c = 0
    // crossings of my lines with all other lines
    for (const o of mine) {
      const q = pos(o)
      for (const e of edges) {
        if (e.a === n.id || e.b === n.id || e.a === o || e.b === o) continue
        if (intersects(p, q, pos(e.a), pos(e.b))) c += 100
      }
    }
    // sitting on a foreign line, or a foreign node sitting on one of my lines
    const r = radius(n) + 14
    for (const e of edges) {
      if (e.a === n.id || e.b === n.id) continue
      const d = segDist(p, pos(e.a), pos(e.b))
      if (d < r) c += 60 * (1 - d / r) + 20
    }
    for (const m of nodes) {
      if (m === n) continue
      const mp = { x: m.x ?? 0, y: m.y ?? 0 }
      const d = Math.hypot(mp.x - p.x, mp.y - p.y)
      const min = collideRadius(m) + collideRadius(n) - 10
      if (d < min) c += 80 * (1 - d / min) + 20
      for (const o of mine) {
        if (o === m.id) continue
        const dl = segDist(mp, p, pos(o))
        const rr = radius(m) + 10
        if (dl < rr) c += 40 * (1 - dl / rr) + 10
      }
    }
    // stay near my contacts (long lines are a mild cost)
    for (const o of mine) c += Math.hypot(pos(o).x - p.x, pos(o).y - p.y) / 40
    return c
  }
  const order = [...nodes].sort((a, b) => adj.get(a.id)!.length - adj.get(b.id)!.length || (a.id < b.id ? -1 : 1))
  for (let pass = 0; pass < passes; pass++) {
    let moved = 0
    for (const n of order) {
      if (n.fx != null) continue
      const mine = adj.get(n.id)!
      const here = pos(n.id)
      let best = here, bestCost = cost(n, here)
      if (bestCost < 1 && pass > 0) continue
      // candidates: rings around the centroid of my contacts (or around myself if I have none)
      const c = mine.length ? mine.reduce((s, o) => ({ x: s.x + pos(o).x / mine.length, y: s.y + pos(o).y / mine.length }), { x: 0, y: 0 }) : here
      const radii = mine.length === 1 ? [70, 100, 140] : [0, 60, 110, 170]
      for (const rr of radii)
        for (let i = 0; i < (rr ? 16 : 1); i++) {
          const a = (i / 16) * Math.PI * 2 + pass * 0.2
          const p = { x: c.x + Math.cos(a) * rr, y: c.y + Math.sin(a) * rr }
          const pc = cost(n, p)
          if (pc < bestCost - 2) {
            best = p
            bestCost = pc
          }
        }
      if (best !== here) {
        n.x = best.x
        n.y = best.y
        n.vx = n.vy = 0
        moved++
      }
    }
    if (!moved) break
  }
}

/** Run the simulation to rest synchronously (bounded work for big graphs). */
export function settle(sim: Simulation<LayoutNode, LayoutEdge>, alpha: number) {
  const n = sim.nodes().length
  const ticks = n > BIG ? Math.max(40, Math.round(300000 / n)) : Math.max(150, Math.min(1000, Math.round(150000 / Math.max(1, n))))
  sim.alpha(alpha).stop()
  for (let i = 0; i < ticks && sim.alpha() > sim.alphaMin(); i++) sim.tick()
}

export function newSimulation() {
  return forceSimulation<LayoutNode, LayoutEdge>().alphaDecay(0.015).velocityDecay(0.45).stop()
}

/** View transform that fits all nodes into the viewport. */
export function fitView(nodes: LayoutNode[], w: number, h: number) {
  if (!nodes.length) return { x: 0, y: 0, k: 1 }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const n of nodes) {
    const r = collideRadius(n)
    x0 = Math.min(x0, (n.x ?? 0) - r)
    x1 = Math.max(x1, (n.x ?? 0) + r)
    y0 = Math.min(y0, (n.y ?? 0) - r)
    y1 = Math.max(y1, (n.y ?? 0) + r + 16)
  }
  const pad = 40
  const k = Math.max(0.03, Math.min(1.5, Math.min((w - pad * 2) / (x1 - x0 || 1), (h - pad * 2) / (y1 - y0 || 1))))
  return { k, x: -((x0 + x1) / 2) * k, y: -((y0 + y1) / 2) * k }
}

// ---------------------------------------------------------------- whole layout in one call (used by the worker)

export type NodeInfo = { core: boolean; org: boolean; label: string; degree: number }
export type LayoutRequest = {
  ids: string[]
  info: NodeInfo[]
  pairs: { key: string; a: string; b: string; weight: number }[]
  /** positions from the last layout, so the picture stays where it was */
  previous: [string, number, number][]
  /** first layout: settle fully; later: a calmer settle (more for new nodes) */
  first: boolean
}

/**
 * Layout to rest: build, settle the forces, untangle. Returns nodes with x/y.
 * `early` gets the starting positions first when settling will take a while (big networks).
 */
export function computeLayout(req: LayoutRequest, early?: (nodes: LayoutNode[]) => void): LayoutNode[] {
  const info = new Map(req.ids.map((id, i) => [id, req.info[i]]))
  const previous = new Map(req.previous.map(([id, x, y]) => [id, { x, y } as LayoutNode]))
  const { nodes, edges, fresh } = buildLayout(req.ids, (id) => info.get(id)!, req.pairs, previous)
  const sim = newSimulation()
  const list = [...nodes.values()]
  if (early && list.length > 1000 && fresh > 100) early(list.map((n) => ({ ...n })))
  configure(sim, list, edges)
  settle(sim, req.first ? 1 : fresh ? 0.5 : 0.25)
  untangle(list, edges)
  return list.map((n) => ({ ...n, vx: 0, vy: 0 }))
}
