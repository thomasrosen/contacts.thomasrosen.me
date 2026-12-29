import { kmBetween } from './eventTime'
import type { LngLat } from './geoData'
import { cellOf, ROW, type Names, type Unit } from './pileUnits'
import { PLAIN_LABELS } from './mediaLabels'

/*
 * Which photos and files belong together, whenever they are from: everything known of them is compared
 * (the tags of pileUnits.ts). Whatever some of them have in common can be the beginning of a stack: a
 * person, a place, a word in the title. How good a stack is follows from all that most in it share, and
 * what is rare counts more. The best ones are taken one after the other as long as they bring something
 * new; whoever fits really well into several lies in all of them.
 *
 * Where that makes more than fit side by side, it begins with wide ones (`wide`): each has one thing in common, a
 * person, a town, a word, and as many photos as possible. What is closer to each other is found in there.
 */

export type Cluster = { /** the tag it began with */ tag: string; units: Unit[]; /** what most have in common */ common: number[] }

const LEAST = 3
/** What more than this many have in common is no stack, but all of it. */
const MOST = 0.8
/** So many of a stack have to have something for it to be common to them; a stack has to have this much in common. */
const COMMON = 0.6, GOOD = 0.25
/** One that lies in another stack already, or lacks what this one began with, needs this much of what they have in common. */
const FITS = 0.6, JOINS = 0.75
/** What it is worth to have it in common. */
const WORTH: Record<string, number> = { on: 1, file: 1.2, title: 0.4, word: 0.8, label: 0.6, near: 0.9, cell: 0.4, by: 0.3 }
/** A stack does not begin with these. A few houses alone say little: only a place that has a name does (`addPlaces`). */
const NO_START = ['by', 'title', 'near']
/** What the app sees on many pictures brings nobody together. */
const dull = new Set([...PLAIN_LABELS].map((id) => `label:${id}`))
const kindOf = (tag: string) => tag.slice(0, tag.indexOf(':'))

/** Adds where it was taken to what is known of each. A town is one, wherever the net over the world cuts it. */
export function addCells(units: Unit[], names: Names) {
  const n = new Map<number, number>(), town = new Map<number, number>()
  for (const { spot } of units) if (spot) n.set(cellOf(spot, 15), (n.get(cellOf(spot, 15)) ?? 0) + 1)
  for (const [cell] of [...n].sort((a, b) => b[1] - a[1] || a[0] - b[0])) {
    if (town.has(cell)) continue
    for (const row of [-ROW, 0, ROW]) for (const col of [-1, 0, 1]) if (n.has(cell + row + col) && !town.has(cell + row + col)) town.set(cell + row + col, cell)
  }
  for (const u of units) if (u.spot) u.tags.push(names.of(`near:${cellOf(u.spot, 0.5)}`), names.of(`cell:${town.get(cellOf(u.spot, 15))}`))
}
/** So near is still at a place (km). */
const AT = 0.2
/** Whoever was taken at a place of the address book has that in common, as if it was said. */
export function addPlaces(units: Unit[], places: [id: string, at: LngLat][], names: Names) {
  const by = new Map<number, [string, LngLat][]>()
  for (const p of places) by.set(cellOf(p[1], 1), [...(by.get(cellOf(p[1], 1)) ?? []), p])
  if (by.size) for (const u of units) {
    if (!u.spot) continue
    const cell = cellOf(u.spot, 1)
    let best: string | undefined, km = AT
    for (const row of [-ROW, 0, ROW]) for (const col of [-1, 0, 1]) for (const [id, at] of by.get(cell + row + col) ?? []) {
      const d = kmBetween(u.spot, at)
      if (d <= km) [best, km] = [id, d]
    }
    if (best && !u.tags.includes(names.of(`on:${best}`))) u.tags.push(names.of(`on:${best}`))
  }
}

/** How much each tag is worth: the rarer among all, the more. */
export function worthOf(units: Unit[], names: Names): Float64Array {
  const n = new Float64Array(names.all.length), all = Math.log(Math.max(2, units.length))
  for (const u of units) for (const t of u.tags) n[t]++
  return n.map((n, t) => (n < 2 || dull.has(names.all[t]) ? 0 : (WORTH[kindOf(names.all[t])] ?? 0) * (1 - Math.log(n) / all)))
}

