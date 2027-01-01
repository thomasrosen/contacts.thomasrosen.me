import { inArea, kmBetween, type Area } from './eventTime'
import type { LngLat } from './geoData'
import { addCells, addPlaces, clusters, WIDE, wide, worthOf, type Cluster } from './pileMatch'
import { aboutOf, countsOf, mainSpot, Names, THINGS, unitsOf, type About, type Counts, type PileType, type Taken, type Unit } from './pileUnits'

/*
 * Stacks in stacks: the whole gallery is the biggest one, in it lie smaller and smaller ones. All of it
 * follows from the photos, nothing is stored and nobody has to sort anything. By date:
 *
 * - event:  what belongs to an event of the address book, its parts in stacks of their own
 * - doc:    the photos in a recipe or guide (guide.ts)
 * - trip:   several days away from where most photos are taken around that time
 * - day:    taken without a long pause
 * - part, bit: of a day with many photos what was taken in one go
 * - year, month: around all of these, as soon as more lie side by side than one can take in
 *
 * Or by something else, and in each of those by date again:
 *
 * - type:   what kind of file it is
 * - label:  a stack for each label; what has several lies in several
 * - match:  what belongs together by all that is known of it (pileMatch.ts), also in several, and smaller ones in it
 *
 * At the very bottom are the photos that are nearly the same (stacks.ts). They count as one here and are
 * never taken apart. To tell them from these, the stacks here are called piles in the code.
 *
 * What only follows from time and place needs three to be a pile; what somebody said belongs together, two.
 */

export type { PileType, Taken } from './pileUnits'
/** What the stacks are made by. */
export const PILES_BY = ['date', 'type', 'labels', 'match'] as const
export type PilesBy = (typeof PILES_BY)[number]
/** Which stacks: of the gallery, of all files, or of everything there is (`all`). */
export type Scope = { files: boolean; all?: boolean; by: PilesBy }

export type PileKind = 'event' | 'doc' | 'trip' | 'day' | 'part' | 'bit' | 'month' | 'year' | 'type' | 'label' | 'match'
/**
 * `id`: its kind and the event or document it is about, else its oldest photo: so it stays the same when others come.
 * Before it stands which stacks it is one of (`Scope`; nothing: those of the gallery by date), and the stacks around it where the
 * same photo can lie in several: "p.labels/label:abc/day:xyz".
 */
export type Pile = {
  id: string
  /** when its photos were taken; 0: nothing in it has a date */
  from: number
  to: number
  /** where most of them were taken */
  at?: LngLat
  /** of a document: what it is called */
  name?: string
  /** what most in it have in common, but not all around it */
  about?: About
  /** the ones that lie on top, the best first */
  cover: string[]
  /** the newest first */
  items: (string | Pile)[]
}
const own = (id: string) => id.slice(id.lastIndexOf('/') + 1)
export const pileKind = (id: string) => own(id).split(':', 1)[0] as PileKind
export const pileOf = (id: string) => own(id).slice(own(id).indexOf(':') + 1)
const SCOPE = /^([efp])\.(date|type|labels|match)\//
/** Which stacks one belongs to. */
export function scopeOf(id: string): Scope {
  const [, where, by] = SCOPE.exec(id) ?? []
  return { files: where === 'f' || where === 'e', ...(where === 'e' ? { all: true } : {}), by: (by as PilesBy) ?? 'date' }
}
export const scopeKey = ({ files, all, by }: Scope) => (!files && by === 'date' ? '' : `${all ? 'e' : files ? 'f' : 'p'}.${by}/`)
/** Somebody said so, by hand or by what they made. */
const SAID: PileKind[] = ['event', 'doc', 'type', 'label'], NAMED: PileKind[] = [...SAID, 'match']
/** So many have to lie in it. */
export const least = (p: Pick<Pile, 'id'>) => (SAID.includes(pileKind(p.id)) ? 2 : 3)

/** An event: its time and place, as `photoTest` (eventArea.ts) looks at them; without `from` only what is linked with it (`ids`) belongs to it. */
export type Span = { id: string; /** the event it is a part of */ above?: string; from?: number; to?: number; /** its day is not known: only a photo that was taken there belongs to it */ rough?: boolean; area?: Area; ids?: string[] }
export type GuidePhotos = { id: string; name: string; ids: string[] }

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

