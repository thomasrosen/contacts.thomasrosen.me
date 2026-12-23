/*
 * Where everyone of a family tree stands: which generation (row), in which order, how far right.
 * Works on ids only, so it can be computed once per structure (names and texts don't matter).
 *
 * 1. Generations: relative to each other, not from the oldest ancestor down. The sum of all
 *    distances between parents and children is made as small as possible (network simplex), so
 *    parent and child are one row apart unless something else makes that impossible.
 * 2. Nets: the parents of children together, with all lines going down from them. A line that
 *    passes a row gets a place of its own there, so it never runs through a person.
 * 3. Order in the rows: as few crossings as possible, then short lines.
 * 4. x: every line as short as possible while order and gaps are kept.
 */

export type ArrangeInput = {
  /** everyone, in the order they should stand where nothing else decides (older first) */
  ids: string[]
  parents: { parent: string; child: string }[]
  /** must be in the same row where that is possible (couples, parents of the same child) */
  same: [string, string][]
  /** should be about the same generation and next to each other (past couples, dates, „verwandt“) */
  near: [string, string][]
  /** three or more people who are all together with each other: they stand around one middle */
  circles?: string[][]
  /** a partner of a parent, and the child that isn't theirs: a line of its own */
  step?: { parent: string; child: string }[]
  /** birth years, only for the order of brothers and sisters */
  born: Map<string, number>
}

/** Partners (and others who belong side by side), or the place where a line passes through a row. */
export type Item = { row: number; members: string[]; net?: Net; x: number; /** relationships of three or more in it, by circleKey */ circles?: Set<string>; slots?: Slots }
/** Lines from one place to several below: from parents to their children, or between two people of different rows. */
export type Net = {
  id: string
  parents: string[]
  children: string[]
  row: number
  /** false: a pair in different rows (or a contradiction in the data), no parents and children */
  kin: boolean
  /** from a step-parent */
  step?: boolean
  /** where it passes the rows between, by row */
  via: Map<number, Item>
}
export type Arrangement = { rowOf: Map<string, number>; rows: Item[][]; nets: Net[]; itemOf: Map<string, Item> }

/** Room for one person, extra room between partners, between blocks, and beside a passing line. */
export const PLACE = { SLOT: 150, PARTNER_GAP: 30, BLOCK_GAP: 26, LINE_GAP: 14, /** more room between people who aren't brothers and sisters */ FAMILY_GAP: 80 }
const STEP = PLACE.SLOT + PLACE.PARTNER_GAP

export class UnionFind {
  root = new Map<string, string>()
  find(x: string): string {
    let r = this.root.get(x)
    if (r === undefined) {
      this.root.set(x, x)
      return x
    }
    if (r === x) return x
    r = this.find(r)
    this.root.set(x, r)
    return r
  }
  union(a: string, b: string) {
    const ra = this.find(a), rb = this.find(b)
    if (ra !== rb) this.root.set(ra, rb)
  }
}

const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => {
  const l = m.get(k)
  if (l) l.push(v)
  else m.set(k, [v])
}

// ---------------------------------------------------------------- generations

type Edge = { from: number; to: number; min: number; w: number }

