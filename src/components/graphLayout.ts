import { unitOf, fullSignature, islands, alignTo } from './graphIslands'
import { communities } from './graphGroups'
import { enclose, removeOverlaps } from './graphPack'
import { boxOf, EMPTY_PART, GROUP_GAP, isReal, PART_GAP, type Anchor, type Ctx, type IslandMemory, type LayoutPart, type LayoutResult, type LayoutRequest, type LayoutNode, type LayoutGroup, type P, type Placed } from './graphTypes'
import { partsOf } from '@/model/areas/frames'
import { tr } from '@/i18n'
import { forceLink, forceSimulation } from 'd3-force'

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
/**
 * With frames of areas: whoever is in the same areas is laid out together, as a picture of its own, and
 * these parts stand in the cells of a grid, so that the frame of an area is a rectangle with nobody else in it.
 */
function computeParts(req: LayoutRequest & { frames: NonNullable<LayoutRequest['frames']> }): LayoutResult {
  const index = new Map(req.ids.map((id, i) => [id, i]))
  const parts = partsOf(req.ids.map((id, i) => ({ id, areas: req.frames.of[i] ?? [] })), req.frames.shown)
  const done = parts.map((p) => {
    const mine = new Set(p.ids)
    const res = computeLayout({
      ...req,
      frames: undefined,
      ids: p.ids,
      info: p.ids.map((id) => req.info[index.get(id)!]),
      pairs: req.pairs.filter((x) => mine.has(x.a) && mine.has(x.b)),
      anchors: req.anchors.map((a) => ({ ...a, members: a.members.filter((m) => mine.has(m)) })).filter((a) => a.members.length > 1),
      previous: req.previous.filter(([id]) => mine.has(id)),
      geo: req.geo?.filter(([id]) => mine.has(id)),
    })
    // the room it takes, names included
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const n of res.nodes) {
      const b = boxOf(n)
      x0 = Math.min(x0, (n.x ?? 0) - b.hw)
      x1 = Math.max(x1, (n.x ?? 0) + b.hw)
      y0 = Math.min(y0, (n.y ?? 0) - b.top)
      y1 = Math.max(y1, (n.y ?? 0) + b.bottom)
    }
    if (!res.nodes.length) x0 = y0 = x1 = y1 = 0
    const wider = Math.max(0, EMPTY_PART.w - (x1 - x0)) / 2, higher = Math.max(0, EMPTY_PART.h - (y1 - y0)) / 2
    x0 -= wider
    x1 += wider
    y0 -= higher
    y1 += higher
    return { res, x0, y0, x1, y1 }
  })
  // columns and rows as wide and high as the biggest part in them
  const span = (of: 'col' | 'row', size: (d: (typeof done)[number]) => number) => {
    const sizes: number[] = []
    parts.forEach((p, i) => (sizes[p[of]] = Math.max(sizes[p[of]] ?? 0, size(done[i]))))
    const starts: number[] = []
    let at = 0
    for (let k = 0; k < sizes.length; k++) {
      starts[k] = at
      at += (sizes[k] ?? 0) + PART_GAP
    }
    return { sizes, starts, total: at - PART_GAP }
  }
  const cols = span('col', (d) => d.x1 - d.x0), rows = span('row', (d) => d.y1 - d.y0)
  const nodes: LayoutNode[] = [], groups: LayoutResult['groups'] = [], islands: LayoutResult['islands'] = [], out: LayoutPart[] = []
  parts.forEach((p, i) => {
    const d = done[i]
    // the middle of its cell, the whole picture around (0, 0)
    const cx = cols.starts[p.col] + cols.sizes[p.col] / 2 - cols.total / 2, cy = rows.starts[p.row] + rows.sizes[p.row] / 2 - rows.total / 2
    const dx = cx - (d.x0 + d.x1) / 2, dy = cy - (d.y0 + d.y1) / 2
    const first = groups.length
    for (const n of d.res.nodes) nodes.push({ ...n, x: (n.x ?? 0) + dx, y: (n.y ?? 0) + dy, group: n.group < 0 ? n.group : n.group + first })
    for (const g of d.res.groups) groups.push({ ...g, x: g.x + dx, y: g.y + dy })
    islands.push(...d.res.islands)
    out.push({ ...p, x0: d.x0 + dx, y0: d.y0 + dy, x1: d.x1 + dx, y1: d.y1 + dy })
  })
  // in the order they came in: the canvas draws them so
  const order = new Map(nodes.map((n) => [n.id, n]))
  return { nodes: req.ids.map((id) => order.get(id)!).filter(Boolean), groups, islands, parts: out }
}

export function computeLayout(req: LayoutRequest): LayoutResult {
  if (req.frames) return computeParts({ ...req, frames: req.frames })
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
export function fitView(nodes: LayoutNode[], w: number, h: number, groups: LayoutGroup[] = [], /** frames of areas, which take room of their own */ parts: LayoutPart[] = []) {
  if (!nodes.length && !parts.length) return { x: 0, y: 0, k: 1 }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const g of groups) y0 = Math.min(y0, g.y - g.r - 24)
  for (const p of parts) {
    x0 = Math.min(x0, p.x0 - PART_GAP / 2)
    x1 = Math.max(x1, p.x1 + PART_GAP / 2)
    y0 = Math.min(y0, p.y0 - PART_GAP / 2)
    y1 = Math.max(y1, p.y1 + PART_GAP / 2)
  }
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