type Node = { id: string; name?: string; units: Unit[]; nodes: Node[]; /** the same photo may lie in the one next to it too */ shared?: true }

/** A recipe is a file like any other, all others are told with the question (pileThings.ts). */
const isThing = (u: Unit) => u.type !== 'recipe' && THINGS.includes(u.type)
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
  const { units } = root, above = new Set(events.map((e) => e.above)), by = new Map<string, Unit>(), where = new Map<Unit, Node>(), all = new Map<string, { e: Span; units: Set<Unit>; node: Node }>()
  for (const u of units) for (const id of u.ids) by.set(id, u)
  const long = (e: Span) => (e.from === undefined || e.to === undefined ? Infinity : e.to - e.from)
  const sorted = [...events].sort((a, b) => long(a) - long(b) || (a.id < b.id ? -1 : 1))
  for (const e of sorted) {
    const mine = new Set((e.ids ?? []).flatMap((id) => by.get(id) ?? []))
    if (long(e) <= LONGEST)
      for (let i = firstAt(units, e.from!); i < units.length && units[i].at <= e.to!; i++) {
        const u = units[i]
        // what else there is belongs to an event only when somebody said so
        if (u.day && !isThing(u) && (u.spot && e.area ? inArea(e.area, u.spot) : !e.rough)) mine.add(u)
      }
    if (mine.size || above.has(e.id)) all.set(e.id, { e, units: mine, node: { id: `event:${e.id}`, units: [], nodes: [] } })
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
    const over = e.above && all.has(e.above) ? e.above : long(e) <= LONGEST ? inside() : undefined
    // never in a circle
    let x = over
    while (x && x !== e.id) x = up.get(x)
    if (over && !x) up.set(e.id, over)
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

const inside = (n: Node): Unit[] => (n.nodes.length ? [...new Set([...n.units, ...n.nodes.flatMap(inside)])] : n.units)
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
  // the event itself and its tasks lie beside its photos, in none of their days
  const beside = n.id.startsWith('event:') ? n.units.filter(isThing) : [], own = beside.length ? n.units.filter((u) => !isThing(u)) : n.units
  const days = split(own.filter((u) => u.day).sort((a, b) => a.at - b.at), (a, b) => b.at - a.at > NIGHT), rest = [...beside, ...own.filter((u) => !u.day)]
  if (beside.length && days.length === 1 && rest.length === beside.length && !n.nodes.length) {
    const { units, nodes } = parts(days[0])
    n.units = [...beside, ...units]
    n.nodes = nodes
    return
  }
  for (const d of days) {
    if (d.length < 3) rest.push(...d)
    else n.nodes.push({ ...parts(d), id: auto('day', d).id })
  }
  n.units = rest
}

/** One more in the list of a key. */
function add<K, T>(to: Map<K, T[]>, key: K, x: T) {
  const list = to.get(key)
  if (list) list.push(x)
  else to.set(key, [x])
}

/** With this many side by side one needs years and months; then only those of the newest year are at the top. */
const ROOM = 24
function putMonths(root: Node) {
  type Entry = { unit?: Unit; node?: Node; at: number; day: boolean }
  // what has no date lies beside them
  const beside = root.units.filter((u) => u.dateless)
  const entries: Entry[] = [...root.units.filter((u) => !u.dateless).map((unit) => ({ unit, at: unit.at, day: unit.day })), ...root.nodes.map((node) => ({ node, at: inside(node).reduce((t, u) => (u.dateless ? t : Math.max(t, u.at)), 0), day: true }))]
  if (entries.length <= ROOM) return
  const put = (list: Entry[], id: string): Node => ({ id, units: list.flatMap((e) => e.unit ?? []), nodes: list.flatMap((e) => e.node ?? []) })
  const group = (list: Entry[], key: (e: Entry) => string) => {
    const by = new Map<string, Entry[]>()
    for (const e of list) add(by, key(e), e)
    return [...by]
  }
  // the newest year is that of the photos: an event or a task can lie years ahead
  const newestOf = (list: Entry[]) => list.reduce((t, e) => (e.day ? Math.max(t, e.at) : t), 0), taken = entries.filter((e) => (e.unit ? [e.unit] : inside(e.node!)).some((u) => !isThing(u)))
  const newest = new Date(newestOf(taken) || newestOf(entries)).getFullYear()
  root.units = beside
  root.nodes = []
  for (const [year, all] of group(entries, (e) => String(new Date(e.at).getFullYear()))) {
    // only the year of the others is known
    const loose = all.filter((e) => !e.day), months = group(all.filter((e) => e.day), (e) => `month:${year}-${String(new Date(e.at).getMonth() + 1).padStart(2, '0')}`).map(([id, list]) => put(list, id))
    const into = Number(year) === newest ? root : put([], `year:${year}`)
    if (into === root && loose.length > ROOM) root.nodes.push(put(loose, `year:${year}`))
    else into.units.push(...loose.map((e) => e.unit!))
    into.nodes.push(...months)
    if (into !== root) root.nodes.push(into)
  }
}

