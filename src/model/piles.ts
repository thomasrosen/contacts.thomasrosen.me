import { inArea, kmBetween, type Area } from './eventTime'
import type { LngLat } from './geoData'

/*
 * Stacks in stacks: the whole gallery is the biggest one, in it lie smaller and smaller ones. All of it
 * follows from the photos, nothing is stored and nobody has to sort anything:
 *
 * - event:  what belongs to an event of the address book, its parts in stacks of their own
 * - doc:    the photos in a recipe or guide (guide.ts)
 * - trip:   several days away from where most photos are taken around that time
 * - day:    taken without a long pause
 * - part, bit: of a day with many photos what was taken in one go
 *
 * At the very bottom are the photos that are nearly the same (stacks.ts). They count as one here and are
 * never taken apart. To tell them from these, the stacks here are called piles in the code.
 *
 * What only follows from time and place needs three to be a pile; what somebody said belongs together, two.
 */

export type PileKind = 'event' | 'doc' | 'trip' | 'day' | 'part' | 'bit'
/** `id`: its kind and the event or document it is about, else its oldest photo: so it stays the same when others come. */
export type Pile = {
  id: string
  /** when its photos were taken */
  from: number
  to: number
  /** where the first one that knows it was taken */
  at?: LngLat
  /** of a document: what it is called */
  name?: string
  /** the ones that lie on top, the best first */
  cover: string[]
  /** the newest first */
  items: (string | Pile)[]
}
export const pileKind = (id: string) => id.slice(0, id.indexOf(':')) as PileKind
export const pileOf = (id: string) => id.slice(id.indexOf(':') + 1)
/** So many have to lie in it. */
export const least = (p: Pile) => (['event', 'doc'].includes(pileKind(p.id)) ? 2 : 3)

/** What is known of a photo. `day`: the day it was taken is known. */
export type Taken = { id: string; at: number; day: boolean; spot?: LngLat }
/** An event: its time and place, as `photoTest` (eventArea.ts) looks at them; without `from` only what is linked with it (`ids`) belongs to it. */
export type Span = { id: string; /** the event it is a part of */ above?: string; from?: number; to?: number; /** its day is not known: only a photo that was taken there belongs to it */ rough?: boolean; area?: Area; ids?: string[] }
export type GuidePhotos = { id: string; name: string; ids: string[] }
/** Whether a text says at its top that it is a recipe or instructions ("Art: Rezept" between two lines of ---). */
export const isGuide = (text: string) => /^\uFEFF?---/.test(text) && /^\s*(art|type|typ)\s*:\s*["']?(rezept|recipe|anleitung|instructions|guide|how-?to)["']?\s*$/im.test(text.slice(3, text.indexOf('\n---', 3)))

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR
/** An event longer than this says little about a single photo. */
export const LONGEST = 60 * DAY
/** After a pause like this it is another day, whatever the clock says. */
const NIGHT = 5 * HOUR
/** In a pile with more than this, smaller ones are looked for: after a pause or a way like this. */
const MANY = 12
const PAUSES: { kind: PileKind; pause: number; km: number }[] = [{ kind: 'part', pause: 45 * MINUTE, km: 1.5 }, { kind: 'bit', pause: 10 * MINUTE, km: 0.4 }]
/** So far from home it is a trip, when it goes on for longer than this and no two photos lie further apart than that. */
const AWAY = 60, TRIP = 20 * HOUR, SILENT = 2 * DAY
/** Home is where there are photos on so many days within about a year. */
const HOME_DAYS = 5

/** Photos that are nearly the same, or a single one. The first one's time counts. */
type Unit = { ids: string[]; at: number; day: boolean; spot?: LngLat }
type Node = { id: string; name?: string; units: Unit[]; nodes: Node[] }

function unitsOf(photos: Taken[], series: string[][]): Unit[] {
  const by = new Map(photos.map((p) => [p.id, p])), used = new Set<string>(), out: Unit[] = []
  const add = (all: Taken[]) => {
    // copies often say when they were saved: the earliest is the right one
    all.sort((a, b) => Number(b.day) - Number(a.day) || a.at - b.at || (a.id < b.id ? -1 : 1))
    out.push({ ids: all.map((p) => p.id), at: all[0].at, day: all[0].day, spot: all.find((p) => p.spot)?.spot })
  }
  for (const s of series) {
    const all = s.flatMap((id) => by.get(id) ?? [])
    for (const p of all) used.add(p.id)
    if (all.length) add(all)
  }
  for (const p of photos) if (!used.has(p.id)) add([p])
  return out.sort((a, b) => a.at - b.at || (a.ids[0] < b.ids[0] ? -1 : 1))
}
/** The first that is not before this time. */
function firstAt(units: Unit[], at: number) {
  let lo = 0, hi = units.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (units[mid].at < at) lo = mid + 1
    else hi = mid
  }
  return lo
}
/** In the order of time, cut wherever `apart` says so. */
function split<T>(list: T[], apart: (a: T, b: T) => boolean): T[][] {
  const out: T[][] = []
  for (const x of list) {
    const last = out[out.length - 1]
    if (last && !apart(last[last.length - 1], x)) last.push(x)
    else out.push([x])
  }
  return out
}

