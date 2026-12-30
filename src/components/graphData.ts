import type * as Y from 'yjs'
import { categoryWeight, traitAnchors, ALL_TRAITS, graphAnchors } from '@/model/graphAnchors'
import { areasAsked, filteredIds, filteredLinks, type Filter } from '@/model/filter'
import type { CatMode, Grouping, GraphView } from './graphView'
import { areasOf, areasOfName, categoryOf, currentPhoto, dirRelative, initials, displayName, linkEnded, personSubInfo, pairKey, type Link } from '@/model/ops'
import { orgMark } from '@/model/places'
import { getRoots, type Direction } from '@/model/schema'

/** Merge links of one pair per category; direction becomes 'both' if both ways exist. */
function linesFor(cat: (id: string) => ReturnType<typeof categoryOf>, a: string, links: Link[], mode: (cat: string) => CatMode): Line[] {
  const by = new Map<string, Link[]>()
  for (const l of links) by.set(l.category, [...(by.get(l.category) ?? []), l])
  return [...by.entries()].map(([category, ls]) => {
    const c = cat(category)
    const dirs = new Set(ls.map((l) => dirRelative(l, a)))
    const dir: Direction = dirs.has('both') || (dirs.has('ab') && dirs.has('ba')) ? 'both' : dirs.has('ab') ? 'ab' : 'ba'
    const past = ls.every(linkEnded)
    return { category, color: mode(category) === 'prominent' ? c.color : c.muted, label: (past && c.labelPast) || c.label, dir: c.directed ? dir : null, past }
  })
}
/** One drawn line per category between two nodes (direction relative to a → b). */
/** dir null: an undirected category (no arrows); past: every connection of it here has ended (dashed) */
type Line = { category: string; color: string; label: string; dir: Direction | null; past: boolean }
type Pair = { a: string; b: string; links: Link[] }

/** What is shown: who, their connections, and what the layout needs to know about them. */
export function graphData(doc: Y.Doc, filter: Filter, gv: GraphView, /** the areas of whoever looks, if they get frames */ mine: string[] = []) {
  const { things, core } = getRoots(doc)
  // frames of areas: who stands in which, and nobody who is only in areas that are switched off
  // the search asks for areas: only these have frames, and who has anything in them stands there
  const asked = mine.length ? areasAsked(doc, filter).filter((a) => mine.includes(a)) : []
  const shown = asked.length ? asked : mine.filter((a) => !(gv.areasOff ?? []).includes(a)), areas = new Map<string, string[]>()
  const nodeIds = filteredIds(doc, filter, { graph: true }).filter((id) => {
    if (!mine.length) return true
    const t = things.get(id)!, all = areasOfName(t), byName = all.filter((a) => shown.includes(a))
    const there = byName.length || !asked.length ? byName : areasOf(t).filter((a) => shown.includes(a))
    areas.set(id, there)
    return there.length > 0 || !all.some((a) => mine.includes(a))
  })
  const visible = new Set(nodeIds)
  const pairs = new Map<string, Pair>()
  for (const l of filteredLinks(doc, filter)) {
    if (!visible.has(l.from) || !visible.has(l.to) || (gv.cats[l.category] ?? 'prominent') === 'hidden') continue
    const key = pairKey(l.from, l.to)
    const [a, b] = key.split('|')
    const p = pairs.get(key) ?? { a, b, links: [] }
    p.links.push(l)
    pairs.set(key, p)
  }
  const cats = new Map<string, ReturnType<typeof categoryOf>>()
  const cat = (id: string) => {
    let c = cats.get(id)
    if (!c) cats.set(id, (c = categoryOf(doc, id)))
    return c
  }
  const lineMap = new Map([...pairs.entries()].map(([key, p]) => [key, linesFor(cat, p.a, p.links, (c) => gv.cats[c] ?? 'prominent')]))
  const degree = new Map<string, number>()
  for (const p of pairs.values()) for (const id of [p.a, p.b]) degree.set(id, (degree.get(id) ?? 0) + 1)
  // names, hints, initials and photos are computed lazily, only for nodes that get drawn with them
  const lazy = <T>(f: (id: string) => T) => {
    const cache = new Map<string, T>()
    return (id: string) => {
      if (!cache.has(id)) cache.set(id, f(id))
      return cache.get(id)!
    }
  }
  const label = {
    name: lazy((id) => displayName(things.get(id))),
    hint: lazy((id) => personSubInfo(doc, id, things.get(id), 'short')),
    mark: lazy((id) => orgMark(things.get(id))),
    initials: lazy((id) => initials(things.get(id))),
    photo: lazy((id) => currentPhoto(things.get(id))),
  }
  // layout input: connection weights by category, shared traits (anchors), sizes of the names
  const weightOf = (p: Pair) => [...new Set(p.links.map((l) => l.category))].reduce((s, c) => s + categoryWeight(c), 0)
  const mode: Grouping = gv.grouping ?? 'links'
  const off = new Set(gv.traitsOff ?? [])
  const anchors = mode === 'traits' ? traitAnchors(doc, visible, ALL_TRAITS.filter((t) => !off.has(t))) : graphAnchors(doc, visible)
  const signature =
    mode + '|' +
    nodeIds.map((id) => id + (core.has(id) ? '*' : '') + ':' + label.name(id) + ':' + label.hint(id)).join(',') +
    '|' + [...pairs.entries()].map(([key, p]) => key + ':' + weightOf(p)).join(',') +
    '|' + anchors.map((a) => a.id + ':' + a.members.join(',')).join(';') +
    '|' + shown.join(',') + '|' + (mine.length ? nodeIds.map((id) => areas.get(id)!.join('+')).join(',') : '')
  return { nodeIds, visible, pairs, lineMap, degree, signature, label, anchors, weightOf, mode, frames: mine.length ? { shown, of: nodeIds.map((id) => areas.get(id) ?? []) } : undefined }
}
export type GraphData = ReturnType<typeof graphData>