/** Ranks with rank(to) − rank(from) ≥ min for every edge and the smallest Σ w · distance (the graph is connected). */
function networkSimplex(n: number, edges: Edge[]): number[] {
  const rank = Array.from({ length: n }, () => 0)
  const at: number[][] = Array.from({ length: n }, () => [])
  edges.forEach((e, i) => {
    at[e.from].push(i)
    at[e.to].push(i)
  })
  // a start that keeps every minimum: longest path from the top
  const open = Array.from({ length: n }, () => 0)
  for (const e of edges) open[e.to]++
  const queue = open.flatMap((d, i) => (d ? [] : [i]))
  for (let q = 0; q < queue.length; q++)
    for (const i of at[queue[q]]) {
      const e = edges[i]
      if (e.from !== queue[q]) continue
      rank[e.to] = Math.max(rank[e.to], rank[e.from] + e.min)
      if (!--open[e.to]) queue.push(e.to)
    }
  const slack = (e: Edge) => rank[e.to] - rank[e.from] - e.min
  // a spanning tree of tight edges
  const inTree = edges.map(() => false)
  const reached = Array.from({ length: n }, (_, i) => i === 0)
  for (let count = 1; count < n; ) {
    let best = -1
    edges.forEach((e, i) => {
      if (reached[e.from] !== reached[e.to] && (best < 0 || slack(e) < slack(edges[best]))) best = i
    })
    if (best < 0) break
    const e = edges[best]
    const d = reached[e.from] ? -slack(e) : slack(e)
    // move the part outside next to the tree
    if (d) for (let v = 0; v < n; v++) if (reached[v]) rank[v] -= d
    inTree[best] = true
    reached[e.from] = reached[e.to] = true
    count++
  }
  /** The side of `from` when tree edge `cut` is taken out. */
  const tailSide = (cut: number) => {
    const side = Array.from({ length: n }, () => false)
    const stack = [edges[cut].from]
    side[stack[0]] = true
    while (stack.length) {
      const v = stack.pop()!
      for (const i of at[v]) {
        if (!inTree[i] || i === cut) continue
        const o = edges[i].from === v ? edges[i].to : edges[i].from
        if (!side[o]) {
          side[o] = true
          stack.push(o)
        }
      }
    }
    return side
  }
  for (let guard = 0; guard < 400; guard++) {
    let leave = -1
    let side: boolean[] = []
    for (let i = 0; i < edges.length && leave < 0; i++) {
      if (!inTree[i]) continue
      const s = tailSide(i)
      let cut = 0
      for (const e of edges) if (s[e.from] !== s[e.to]) cut += s[e.from] ? e.w : -e.w
      if (cut < -1e-9) {
        leave = i
        side = s
      }
    }
    if (leave < 0) break
    let enter = -1
    edges.forEach((e, i) => {
      if (!side[e.from] && side[e.to] && (enter < 0 || slack(e) < slack(edges[enter]))) enter = i
    })
    if (enter < 0) break
    const d = slack(edges[enter])
    for (let v = 0; v < n; v++) if (side[v]) rank[v] -= d
    inTree[leave] = false
    inTree[enter] = true
  }
  return rank
}

export type Generations = { rowOf: Map<string, number>; rows: number; /** parent edges that go round in a circle (an error in the data) */ broken: Set<number> }

/** Row of everyone, 0 at the top. */
export function generationsOf({ ids, parents, same, near }: ArrangeInput): Generations {
  const out = new Map<string, Set<string>>()
  const broken = new Set<number>()
  const reaches = (from: string, to: string, uf: UnionFind | null) => {
    const start = uf ? uf.find(from) : from
    const seen = new Set([start])
    const stack = [start]
    while (stack.length) {
      const v = stack.pop()!
      if (v === to) return true
      for (const o of out.get(v) ?? []) {
        const g = uf ? uf.find(o) : o
        if (!seen.has(g)) {
          seen.add(g)
          stack.push(g)
        }
      }
    }
    return false
  }
  parents.forEach((e, i) => {
    if (e.parent === e.child || reaches(e.child, e.parent, null)) broken.add(i)
    else out.set(e.parent, (out.get(e.parent) ?? new Set()).add(e.child))
  })
  const good = parents.filter((_, i) => !broken.has(i))
  // who must share a row becomes one point, unless one is an ancestor of the other
  const uf = new UnionFind()
  for (const id of ids) uf.find(id)
  const loose: [string, string][] = [...near]
  for (const [a, b] of same) {
    const ga = uf.find(a), gb = uf.find(b)
    if (ga === gb) continue
    if (reaches(ga, gb, uf) || reaches(gb, ga, uf)) {
      loose.push([a, b])
      continue
    }
    uf.union(ga, gb)
    const g = uf.find(ga)
    out.set(g, new Set([...(out.get(ga) ?? []), ...(out.get(gb) ?? [])]))
  }
  const index = new Map<string, number>()
  const at = (id: string) => {
    const g = uf.find(id)
    if (!index.has(g)) index.set(g, index.size)
    return index.get(g)!
  }
  for (const id of ids) at(id)
  let n = index.size
  const edges: Edge[] = []
  for (const e of good) edges.push({ from: at(e.parent), to: at(e.child), min: 1, w: 3 })
  // a helper above both: the sum of the two distances is how far they are apart
  const about = (a: number, b: number, w: number) => {
    if (a === b) return
    edges.push({ from: n, to: a, min: 0, w }, { from: n, to: b, min: 0, w })
    n++
  }
  for (const [a, b] of loose) about(at(a), at(b), 1)
  // everything in one piece
  const piece = new UnionFind()
  for (let i = 0; i < n; i++) piece.find(String(i))
  for (const e of edges) piece.union(String(e.from), String(e.to))
  for (let i = 1; i < index.size; i++)
    if (piece.find('0') !== piece.find(String(i))) {
      about(0, i, 0.01)
      piece.union('0', String(i))
    }
  const rank = networkSimplex(n, edges)
  const used = [...new Set(ids.map((id) => rank[at(id)]))].sort((a, b) => a - b)
  const rowAt = new Map(used.map((r, i) => [r, i]))
  return { rowOf: new Map(ids.map((id) => [id, rowAt.get(rank[at(id)])!])), rows: used.length, broken }
}