// ---------------------------------------------------------------- what somebody said

/** Puts every photo of an event into its pile, the shortest event first, and the piles into each other. */
function putEvents(root: Node, events: Span[]): Map<Unit, Node> {
  const { units } = root, by = new Map<string, Unit>(), where = new Map<Unit, Node>(), all = new Map<string, { e: Span; units: Set<Unit>; node: Node }>()
  for (const u of units) for (const id of u.ids) by.set(id, u)
  const long = (e: Span) => (e.from === undefined || e.to === undefined ? Infinity : e.to - e.from)
  const sorted = [...events].sort((a, b) => long(a) - long(b) || (a.id < b.id ? -1 : 1))
  for (const e of sorted) {
    const mine = new Set((e.ids ?? []).flatMap((id) => by.get(id) ?? []))
    if (long(e) <= LONGEST)
      for (let i = firstAt(units, e.from!); i < units.length && units[i].at <= e.to!; i++) {
        const u = units[i]
        if (u.day && (u.spot && e.area ? inArea(e.area, u.spot) : !e.rough)) mine.add(u)
      }
    if (mine.size || events.some((x) => x.above === e.id)) all.set(e.id, { e, units: mine, node: { id: `event:${e.id}`, units: [], nodes: [] } })
  }
  // what was linked by hand goes there, whatever else happened then
  const linked = (only: boolean) => {
    for (const { e, units: mine, node } of all.values()) for (const u of mine) if (!where.has(u) && (!only || u.ids.some((id) => e.ids?.includes(id)))) where.set(u, node)
  }
  linked(true)
  linked(false)
  const list = [...all.values()], up = new Map<string, string>()
  for (const { e, units: mine } of list) {
    const inside = () => list.find(({ e: f, units: theirs }) => f !== e && long(f) > long(e) && long(f) <= LONGEST && f.from! <= e.from! && f.to! >= e.to! && [...mine].filter((u) => theirs.has(u)).length * 2 >= mine.size)?.e.id
    const above = e.above && all.has(e.above) ? e.above : long(e) <= LONGEST ? inside() : undefined
    // never in a circle
    let x = above
    while (x && x !== e.id) x = up.get(x)
    if (above && !x) up.set(e.id, above)
  }
  for (const [u, node] of where) node.units.push(u)
  for (const { e, node } of list) (up.has(e.id) ? all.get(up.get(e.id)!)!.node : root).nodes.push(node)
  root.units = units.filter((u) => !where.has(u))
  return where
}

