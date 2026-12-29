import { isReal, hash, seeded, radius, type P, type Box, type Ctx, type Placed } from './graphTypes'
import { forceSimulation, forceLink, forceManyBody, forceX, forceY, forceCollide, type SimulationNodeDatum } from 'd3-force'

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
export function enclose(ids: number[], pos: P[], box: Box[]) {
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
export class BoxGrid {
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
export function centre(c: Ctx, ids: number[], extra: number[] = []): Placed {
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

export function leafLayout(c: Ctx, members: number[], prev?: Map<number, P>): Placed {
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
export function packCircles(items: { r: number; x?: number; y?: number; fixed?: boolean; home?: boolean; pull?: number }[], links: [number, number, number][], gap: number) {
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