// ---------------------------------------------------------------- arranging

const isLine = (i: Item) => !i.members.length
export const circleKey = (ids: string[]) => [...ids].sort().join('|')
/** People around one middle: where in the item they start, how many, and x of the middle. */
export type Circle = { start: number; count: number; middle: number }
/** Where each member stands, from the first one; for which order of members. */
type Slots = { of: string; at: number[]; circles: Circle[] }

/**
 * Three or more who are all together stand around their middle: the first and the last on the left
 * and right, the others above. Nobody stands exactly above the middle, or the line to the children
 * would look like it came from them alone. The first is as far left of the middle as the last is right.
 */
function aroundMiddle(count: number): number[] {
  const up = count - 2, aside = up % 2 ? 26 : 10
  const above = Array.from({ length: up }, (_, i) => (i - (up - 1) / 2) * PLACE.SLOT + aside)
  const side = above[up - 1] + PLACE.SLOT / 2 + 7
  return [-side, ...above, side]
}

function slotsOf(i: Item): Slots {
  const { members } = i
  const of = i.circles ? members.join() : ''
  if (i.slots?.of === of && i.slots.at.length === members.length) return i.slots
  const at: number[] = [], circles: Circle[] = []
  for (let k = 0; k < members.length; k++) {
    if (at[k] === undefined) at[k] = k ? at[k - 1] + STEP : 0
    for (let count = i.circles ? members.length - k : 0; count > 2; count--) {
      if (!i.circles!.has(circleKey(members.slice(k, k + count)))) continue
      const xs = aroundMiddle(count), middle = at[k] - xs[0]
      xs.forEach((x, n) => (at[k + n] = middle + x))
      circles.push({ start: k, count, middle })
      k += count - 2 // the last one may be the first of the next
      break
    }
  }
  return (i.slots = { of, at, circles })
}
export const circlesOf = (i: Item) => (i.circles ? slotsOf(i).circles : [])
/** x of a member, from the first one. */
const offsetOf = (i: Item, m: string) => slotsOf(i).at[i.members.indexOf(m)] ?? 0
const widthOf = (i: Item) => slotsOf(i).at[i.members.length - 1] ?? 0
/** From the last person (or the line) of `a` to the first of `b`, its right neighbour, at least. */
const gapOf = (a: Item, b: Item, family: boolean) =>
  (isLine(a) ? (isLine(b) ? PLACE.LINE_GAP : PLACE.SLOT / 2 + PLACE.LINE_GAP) : isLine(b) ? PLACE.SLOT / 2 + PLACE.LINE_GAP : PLACE.SLOT + PLACE.BLOCK_GAP + (family ? 0 : PLACE.FAMILY_GAP))

/** Where a person of an item stands. */
export const memberX = (i: Item, m: string) => i.x + offsetOf(i, m)

/** Cost of one crossing, in pixels of line. */
const CROSSING = 400
/** Lines of step-parents are an extra: nobody leaves their place under their parents for them. */
const STEP_WEIGHT = 0.01

/**
 * `before`: where everyone stood, kept unless something clearly better is found.
 */