/** The photos of each guide, in the smallest event that has all of them. */
function putGuides(root: Node, guides: GuidePhotos[], where: Map<Unit, Node>, units: Unit[]) {
  const by = new Map<string, Unit>(), parents = new Map<Node, Node>(), taken = new Set<Unit>()
  for (const u of units) for (const id of u.ids) by.set(id, u)
  const walk = (n: Node) => n.nodes.forEach((x) => (parents.set(x, n), walk(x)))
  walk(root)
  const way = (u: Unit) => {
    const out: Node[] = []
    for (let n: Node | undefined = where.get(u) ?? root; n; n = parents.get(n)) out.push(n)
    return out
  }
  for (const g of [...guides].sort((a, b) => b.ids.length - a.ids.length || (a.id < b.id ? -1 : 1))) {
    const mine = [...new Set(g.ids.flatMap((id) => by.get(id) ?? []))].filter((u) => !taken.has(u))
    if (mine.length < 2) continue
    const ways = mine.map(way), into = ways[0].find((n) => ways.every((w) => w.includes(n)))!
    for (const u of mine) {
      taken.add(u)
      const from = where.get(u) ?? root
      from.units.splice(from.units.indexOf(u), 1)
    }
    into.nodes.push({ id: `doc:${g.id}`, name: g.name, units: mine, nodes: [] })
  }
}

// ---------------------------------------------------------------- what time and place say

const QUARTER = 91 * DAY
/** Where most photos were taken in the year around a time: on the most days, within about 25 km. */
function homes(units: Unit[]): (at: number) => LngLat | undefined {
  type Cell = { days: Set<number>; n: number; x: number; y: number }
  const quarters = new Map<number, Map<string, Cell>>()
  for (const { at, day, spot } of units) {
    if (!day || !spot) continue
    const q = Math.floor(at / QUARTER), key = `${Math.round(spot[0] / 0.4)} ${Math.round(spot[1] / 0.25)}`, cells = quarters.get(q) ?? new Map<string, Cell>()
    quarters.set(q, cells)
    const c = cells.get(key) ?? { days: new Set(), n: 0, x: 0, y: 0 }
    cells.set(key, c)
    c.days.add(Math.floor(at / DAY))
    c.n++
    c.x += spot[0]
    c.y += spot[1]
  }
  const known = new Map<number, LngLat | undefined>()
  return (at) => {
    const q = Math.floor(at / QUARTER)
    if (known.has(q)) return known.get(q)
    const sums = new Map<string, { days: number; n: number; x: number; y: number }>()
    for (let i = q - 2; i <= q + 2; i++)
      for (const [key, c] of quarters.get(i) ?? []) {
        const s = sums.get(key) ?? { days: 0, n: 0, x: 0, y: 0 }
        sums.set(key, { days: s.days + c.days.size, n: s.n + c.n, x: s.x + c.x, y: s.y + c.y })
      }
    const best = [...sums.values()].sort((a, b) => b.days - a.days || b.n - a.n)[0], home: LngLat | undefined = best && best.days >= HOME_DAYS ? [best.x / best.n, best.y / best.n] : undefined
    known.set(q, home)
    return home
  }
}

const inside = (n: Node): Unit[] => (n.nodes.length ? [...n.units, ...n.nodes.flatMap(inside)] : n.units)
const oldest = (units: Unit[]) => units.reduce((a, b) => (b.at < a.at ? b : a))
const auto = (kind: PileKind, units: Unit[], nodes: Node[] = []): Node => ({ id: `${kind}:${oldest([...units, ...nodes.flatMap(inside)]).ids[0]}`, units, nodes })