// ---------------------------------------------------------------- all of it

type Told = { events: Span[]; guides: GuidePhotos[]; places: [string, LngLat][]; home: ReturnType<typeof homes> }
/** `more`: stacks that lie among them. */
function byDate(units: Unit[], { events, guides, home }: Told, more: Node[] = []): Node {
  const root: Node = { id: '', units, nodes: [] }, where = putEvents(root, events)
  putGuides(root, guides, where, units)
  putTrips(root, home)
  putDays(root)
  root.nodes.push(...more)
  putMonths(root)
  return root
}
const TYPES: PileType[] = [...THINGS, 'image', 'video', 'shot', 'pdf', 'table', 'text', 'audio', 'file']
const byType = (units: Unit[], told: Told): Node => ({ id: '', units: [], nodes: TYPES.map((type) => ({ ...byDate(units.filter((u) => u.type === type), told), id: `type:${type}` })).filter((n) => inside(n).length) })
function byLabel(units: Unit[], names: Names, told: Told): Node {
  const by = new Map<number, Unit[]>(), rest: Unit[] = []
  for (const u of units) {
    const labels = u.tags.filter((t) => names.all[t].startsWith('label:'))
    for (const t of labels) add(by, t, u)
    if (!labels.length) rest.push(u)
  }
  const old: Node = { id: '', units: rest, nodes: [] }
  putMonths(old)
  return { id: '', units: old.units, nodes: [...[...by].sort((a, b) => b[1].length - a[1].length || a[0] - b[0]).map(([t, list]) => ({ ...byDate(list, told), id: names.all[t], shared: true as const })), ...old.nodes] }
}
/** So deep they lie in each other. */
const DEEP = 5
function byMatch(all: Unit[], names: Names, told: Told): Node {
  // whoever belongs to an event by time and place has that in common with the others, as if it was said
  for (const [u, node] of putEvents({ id: '', units: all, nodes: [] }, told.events)) u.tags = [...new Set([...u.tags, names.of(`on:${pileOf(node.id)}`)])]
  for (const g of told.guides) {
    const mine = new Set(g.ids), tag = names.of(`file:${g.id}`)
    for (const u of all) if (u.ids.some((id) => mine.has(id)) && !u.tags.includes(tag)) u.tags.push(tag)
  }
  addPlaces(all, told.places, names)
  addCells(all, names)
  const worth = worthOf(all, names), called = new Map(told.guides.map((g) => [`file:${g.id}`, g.name]))
  const put = (id: string, units: Unit[], known: Set<number>, deep: number): Node => {
    if (id && units.length <= MANY) return { id, units, nodes: [], shared: true }
    const stack = (c: Cluster) => ({ ...put(`match:${c.tag}`, c.units, new Set([...known, ...c.common]), deep + 1), name: called.get(c.tag) })
    const much = units.length > WIDE * MANY
    let { found, rest } = deep < DEEP && !much ? clusters(units, names, worth, known) : { found: [], rest: units }, small: Cluster[] = []
    // too many to look at: a few wide ones first, and by date what is in none of them
    if (deep < DEEP && (much || found.length > WIDE)) {
      ;({ found, rest } = wide(units, names, known))
      ;({ found: small, rest } = clusters(rest, names, worth, known))
    }
    const old = byDate(rest, { ...told, events: [], guides: [] }, small.map(stack))
    return { id, units: old.units, nodes: [...found.map(stack), ...old.nodes], shared: true }
  }
  return put('', all, new Set(), 0)
}