export function arrange(input: ArrangeInput, before?: Map<string, number>): Arrangement {
  const { ids, parents, same, near, born, step = [], circles = [] } = input
  const { rowOf, rows: rowCount, broken } = generationsOf(input)
  const place = new Map(ids.map((id, i) => [id, i]))
  const by = (a: string, b: string) => place.get(a)! - place.get(b)!
  const row = (id: string) => rowOf.get(id)!

  // ------------------------------------------------ side by side
  const adj = new Map<string, Set<string>>()
  const apart: [string, string][] = parents.filter((_, i) => broken.has(i)).map((e) => [e.parent, e.child])
  for (const [a, b] of [...same, ...near]) {
    if (a === b) continue
    if (row(a) !== row(b)) {
      apart.push([a, b])
      continue
    }
    adj.set(a, (adj.get(a) ?? new Set()).add(b))
    adj.set(b, (adj.get(b) ?? new Set()).add(a))
  }
  const itemOf = new Map<string, Item>()
  const blocks: Item[] = []
  const degree = (x: string) => adj.get(x)?.size ?? 0
  for (const id of ids) {
    if (itemOf.has(id)) continue
    const group = new Set([id])
    for (const x of group) for (const o of adj.get(x) ?? []) group.add(o)
    // a chain where possible: start at an end
    const start = [...group].sort((a, b) => degree(a) - degree(b) || by(a, b))[0]
    const members: string[] = []
    const walk = (x: string) => {
      if (members.includes(x)) return
      // those who are all together stay together
      const all = circles.filter((c) => c.includes(x)).sort((a, b) => b.length - a.length).find((c) => c.every((o) => o === x || !members.includes(o))) ?? []
      const next = [x, ...all.filter((o) => o !== x)]
      members.push(...next)
      for (const n of next) for (const o of [...(adj.get(n) ?? [])].sort((a, b) => degree(a) - degree(b) || by(a, b))) walk(o)
    }
    walk(start)
    const own = circles.filter((c) => group.has(c[0]))
    const item: Item = { row: row(id), members, x: 0, circles: own.length ? new Set(own.map(circleKey)) : undefined }
    blocks.push(item)
    for (const m of members) itemOf.set(m, item)
  }

  // ------------------------------------------------ nets
  const byKey = new Map<string, Net>()
  const net = (from: string[], kin: boolean) => {
    const id = (kin ? '' : 'pair:') + [...from].sort().join('|')
    const n = byKey.get(id) ?? { id, parents: [...from].sort(), children: [], row: row(from[0]), kin, via: new Map<number, Item>() }
    byKey.set(id, n)
    return n
  }
  const parentsOf = new Map<string, string[]>()
  parents.forEach((e, i) => !broken.has(i) && push(parentsOf, e.child, e.parent))
  for (const child of ids) {
    // parents in different rows: a line from each row
    const rows = new Map<number, string[]>()
    for (const p of new Set(parentsOf.get(child))) push(rows, row(p), p)
    for (const ps of rows.values()) net(ps, true).children.push(child)
  }
  for (const [a, b] of apart) {
    if (row(a) === row(b)) continue
    const [up, down] = row(a) < row(b) ? [a, b] : [b, a]
    const n = net([up], false)
    if (!n.children.includes(down)) n.children.push(down)
  }
  for (const { parent, child } of step) {
    if (row(parent) >= row(child)) continue
    const id = 'step:' + parent
    const n: Net = byKey.get(id) ?? { id, parents: [parent], children: [], row: row(parent), kin: false, step: true, via: new Map() }
    byKey.set(id, n)
    if (!n.children.includes(child)) n.children.push(child)
  }
  const nets = [...byKey.values()]
  // brothers and sisters, also half ones (with their partners) stand close, others a little apart
  const familiesOf = new Map<Item, Set<string>>()
  for (const n of nets) if (n.kin) for (const c of n.children) for (const p of n.parents) familiesOf.set(itemOf.get(c)!, (familiesOf.get(itemOf.get(c)!) ?? new Set()).add(p))
  const steps = new Map<Item, Map<Item, number>>()
  const minStep = (a: Item, b: Item) => {
    let of = steps.get(a)
    if (!of) steps.set(a, (of = new Map()))
    let d = of.get(b)
    if (d === undefined) {
      const fa = familiesOf.get(a), fb = familiesOf.get(b)
      of.set(b, (d = gapOf(a, b, !!fa && !!fb && [...fa].some((p) => fb.has(p)))))
    }
    return widthOf(a) + d
  }
  for (const n of nets)
    for (let r = n.row + 1; r < Math.max(...n.children.map(row)); r++) n.via.set(r, { row: r, members: [], net: n, x: 0 })

  /** The part of a net between row r and r + 1: from one item down to several. */
  type Part = { net: Net; from: Item; fromIds: string[]; to: { item: Item; id?: string }[]; w: number }
  const gaps: Part[][] = Array.from({ length: Math.max(0, rowCount - 1) }, () => [])
  const partsAt = new Map<Item, Part[]>()
  for (const n of nets)
    for (let r = n.row; r < Math.max(...n.children.map(row)); r++) {
      const to: Part['to'] = n.children.filter((c) => row(c) === r + 1).map((id) => ({ item: itemOf.get(id)!, id }))
      const on = n.via.get(r + 1)
      if (on) to.push({ item: on })
      const from = n.via.get(r) ?? itemOf.get(n.parents[0])!
      const part: Part = { net: n, from, fromIds: r === n.row ? n.parents : [], to, w: n.kin ? 1 : n.step ? STEP_WEIGHT : 0.15 }
      gaps[r].push(part)
      for (const i of new Set([from, ...to.map((t) => t.item)])) push(partsAt, i, part)
    }

  let rows: Item[][] = Array.from({ length: rowCount }, () => [])

  // ------------------------------------------------ what an order costs
  const pos = new Map<string, number>()
  const linePos = new Map<Item, number>()
  const index = (r: number) => {
    let i = 0
    for (const it of rows[r]) {
      if (isLine(it)) linePos.set(it, i++)
      else for (const m of it.members) pos.set(m, i++)
    }
  }
  const spread = (xs: number[]) => (Math.min(...xs) + Math.max(...xs)) / 2
  const fromPos = (p: Part) => (p.fromIds.length ? spread(p.fromIds.map((m) => pos.get(m)!)) : linePos.get(p.from)!)
  const toPos = (t: Part['to'][number]) => (t.id ? pos.get(t.id)! : linePos.get(t.item)!)
  /** Crossings between row r and the next. */
  const gapCost = (r: number) => {
    const parts = gaps[r]
    if (!parts) return 0
    const at = parts.map((p) => {
      const t = p.to.map(toPos)
      return { s: fromPos(p), t, lo: Math.min(...t), hi: Math.max(...t), w: p.w }
    })
    let cost = 0
    for (let i = 0; i < at.length; i++) {
      const a = at[i]
      for (let j = i + 1; j < at.length; j++) {
        const b = at[j]
        // most don't reach each other
        if (a.hi < b.lo || b.hi < a.lo) {
          if (a.s !== b.s && a.s < b.s !== a.hi < b.lo) cost += a.t.length * b.t.length * Math.min(a.w, b.w)
          continue
        }
        let less = 0, more = 0
        for (const x of a.t) for (const y of b.t) if (x < y) less++; else if (x > y) more++
        cost += (a.s < b.s ? more : a.s > b.s ? less : Math.min(more, less)) * Math.min(a.w, b.w)
      }
      // brothers and sisters from old to young, if nothing speaks against it
      const kids = parts[i].to.filter((t) => t.id && born.has(t.id))
      for (let x = 0; x < kids.length; x++)
        for (let y = x + 1; y < kids.length; y++) if ((toPos(kids[x]) - toPos(kids[y])) * (born.get(kids[x].id!)! - born.get(kids[y].id!)!) < 0) cost += 0.02
    }
    return cost
  }
  /** Couples (and others) of a row that don't stand next to each other. */
  const rowCost = (r: number) => {
    let cost = 0
    for (const it of rows[r]) {
      if (it.members.length < 3) continue
      for (const [i, m] of it.members.entries()) for (const o of adj.get(m) ?? []) cost += Math.max(0, it.members.indexOf(o) - i - 1) * 1.5
      if (!it.circles) continue
      const found = circlesOf(it)
      cost += (it.circles.size - found.length) * 3
      // whoever has children without the others stands on the left or right: from above, the line would run through the others'
      for (const c of found)
        for (const m of it.members.slice(c.start + 1, c.start + c.count - 1)) for (const p of partsAt.get(it) ?? []) if (p.from === it && p.net.kin && p.fromIds.includes(m) && p.fromIds.length < c.count) cost += 0.7
    }
    return cost
  }
  const crossings = () => {
    let c = 0
    for (let r = 0; r < rowCount; r++) index(r)
    for (let r = 0; r < rowCount; r++) c += gapCost(r) + rowCost(r)
    return c
  }

  // ------------------------------------------------ x for an order
  const fromOffset = (p: Part) => (p.fromIds.length ? spread(p.fromIds.map((m) => offsetOf(p.from, m))) : 0)
  const toOffset = (t: Part['to'][number]) => (t.id ? offsetOf(t.item, t.id) : 0)
  const spaceOut = () => {
    for (const items of rows) items.forEach((it, i) => i && (it.x = Math.max(it.x, items[i - 1].x + minStep(items[i - 1], it))))
  }
  /** Everyone to the middle of what they are connected to, keeping order and gaps, until nothing moves. */
  const settle = (sweeps: number) => {
    // straight long lines matter most, then a line of its own
    const parts = gaps.map((ps) => ps.map((p) => ({ from: p.from, fo: fromOffset(p), to: p.to.map((t) => ({ item: t.item, o: toOffset(t), w: p.w * (isLine(p.from) && isLine(t.item) ? 6 : isLine(p.from) || isLine(t.item) ? 3 : 1) })) })))
    const pull = new Map<Item, { sum: number; w: number }>()
    const relax = (r: number) => {
      const items = rows[r]
      pull.clear()
      for (const it of items) pull.set(it, { sum: it.x * 0.001, w: 0.001 })
      for (const p of parts[r] ?? []) for (const t of p.to) {
        const g = pull.get(p.from)!
        g.sum += (t.item.x + t.o - p.fo) * t.w
        g.w += t.w
      }
      for (const p of parts[r - 1] ?? []) for (const t of p.to) {
        const g = pull.get(t.item)!
        g.sum += (p.from.x + p.fo - t.o) * t.w
        g.w += t.w
      }
      const pools: { sum: number; w: number; n: number }[] = []
      const offs: number[] = []
      items.forEach((it, i) => {
        offs.push(i ? offs[i - 1] + minStep(items[i - 1], it) : 0)
        const g = pull.get(it)!
        pools.push({ sum: g.sum - offs[i] * g.w, w: g.w, n: 1 })
        while (pools.length > 1 && pools[pools.length - 2].sum / pools[pools.length - 2].w > pools[pools.length - 1].sum / pools[pools.length - 1].w) {
          const top = pools.pop()!, prev = pools[pools.length - 1]
          prev.sum += top.sum
          prev.w += top.w
          prev.n += top.n
        }
      })
      let i = 0
      for (const p of pools) for (let k = 0; k < p.n; k++, i++) items[i].x = p.sum / p.w + offs[i]
    }
    for (let s = 0; s < sweeps; s++) {
      for (let r = 0; r < rowCount; r++) relax(r)
      for (let r = rowCount - 2; r > 0; r--) relax(r)
    }
  }
  /** Length of all sideways lines. */
  const length = () => {
    let sum = 0
    for (const ps of gaps)
      for (const p of ps) {
        const xs = [p.from.x + fromOffset(p), ...p.to.map((t) => t.item.x + toOffset(t))]
        sum += (Math.max(...xs) - Math.min(...xs)) * p.w
      }
    return sum
  }

  // ------------------------------------------------ looking for a good order
  type Snap = { rows: { it: Item; m: string[]; x: number }[][] }
  const snapshot = (): Snap => ({ rows: rows.map((items) => items.map((it) => ({ it, m: [...it.members], x: it.x }))) })
  const restore = (s: Snap) => {
    rows = s.rows.map((items) =>
      items.map(({ it, m, x }) => {
        it.members = [...m]
        it.x = x
        return it
      }),
    )
  }
  const sortRow = (r: number, key: (it: Item) => number | null) => {
    const keys = new Map(rows[r].map((it, i) => [it, key(it) ?? i]))
    rows[r].sort((a, b) => keys.get(a)! - keys.get(b)!)
  }
  const meanOf = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null)
  /** Order a row by the middle of what its items are connected to above (or below). */
  const follow = (r: number, up: boolean) => {
    index(up ? r - 1 : r + 1)
    sortRow(r, (it) =>
      meanOf((partsAt.get(it) ?? []).flatMap((p) => (up ? (p.from.row === r - 1 ? p.to.filter((t) => t.item === it).map(() => fromPos(p)) : []) : p.from === it ? p.to.map(toPos) : []))),
    )
  }
  /** Move, turn around or reorder single items while that saves crossings. */
  const untangle = () => {
    for (let r = 0; r < rowCount; r++) index(r)
    for (let pass = 0; pass < 8; pass++) {
      let improved = false
      for (let r = 0; r < rowCount; r++) {
        const cost = () => {
          index(r)
          return gapCost(r) + rowCost(r) + (r ? gapCost(r - 1) : 0)
        }
        let best = cost()
        const better = (undo: () => void) => {
          const c = cost()
          if (c < best - 1e-9) {
            best = c
            improved = true
            return true
          }
          undo()
          index(r)
          return false
        }
        for (const it of rows[r]) {
          if (it.members.length < 2 || !best) continue
          it.members.reverse()
          better(() => it.members.reverse())
          if (it.members.length > 2)
            for (let i = 1; i < it.members.length; i++) {
              const swap = () => ([it.members[i - 1], it.members[i]] = [it.members[i], it.members[i - 1]])
              swap()
              better(swap)
            }
        }
        for (let i = 0; i < rows[r].length && best > 0; i++)
          for (let j = 0; j < rows[r].length && best > 0; j++) {
            if (i === j) continue
            const move = (a: number, b: number) => rows[r].splice(b, 0, ...rows[r].splice(a, 1))
            move(i, j)
            better(() => move(j, i))
          }
      }
      if (!improved) break
    }
  }
  const score = () => crossings() * CROSSING + length()
  const lines = nets.flatMap((n) => [...n.via.values()])

  /** Depth first through everyone related: who belongs together comes one after the other. */
  const walkFrom = (starts: Item[], down: boolean) => {
    rows = Array.from({ length: rowCount }, () => [])
    const seen = new Set<Item>()
    const visit = (it: Item) => {
      if (seen.has(it)) return
      seen.add(it)
      rows[it.row].push(it)
      const own = partsAt.get(it) ?? []
      const below = own.filter((p) => p.from === it).flatMap((p) => p.to.map((t) => t.item))
      const above = own.filter((p) => p.from !== it).map((p) => p.from)
      for (const o of down ? [...below, ...above] : [...above, ...below]) visit(o)
    }
    for (const it of [...starts, ...lines]) visit(it)
  }
  const spreadOut = () => {
    for (const items of rows) items.forEach((it, i) => (it.x = i ? items[i - 1].x + minStep(items[i - 1], it) : 0))
  }
  const members0 = new Map(blocks.map((b) => [b, [...b.members]]))
  const candidates: { snap: Snap; score: number }[] = []
  const finish = (start: () => void, sweeps: number) => {
    for (const [b, m] of members0) b.members = [...m]
    start()
    for (let s = 0; s < sweeps; s++) {
      const snap = snapshot(), was = crossings()
      if (s % 2) for (let r = rowCount - 2; r >= 0; r--) follow(r, false)
      else for (let r = 1; r < rowCount; r++) follow(r, true)
      if (crossings() > was) restore(snap)
    }
    untangle()
    spreadOut()
    settle(40)
    candidates.push({ snap: snapshot(), score: score() })
  }
  const top = [...blocks].sort((a, b) => a.row - b.row || by(a.members[0], b.members[0]))
  const bottom = [...blocks].sort((a, b) => b.row - a.row || by(a.members[0], b.members[0]))
  for (const down of [true, false]) {
    finish(() => walkFrom(top, down), 0)
    finish(() => walkFrom(bottom, down), 0)
    finish(() => walkFrom(top, down), 4)
  }

  /** Shorter lines: turn or swap neighbours, with everyone below (or above) following, if that saves at least `gain`. */
  const shorten = (budget: number, gain: number) => {
    let best = score()
    const attempt = (r: number, change: () => void, dir: 'down' | 'up' | 'only') => {
      if (budget-- <= 0) return false
      const snap = snapshot()
      change()
      if (dir === 'down') for (let i = r + 1; i < rowCount; i++) follow(i, true)
      if (dir === 'up') for (let i = r - 1; i >= 0; i--) follow(i, false)
      const c = crossings() * CROSSING
      if (c < best - gain) {
        spaceOut()
        settle(8)
        const s = c + length()
        if (s < best - gain) {
          best = s
          return true
        }
      }
      restore(snap)
      return false
    }
    for (let pass = 0; pass < 6; pass++) {
      let improved = false
      for (let r = 0; r < rowCount; r++)
        for (const dir of ['only', 'down', 'up'] as const) {
          for (let i = 0; i < rows[r].length; i++) {
            if (rows[r][i].members.length > 1 && attempt(r, () => rows[r][i].members.reverse(), dir)) improved = true
            for (const step of [1, 2, 3])
              if (i + step < rows[r].length && attempt(r, () => rows[r].splice(i + step, 0, ...rows[r].splice(i, 1)), dir)) improved = true
          }
        }
      if (!improved || budget <= 0) break
    }
    settle(60)
    return score()
  }
  candidates.sort((a, b) => a.score - b.score)
  const effort = Math.max(300, Math.min(1500, Math.round(60000 / ids.length)))
  let best = { snap: candidates[0].snap, score: Infinity }
  const warm = before && ids.some((id) => before.has(id))
  for (const c of candidates.slice(0, warm ? 1 : 2)) {
    restore(c.snap)
    const s = shorten(effort, 4)
    if (s < best.score) best = { snap: snapshot(), score: s }
  }
  // starting from how it looked before: kept unless the fresh one is clearly better, so that a
  // small change doesn't turn the whole tree around
  if (before && warm) {
    for (const [b, m] of members0) b.members = [...m]
    rows = Array.from({ length: rowCount }, () => [])
    const known = (it: Item) => meanOf(it.members.flatMap((m) => before.get(m) ?? []))
    const at = new Map<Item, number>()
    for (const b of blocks) {
      const xs = b.members.map((m) => before.get(m))
      const x = known(b)
      if (x === null) continue
      at.set(b, x)
      if (xs.every((v) => v !== undefined)) b.members.sort((m, o) => before.get(m)! - before.get(o)!)
      else {
        // someone new among them: the others as before, the new ones beside whom they belong to, outside
        const next = b.members.filter((m) => before.has(m)).sort((m, o) => before.get(m)! - before.get(o)!)
        for (const m of b.members) {
          if (before.has(m)) continue
          const i = next.findIndex((o) => same.some(([p, q]) => (p === m && q === o) || (q === m && p === o)))
          next.splice(i < 0 || i >= (next.length - 1) / 2 ? next.length : 0, 0, m)
        }
        b.members = next
      }
    }
    // the new ones next to those they are connected to
    for (let round = 0; round < 6; round++)
      for (const it of [...blocks, ...lines]) {
        if (at.has(it)) continue
        const x = meanOf((partsAt.get(it) ?? []).flatMap((p) => (p.from === it ? p.to.map((t) => t.item) : [p.from, ...p.to.map((t) => t.item)])).flatMap((o) => (o === it ? [] : (at.get(o) ?? []))))
        if (x !== null) at.set(it, x + 1)
      }
    for (const it of [...blocks, ...lines]) rows[it.row].push(it)
    for (const items of rows) items.sort((a, b) => (at.get(a) ?? 0) - (at.get(b) ?? 0))
    untangle()
    spreadOut()
    settle(40)
    // nobody changes places for a line that gets only a little shorter
    const s = shorten(effort, PLACE.SLOT)
    if (s <= best.score * 1.15 + CROSSING / 2) best = { snap: snapshot(), score: s }
  }
  restore(best.snap)
  settle(200)
  return { rowOf, rows, nets, itemOf }
}
