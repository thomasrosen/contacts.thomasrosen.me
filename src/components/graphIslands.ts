import { communities } from './graphGroups'
import { leafLayout, enclose, packCircles, BoxGrid, centre } from './graphPack'
import { isReal, SUB_GAP, hash, type Ctx, type P, type Placed } from './graphTypes'

const SPLIT_MIN = 16 // groups with more people than this are split into sub-groups (if they have any)
const MAX_DEPTH = 3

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

/** Old places may lie this much further apart than what stands there needs. */
const LOOSE = 1.6
/**
 * How much old places have to be drawn together (1: not at all). Groups are only ever pushed apart where they
 * need more room, so without this the picture would grow with every switch that is turned off and on again, and
 * never shrink. `need`: the radius of a circle with room for all of it.
 */
export function drawIn(at: P[], need: number): number {
  if (at.length < 2) return 1
  const mx = at.reduce((s, p) => s + p.x, 0) / at.length, my = at.reduce((s, p) => s + p.y, 0) / at.length
  // the radius of a disk they would fill evenly
  const far = Math.sqrt((2 * at.reduce((s, p) => s + (p.x - mx) ** 2 + (p.y - my) ** 2, 0)) / at.length)
  return far > need * LOOSE ? need / far : 1
}

/** The radius people take who are laid out as one group: their names, and as much air again. */
const roomOf = (c: Ctx, ids: number[]) => 1.5 * Math.sqrt(ids.reduce((s, i) => s + c.box[i].hw * (c.box[i].top + c.box[i].bottom), 0))

/** Previous positions of a group's people relative to their middle (if at least half of them were there). */
function relativeTo(c: Ctx, prev: Map<number, P> | undefined, real: number[]): Map<number, P> | undefined {
  if (!prev) return undefined
  const known = real.filter((i) => prev.has(i))
  if (!known.length || known.length < real.length / 2) return undefined
  const mx = known.reduce((s, i) => s + prev.get(i)!.x, 0) / known.length
  const my = known.reduce((s, i) => s + prev.get(i)!.y, 0) / known.length
  const k = drawIn(known.map((i) => prev.get(i)!), roomOf(c, known))
  return new Map(known.map((i) => [i, { x: (prev.get(i)!.x - mx) * k, y: (prev.get(i)!.y - my) * k }]))
}

/** Fingerprint of a group with everything it is connected to (also outside): did anything change around it? */
export function fullSignature(c: Ctx, members: number[]) {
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
export function islands(c: Ctx, groups: number[][], depth: number, gap: number, opts: { centre?: Placed; previous?: Map<number, P>; arrange?: boolean; keys?: string[]; prevSig?: Map<string, string> } = {}): Placed & { islands: Island[]; anchored: boolean } {
  const { bridges } = findBridges(c, groups)
  const kept = groups.map((g, k) => ({ g: g.filter((i) => !bridges.has(i)), key: opts.keys?.[k] })).filter((x) => x.g.some((i) => isReal(c, i)))
  const parts = kept.map((x) => x.g)
  const prev = opts.previous
  const laid = kept.map(({ g, key }) => {
    const real = g.filter((i) => isReal(c, i))
    const sig = key != null ? signature(c, g) : undefined
    if (key != null && prev && opts.prevSig?.get(key) === sig && real.every((i) => prev.has(i)) && drawIn(real.map((i) => prev.get(i)!), roomOf(c, real)) === 1) {
      // unchanged: exactly the old picture, around its old middle
      for (const i of real) c.pos[i] = { ...prev.get(i)! }
      const { cx, cy, r } = enclose(real, c.pos, c.box)
      for (const i of g) c.pos[i] = isReal(c, i) ? { x: c.pos[i].x - cx, y: c.pos[i].y - cy } : { x: 0, y: 0 }
      return { ids: real, r, all: g, key, sig, keep: { x: cx, y: cy } as P | null }
    }
    const p = layoutCluster(c, g, depth + 1, relativeTo(c, prev, real))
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
  // groups that stood far apart come closer again, each on its side of the picture
  const old = items.filter((it) => it.home), k = drawIn(old.map((it) => ({ x: it.x!, y: it.y! })), Math.sqrt(old.reduce((s, it) => s + (it.r + gap / 2) ** 2, 0)))
  if (k < 1) for (const it of old) Object.assign(it, { x: it.x! * k, y: it.y! * k, fixed: false })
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
export function alignTo(c: Ctx, res: Placed & { islands: { cx: number; cy: number; ids: number[]; all: number[] }[] }, previous: Map<number, P>) {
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