/** Photos and whole events, one after the other far from home, become a trip. */
function putTrips(root: Node, home: ReturnType<typeof homes>) {
  type Entry = { unit?: Unit; node?: Node; from: number; to: number; away?: boolean }
  const away = (u: Unit) => {
    const at = u.spot && home(u.at)
    return at ? kmBetween(at, u.spot!) > AWAY : undefined
  }
  const entries: Entry[] = root.units.filter((u) => u.day).map((unit) => ({ unit, from: unit.at, to: unit.at, away: away(unit) }))
  for (const node of root.nodes) {
    const units = inside(node).filter((u) => u.day), said = units.map(away).filter((x) => x !== undefined)
    // what the photos of a recipe have in common is no place
    if (units.length) entries.push({ node, from: oldest(units).at, to: units.reduce((t, u) => Math.max(t, u.at), 0), away: said.length ? said.every(Boolean) : undefined })
  }
  entries.sort((a, b) => a.from - b.from)
  let run: Entry[] = [], maybe: Entry[] = [], end = 0
  const gone = new Set<Unit | Node>(), trips: Node[] = []
  const close = () => {
    const units = run.flatMap((e) => e.unit ?? []), nodes = run.flatMap((e) => e.node ?? [])
    if (run.length && end - run[0].from >= TRIP && units.length + nodes.flatMap(inside).length >= 3 && units.length + nodes.length > 1) {
      trips.push(auto('trip', units, nodes))
      for (const x of [...units, ...nodes]) gone.add(x)
    }
    run = []
    maybe = []
  }
  for (const e of entries) {
    if (run.length && (e.away === false || e.from - end > SILENT)) close()
    if (e.away) {
      end = run.length ? Math.max(end, e.to) : e.to
      run.push(...maybe, e)
      maybe = []
    } else if (e.away === undefined && run.length) maybe.push(e)
  }
  close()
  root.units = root.units.filter((u) => !gone.has(u))
  root.nodes = [...root.nodes.filter((n) => !gone.has(n)), ...trips]
}

/** Smaller piles for what was taken in one go, where there are many. */
function parts(units: Unit[], [level, ...finer] = PAUSES): Node {
  const plain = { id: '', units, nodes: [] }
  if (!level || units.length <= MANY) return plain
  const all = split(units, (a, b) => b.at - a.at > level.pause || (!!a.spot && !!b.spot && kmBetween(a.spot, b.spot) > level.km))
  if (all.length < 2) return parts(units, finer)
  const some = all.filter((p) => p.length >= 3)
  if (!some.length) return plain
  return { id: '', units: all.filter((p) => p.length < 3).flat(), nodes: some.map((p) => ({ ...parts(p, finer), id: auto(level.kind, p).id })) }
}
/** Puts what is loose in here into days, and those into parts. */
function putDays(n: Node) {
  n.nodes.forEach((x) => putDays(x))
  // the photos of a guide belong together whenever they were taken
  if (n.id.startsWith('doc:')) return
  const days = split(n.units.filter((u) => u.day).sort((a, b) => a.at - b.at), (a, b) => b.at - a.at > NIGHT), rest = n.units.filter((u) => !u.day)
  for (const d of days) {
    if (d.length < 3) rest.push(...d)
    else n.nodes.push({ ...parts(d), id: auto('day', d).id })
  }
  n.units = rest
}

// ---------------------------------------------------------------- all of it

/** `better`: which of two photos lies on top, as for `sort`. */
export function pilesOf({ photos, series, events, guides, better }: { photos: Taken[]; series: string[][]; events: Span[]; guides: GuidePhotos[]; better: (a: string, b: string) => number }): (string | Pile)[] {
  const units = unitsOf(photos, series), root: Node = { id: '', units, nodes: [] }
  const where = putEvents(root, events)
  putGuides(root, guides, where, units)
  putTrips(root, homes(units))
  putDays(root)

  const top = (list: string[]) => list.reduce((a, b) => (better(b, a) < 0 ? b : a))
  /** Its stacks and photos, the newest first; those too small lie loose in the one around them. */
  const lay = (n: Node): { units: Unit[]; piles: Pile[] } => {
    const units = [...n.units], piles: Pile[] = []
    for (const x of n.nodes) {
      const inner = lay(x), size = inside(x).length, said = x.id.startsWith('event:') || x.id.startsWith('doc:')
      if (size < (said ? 2 : 3)) {
        units.push(...inner.units)
        piles.push(...inner.piles)
        continue
      }
      // one that has nothing but another one in it: only what somebody gave a name counts
      const [only] = inner.piles, alone = !inner.units.length && inner.piles.length === 1
      if (alone && !said) piles.push(only)
      else piles.push(alone && !['event', 'doc'].includes(pileKind(only.id)) ? { ...only, id: x.id, ...(x.name ? { name: x.name } : {}) } : make(x, inner.units, inner.piles))
    }
    return { units, piles }
  }
  const order = (units: Unit[], piles: Pile[]) =>
    [...units.map((u) => ({ at: u.at, day: u.day, x: u.ids as (string | Pile)[] })), ...piles.map((p) => ({ at: p.to, day: true, x: [p] as (string | Pile)[] }))].sort((a, b) => Number(b.day) - Number(a.day) || b.at - a.at).flatMap((e) => e.x)
  function make(n: Node, units: Unit[], piles: Pile[]): Pile {
    const all = inside(n), dated = all.filter((u) => u.day), times = (dated.length ? dated : all).map((u) => u.at)
    return {
      id: n.id,
      from: times.reduce((a, b) => Math.min(a, b)),
      to: times.reduce((a, b) => Math.max(a, b)),
      at: all.reduce<Unit | undefined>((a, u) => (u.spot && (!a || u.at < a.at) ? u : a), undefined)?.spot,
      ...(n.name ? { name: n.name } : {}),
      cover: [...units.map((u) => top(u.ids)), ...piles.map((p) => p.cover[0])].sort(better).slice(0, 3),
      items: order(units, piles),
    }
  }
  const all = lay(root)
  return order(all.units, all.piles)
}