/** `better`: which of two photos lies on top, as for `sort`. */
export function pilesOf({ photos, series, events, guides, places = [], better, files = false, all: every = false, by = 'date' }: { photos: Taken[]; series: string[][]; events: Span[]; guides: GuidePhotos[]; /** those of the address book */ places?: [id: string, at: LngLat][]; better: (a: string, b: string) => number } & Partial<Scope>): (string | Pile)[] {
  const names = new Names(), units = unitsOf(photos, series, names), told: Told = { events, guides, places, home: homes(units) }
  const root = by === 'type' ? byType(units, told) : by === 'labels' ? byLabel(units, names, told) : by === 'match' ? byMatch(units, names, told) : byDate(units, told)

  const top = (list: string[]) => list.reduce((a, b) => (better(b, a) < 0 ? b : a))
  /** Its stacks and photos, the newest first; those too small lie loose in the one around them. `counts`: what they are compared with for their names; a month says nothing about what is in it. */
  const lay = (n: Node, counts: Counts, path: string): { units: Unit[]; piles: Pile[] } => {
    const units = [...n.units], piles: Pile[] = []
    for (const x of n.nodes) {
      const all = inside(x), kind = pileKind(x.id), id = path + x.id, small = all.length < least(x)
      const mine = small ? counts : countsOf(all), inner = lay(x, ['year', 'month'].includes(kind) ? counts : mine, x.shared && !small ? `${id}/` : path)
      if (small) {
        units.push(...inner.units)
        piles.push(...inner.piles)
        continue
      }
      // one that has nothing but another one in it: only what somebody gave a name counts
      const [only] = inner.piles, alone = !inner.units.length && inner.piles.length === 1
      if (alone && !NAMED.includes(kind)) {
        piles.push(only)
        continue
      }
      const about = aboutOf(mine, counts, names, kind === 'trip', kind === 'match' ? pileOf(x.id) : '')
      piles.push(make({ id, name: x.name, all, about, at: mainSpot(mine) }, inner.units, inner.piles, alone && !NAMED.includes(pileKind(only.id)) ? only : undefined))
    }
    return { units, piles }
  }
  const order = (units: Unit[], piles: Pile[]) => {
    const loose = units.map((u) => ({ at: u.dateless ? 0 : u.at, day: u.day, x: u.ids as (string | Pile)[] })), dated = piles.filter((p) => !isTopic(p)).map((p) => ({ at: p.to, day: true, x: [p] as (string | Pile)[] }))
    // what is not by date stands first, the biggest first
    return [...piles.filter(isTopic), ...[...loose, ...dated].sort((a, b) => Number(b.day) - Number(a.day) || b.at - a.at).flatMap((e) => e.x)]
  }
  function make({ id, name, all, about, at }: { id: string; name?: string; all: Unit[]; about: About; at?: LngLat }, units: Unit[], piles: Pile[], only?: Pile): Pile {
    const dated = all.filter((u) => u.day), times = (dated.length ? dated : all.filter((u) => !u.dateless)).map((u) => u.at)
    return {
      id,
      from: times.length ? times.reduce((a, b) => Math.min(a, b)) : 0,
      to: times.length ? times.reduce((a, b) => Math.max(a, b)) : 0,
      at,
      ...(name ? { name } : {}),
      ...(about.length ? { about } : {}),
      cover: only?.cover ?? [...new Set([...units.map((u) => top(u.ids)), ...piles.map((p) => p.cover[0])])].sort(better).slice(0, 3),
      items: only?.items ?? order(units, piles),
    }
  }
  const all = lay(root, countsOf(units), scopeKey({ files, all: every, by }))
  return order(all.units, all.piles)
}
/** Not one after the other in time. */
export const isTopic = (p: Pile) => ['type', 'label', 'match'].includes(pileKind(p.id))

/** What is in a pile is asked for again and again. */
const flats = new WeakMap<Pile, string[]>()
/** All photos in it, each once. */
export const flat = (items: (string | Pile)[]): string[] => {
  const [only] = items, pile = items.length === 1 && typeof only !== 'string' ? only : undefined, known = pile && flats.get(pile)
  if (known) return known
  const out = new Set<string>()
  const walk = (list: (string | Pile)[]) => {
    for (const x of list) {
      if (typeof x === 'string') out.add(x)
      else walk(x.items)
    }
  }
  walk(items)
  const all = [...out]
  if (pile) flats.set(pile, all)
  return all
}
/**
 * The one with this id; when its oldest photo is not that any more, the one of the same kind that has it, else the smallest.
 * Of one that lay in a stack next to which the same photos can lie, only in that one.
 */
