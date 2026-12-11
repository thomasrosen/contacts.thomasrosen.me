import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from 'd3-force'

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

export type LayoutNode = SimulationNodeDatum & { id: string; core: boolean; org: boolean; label: string; degree: number; group: number; ax: number; ay: number }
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

/** Connected groups (union-find), sorted: groups with core members and big groups first. */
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
    .sort((x, y) => Number(y.some(core)) - Number(x.some(core)) || y.length - x.length || (x[0] < y[0] ? -1 : 1))
}

/**
 * Circles of friends inside a connected group (deterministic label propagation): every node
 * repeatedly takes the label most common among its neighbours, in a fixed order.
 */
function communities(ids: string[], edges: { a: string; b: string; weight: number }[]) {
  const nb = new Map<string, Map<string, number>>(ids.map((id) => [id, new Map()]))
  for (const e of edges) {
    nb.get(e.a)?.set(e.b, (nb.get(e.a)?.get(e.b) ?? 0) + e.weight)
    nb.get(e.b)?.set(e.a, (nb.get(e.b)?.get(e.a) ?? 0) + e.weight)
  }
  const label = new Map(ids.map((id) => [id, id]))
  const order = [...ids].sort((a, b) => hash(a) - hash(b))
  for (let round = 0; round < 15; round++) {
    let changed = false
    for (const id of order) {
      const score = new Map<string, number>()
      for (const [o, w] of nb.get(id)!) score.set(label.get(o)!, (score.get(label.get(o)!) ?? 0) + w)
      if (!score.size) continue
      let best = label.get(id)!, bestScore = score.get(best) ?? 0
      for (const [l, sc] of score) if (sc > bestScore || (sc === bestScore && l < best)) [best, bestScore] = [l, sc]
      if (best !== label.get(id)) {
        label.set(id, best)
        changed = true
      }
    }
    if (!changed) break
  }
  return label
}

/** Area centres: first group in the middle, the others on a golden-angle spiral around it. */
function anchors(sizes: number[]) {
  const out: { x: number; y: number }[] = []
  let used = 0
  sizes.forEach((n, i) => {
    if (i === 0) out.push({ x: 0, y: 0 })
    else {
      const r = Math.sqrt(used) * 75 + Math.sqrt(n) * 40 + 140
      const a = i * 2.399963
      out.push({ x: Math.cos(a) * r, y: Math.sin(a) * r })
    }
    used += n
  })
  return out
}

export function buildLayout(
  ids: string[],
  info: (id: string) => { core: boolean; org: boolean; label: string; degree: number },
  pairs: { key: string; a: string; b: string; weight: number }[],
  previous: Map<string, LayoutNode>,
) {
  const gs = groups(ids, pairs, (id) => info(id).core)
  const as = anchors(gs.map((g) => g.length))
  const label = communities(ids, pairs)
  const nodes = new Map<string, LayoutNode>()
  gs.forEach((members, gi) => {
    // circles of friends of this group, each with its own sub-area around the group's centre
    const byLabel = new Map<string, string[]>()
    for (const id of members) byLabel.set(label.get(id)!, [...(byLabel.get(label.get(id)!) ?? []), id])
    const circles = [...byLabel.values()].sort(
      (x, y) => Number(y.some((id) => info(id).core)) - Number(x.some((id) => info(id).core)) || y.length - x.length || (x[0] < y[0] ? -1 : 1),
    )
    const sub = anchors(circles.map((c) => c.length)).map((a) => ({ x: as[gi].x + a.x * 1.15, y: as[gi].y + a.y * 1.15 }))
    circles.forEach((circle, ci) => {
      for (const id of circle) {
        const h = hash(id)
        const prev = previous.get(id)
        const angle = ((h % 3600) / 3600) * Math.PI * 2
        const dist = 20 + (((h >>> 12) % 1000) / 1000) * Math.sqrt(circle.length) * 30
        nodes.set(id, {
          ...info(id),
          id,
          group: gi,
          ax: sub[ci].x,
          ay: sub[ci].y,
          x: prev?.x ?? sub[ci].x + Math.cos(angle) * dist,
          y: prev?.y ?? sub[ci].y + Math.sin(angle) * dist,
        })
      }
    })
  })
  // new nodes next to the neighbours they already have
  for (const id of ids) {
    if (previous.has(id)) continue
    const known = pairs.filter((p) => p.a === id || p.b === id).map((p) => previous.get(p.a === id ? p.b : p.a)).filter(Boolean) as LayoutNode[]
    if (!known.length) continue
    const n = nodes.get(id)!
    const h = hash(id)
    n.x = known.reduce((s, k) => s + (k.x ?? 0), 0) / known.length + ((h % 61) - 30)
    n.y = known.reduce((s, k) => s + (k.y ?? 0), 0) / known.length + (((h >>> 8) % 61) - 30)
  }
  const edges: LayoutEdge[] = pairs.map((p) => ({ ...p, source: p.a, target: p.b }))
  return { nodes, edges, fresh: ids.filter((id) => !previous.has(id)).length }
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

export function configure(sim: Simulation<LayoutNode, LayoutEdge>, nodes: LayoutNode[], edges: LayoutEdge[]) {
  const degree = new Map<string, number>()
  for (const e of edges) for (const id of [e.a, e.b]) degree.set(id, (degree.get(id) ?? 0) + 1)
  sim
    .randomSource(seeded(42))
    .nodes(nodes)
    .force(
      'link',
      forceLink<LayoutNode, LayoutEdge>(edges)
        .id((d) => d.id)
        .distance((e) => 55 + 8 * e.weight)
        .strength((e) => 1 / Math.min(degree.get(e.a) ?? 1, degree.get(e.b) ?? 1)),
    )
    .force('charge', forceManyBody<LayoutNode>().strength((d) => (d.core ? -800 : -520)).distanceMax(1000))
    .force('collide', forceCollide<LayoutNode>(collideRadius).strength(1).iterations(3))
    .force('nodeEdge', forceNodeEdge(edges))
    .force('x', forceX<LayoutNode>((d) => d.ax).strength((d) => (d.core ? 0.15 : 0.04)))
    .force('y', forceY<LayoutNode>((d) => d.ay).strength((d) => (d.core ? 0.15 : 0.04)))
}

/** Run the simulation to rest synchronously (bounded work for big graphs). */
export function settle(sim: Simulation<LayoutNode, LayoutEdge>, alpha: number) {
  const n = sim.nodes().length
  const ticks = Math.max(150, Math.min(1000, Math.round(150000 / Math.max(1, n))))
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
  const k = Math.max(0.2, Math.min(1.5, Math.min((w - pad * 2) / (x1 - x0 || 1), (h - pad * 2) / (y1 - y0 || 1))))
  return { k, x: -((x0 + x1) / 2) * k, y: -((y0 + y1) / 2) * k }
}
