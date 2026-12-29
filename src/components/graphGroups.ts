import { isReal, type Adj, type Ctx } from './graphTypes'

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
export function communities(c: Ctx, members: number[], previous?: Map<number, string>, unchanged?: Set<number>): number[][] {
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