/** All photos in it. */
export const flat = (items: (string | Pile)[]): string[] => {
  const out: string[] = []
  const walk = (list: (string | Pile)[]) => {
    for (const x of list) {
      if (typeof x === 'string') out.push(x)
      else walk(x.items)
    }
  }
  walk(items)
  return out
}
/** The one with this id; when its oldest photo is not that any more, the one of the same kind that has it, else the smallest. */
export function findPile(items: (string | Pile)[], id: string): Pile | undefined {
  let same: Pile | undefined, has: Pile | undefined
  const photo = pileOf(id), kind = pileKind(id), said = kind === 'event' || kind === 'doc'
  const walk = (list: (string | Pile)[], above: Pile[]): Pile | undefined => {
    for (const x of list) {
      if (typeof x === 'string') {
        if (!said && x === photo) {
          has = above.at(-1)
          same = above.findLast((p) => pileKind(p.id) === kind)
        }
      } else {
        const found = x.id === id ? x : walk(x.items, [...above, x])
        if (found) return found
      }
    }
  }
  return walk(items, []) ?? same ?? has
}

// ---------------------------------------------------------------- what a view shows

/** What lies in a pile among those shown, the newest first. */
export type Heap<T> = { pile: Pile; list: T[] }
/**
 * Of a list of photos those in one pile as one, where the newest of them stood; `items`: what lies in the
 * pile that is open. Whoever narrows the list down sees piles only of what is left, and no pile around
 * everything there is. `by`: the stack of nearly equal ones each photo is in (stacks.ts), which counts as one.
 */
export function heap<T extends { id: string }>(list: T[], items: (string | Pile)[], by: Map<string, string[]>): { list: T[]; heaps: Map<string, Heap<T>> } {
  const here = new Map(list.map((m) => [m.id, m])), heaps = new Map<string, Heap<T>>(), put = new Map<string, T | null>()
  const piles = items.filter((x): x is Pile => typeof x !== 'string').flatMap((pile) => {
    const mine = flat([pile]).flatMap((id) => here.get(id) ?? [])
    return mine.length && new Set(mine.map((m) => by.get(m.id) ?? m.id)).size >= least(pile) ? [{ pile, mine }] : []
  })
  if (piles.length === 1 && piles[0].mine.length === list.length) return heap(list, piles[0].pile.items, by)
  for (const { pile, mine } of piles) {
    const top = pile.cover.map((id) => here.get(id)).find(Boolean) ?? mine[0]
    for (const m of mine) put.set(m.id, null)
    put.set(mine[0].id, top)
    heaps.set(top.id, { pile, list: mine })
  }
  return { list: piles.length ? list.flatMap((m) => (put.has(m.id) ? (put.get(m.id) ?? []) : m)) : list, heaps }
}