/** So many wide ones at most, none with more than this much of all. */
export const WIDE = 16
const WIDEST = 0.4
const WIDE_WORTH: Record<string, number> = { on: 1, file: 1, cell: 0.8, word: 0.5, label: 0.3 }
/** Wide stacks, the biggest first, and what is in none of them. */
export function wide(units: Unit[], names: Names, known: Set<number>): { found: Cluster[]; rest: Unit[] } {
  const having = new Map<number, Unit[]>(), all = Math.log(Math.max(2, units.length))
  for (const u of units) for (const t of u.tags) if (!known.has(t) && WIDE_WORTH[kindOf(names.all[t])] && !dull.has(names.all[t])) {
    const list = having.get(t)
    if (list) list.push(u)
    else having.set(t, [u])
  }
  type Seed = { tag: number; units: Unit[]; worth: number; /** never more than this, as what others took is not new any more */ most: number }
  const seeds: Seed[] = [], lies = new Set<Unit>(), found: Seed[] = []
  for (const [tag, list] of having) if (list.length >= LEAST && list.length <= units.length * WIDEST) {
    const worth = WIDE_WORTH[kindOf(names.all[tag])] * (1 - Math.log(list.length) / all)
    seeds.push({ tag, units: list, worth, most: worth * list.length })
  }
  while (found.length < WIDE) {
    let best: Seed | undefined
    for (const s of seeds) {
      if (s.most <= (best?.most ?? 0)) continue
      const fresh = s.units.reduce((n, u) => (lies.has(u) ? n : n + 1), 0)
      s.most = fresh * 2 >= s.units.length && fresh >= LEAST ? fresh * s.worth : 0
      if (s.most > (best?.most ?? 0)) best = s
    }
    if (!best) break
    found.push(best)
    best.most = 0
    for (const u of best.units) lies.add(u)
  }
  return {
    found: found.sort((a, b) => b.units.length - a.units.length || a.tag - b.tag).map(({ tag, units }) => ({ tag: names.all[tag], units, common: [tag] })),
    rest: units.filter((u) => !lies.has(u)),
  }
}

/** The stacks among these, the biggest first, and what is in none of them. `known`: what they all have in common already. */
export function clusters(units: Unit[], names: Names, worth: Float64Array, known: Set<number>): { found: Cluster[]; rest: Unit[] } {
  const having = new Map<number, Unit[]>()
  for (const u of units) for (const t of u.tags) if (worth[t] > 0 && !known.has(t)) {
    const list = having.get(t)
    if (list) list.push(u)
    else having.set(t, [u])
  }
  const sums = new Int32Array(names.all.length)
  type Seed = { tag: number; units: Unit[]; common: number[]; all: number; rank: number }
  const seeds: Seed[] = []
  for (const [tag, list] of having) {
    if (list.length < LEAST || list.length > units.length * MOST || NO_START.includes(kindOf(names.all[tag]))) continue
    const seen: number[] = []
    for (const u of list) for (const t of u.tags) if (!sums[t]++) seen.push(t)
    let good = 0, all = 0
    const common = seen.filter((t) => {
      const share = sums[t] / list.length
      sums[t] = 0
      if (share < COMMON || !worth[t] || known.has(t)) return false
      good += share * worth[t]
      all += worth[t]
      return true
    })
    if (good >= GOOD) seeds.push({ tag, units: list, common, all, rank: good * Math.sqrt(list.length) })
  }
  seeds.sort((a, b) => b.rank - a.rank || a.tag - b.tag)

  const lies = new Map<Unit, Seed[]>(), taken: Seed[] = []
  for (const s of seeds) {
    let fresh = 0
    for (const u of s.units) if (!lies.has(u)) fresh++
    if (fresh * 2 < s.units.length) continue
    const common = new Set(s.common), all: Unit[] = [], mine = new Set(s.units)
    const much = (u: Unit) => u.tags.reduce((sum, t) => (common.has(t) ? sum + worth[t] : sum), 0) / s.all
    for (const u of mine) if (!lies.has(u) || much(u) >= FITS) all.push(u)
    // what is in common with half of all others brings nobody here
    if (s.common.length > 2) for (const t of s.common) {
      const others = having.get(t)!
      if (others.length > s.units.length * 5) continue
      for (const u of others) if (!mine.has(u) && !lies.has(u) && much(u) >= JOINS) {
        mine.add(u)
        all.push(u)
      }
    }
    if (all.length < LEAST) continue
    const seed = { ...s, units: all }
    taken.push(seed)
    for (const u of all) lies.set(u, [...(lies.get(u) ?? []), seed])
  }
  // one that lies in a bigger one almost whole is found again in there
  const found = taken.filter((s) => {
    const inside = new Map<Seed, number>()
    for (const u of s.units) for (const o of lies.get(u)!) inside.set(o, (inside.get(o) ?? 0) + 1)
    return ![...inside].some(([o, n]) => o !== s && o.units.length > s.units.length && n >= s.units.length * 0.8)
  })
  const kept = new Set(found.flatMap((s) => s.units))
  return {
    found: found.sort((a, b) => b.units.length - a.units.length || a.tag - b.tag).map(({ tag, units, common }) => ({ tag: names.all[tag], units, common: [...new Set([tag, ...common])] })),
    rest: units.filter((u) => !kept.has(u)),
  }
}