export function findPile(items: (string | Pile)[], id: string): Pile | undefined {
  const exact = (list: (string | Pile)[], id: string): Pile | undefined => {
    for (const x of list) {
      if (typeof x === 'string') continue
      const found = x.id === id ? x : exact(x.items, id)
      if (found) return found
    }
  }
  const found = exact(items, id)
  if (found) return found
  const photo = pileOf(id), kind = pileKind(id), path = id.slice(0, id.lastIndexOf('/')), around = path.includes('/') ? exact(items, path) : undefined
  if (path.includes('/') && !around) return
  if (NAMED.includes(kind) || kind === 'month' || kind === 'year') return
  let same: Pile | undefined, has: Pile | undefined
  const walk = (list: (string | Pile)[], above: Pile[]): boolean =>
    list.some((x) => {
      if (typeof x !== 'string') return walk(x.items, [...above, x])
      if (x !== photo) return false
      has = above.at(-1)
      same = above.findLast((p) => pileKind(p.id) === kind)
      return true
    })
  walk(around?.items ?? items, [])
  return same ?? has
}

// ---------------------------------------------------------------- what a view shows

/** Up to so many tiles years and months are opened. */
const SHOWN = 36
/** What lies in a pile among those shown. */
export type Heap<T> = { pile: Pile; list: T[] }
/**
 * Of a list of photos those in one pile as one, where the newest of them stood; piles that are not by date
 * stand first. `items`: what lies in the pile that is open. Whoever narrows the list down sees piles only of
 * what is left, and no pile around everything there is. `by`: the stack of nearly equal ones each photo is
 * in (stacks.ts), which counts as one. Each pile has a photo of its own on top, also when others have the same ones.
 * `keep`: also one that is around everything there is.
 */
export function heap<T extends { id: string }>(list: T[], items: (string | Pile)[], by: Map<string, string[]>, keep = false): { list: T[]; heaps: Map<string, Heap<T>> } {
  const here = new Map(list.map((m) => [m.id, m])), heaps = new Map<string, Heap<T>>(), put = new Map<string, T[]>(), first: T[] = []
  const count = (all: string[]) => new Set(all.flatMap((id) => (here.has(id) ? [by.get(id) ?? id] : []))).size
  /** The piles to be seen among these, and how many tiles that makes. */
  const look = (items: (string | Pile)[]) => {
    const loose = items.filter((x) => typeof x === 'string'), piles: { pile: Pile; mine: T[] }[] = []
    for (const pile of items) {
      if (typeof pile === 'string') continue
      const ids = flat([pile]).filter((id) => here.has(id))
      if (ids.length && count(ids) >= least(pile)) piles.push({ pile, mine: ids.map((id) => here.get(id)!) })
      else loose.push(...ids)
    }
    return { piles, n: piles.length + count(loose) }
  }
  let { piles, n } = look(items)
  if (!keep && piles.length === 1 && piles[0].mine.length === list.length) return heap(list, piles[0].pile.items, by)
  // years and months are only there where it would be too much without them: the newest open first, as far as there is room
  for (let i = 0; i < piles.length; ) {
    const inner = ['year', 'month'].includes(pileKind(piles[i].pile.id)) ? look(piles[i].pile.items) : undefined
    if (inner && n - 1 + inner.n <= SHOWN) {
      piles = [...piles.slice(0, i), ...inner.piles, ...piles.slice(i + 1)]
      n += inner.n - 1
    } else i++
  }
  for (const { pile, mine } of piles) {
    const top = pile.cover.map((id) => here.get(id)).find((m) => m && !heaps.has(m.id)) ?? mine.find((m) => !heaps.has(m.id))
    // the same photos are on others already
    if (!top) continue
    for (const m of mine) if (!put.has(m.id)) put.set(m.id, [])
    if (isTopic(pile)) first.push(top)
    else put.get(mine[0].id)!.push(top)
    heaps.set(top.id, { pile, list: mine })
  }
  return { list: heaps.size ? [...first, ...list.flatMap((m) => put.get(m.id) ?? [m])] : list, heaps }
}
