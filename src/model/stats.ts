import type * as Y from 'yjs'
import { getRoots, KIND, type HistoryItem, type YProp } from './schema'
import { categoryOf, linkLabel as catLinkLabel, displayName, kindOf, liveCategories, liveLinks, liveThings, orgLinksOf, propsOf, propValue, resolveWho, val, whoName, type Link } from './ops'

/** Shortest path (as node ids) in an undirected graph given by adjacency, or null. */
export function shortestPath(adj: Map<string, Set<string>>, from: string, to: string): string[] | null {
  if (from === to) return [from]
  const prev = new Map<string, string>([[from, '']])
  let frontier = [from]
  while (frontier.length) {
    const next: string[] = []
    for (const n of frontier)
      for (const m of adj.get(n) ?? []) {
        if (prev.has(m)) continue
        prev.set(m, n)
        if (m === to) {
          const path = [to]
          let c = n
          while (c) {
            path.unshift(c)
            c = prev.get(c)!
          }
          return path
        }
        next.push(m)
      }
    frontier = next
  }
  return null
}

export function adjacency(pairs: { a: string; b: string }[]) {
  const adj = new Map<string, Set<string>>()
  for (const { a, b } of pairs) {
    if (!adj.has(a)) adj.set(a, new Set())
    if (!adj.has(b)) adj.set(b, new Set())
    adj.get(a)!.add(b)
    adj.get(b)!.add(a)
  }
  return adj
}

export type Stats = ReturnType<typeof computeStats>

const SEPARATION_EXACT = 1500
const SEPARATION_SAMPLE = 300

/**
 * Which people the statistics are about: everyone, or only those connected to one person or
 * organisation (focus), and only through some kinds of connection (cats, empty = every kind).
 * ids: the people; links: the connections that count (of those kinds, touching one of the people).
 */
export type StatsScope = { focus: string | null; cats: string[] }
export const ALL_SCOPE: StatsScope = { focus: null, cats: [] }

export function scopeOf(doc: Y.Doc, scope: StatsScope) {
  const { things } = getRoots(doc)
  const cats = new Set(scope.cats)
  const links = liveLinks(doc).filter((l) => !cats.size || cats.has(l.category))
  const persons = liveThings(doc, KIND.person)
  let ids: Set<string>
  if (scope.focus && things.has(scope.focus)) {
    ids = new Set()
    for (const l of links) {
      const other = l.from === scope.focus ? l.to : l.to === scope.focus ? l.from : null
      if (other && kindOf(things.get(other)) === KIND.person) ids.add(other)
    }
  } else if (cats.size) {
    const live = new Set(persons.map(([id]) => id))
    ids = new Set()
    for (const l of links) for (const id of [l.from, l.to]) if (live.has(id)) ids.add(id)
  } else ids = new Set(persons.map(([id]) => id))
  return { ids, links: links.filter((l) => ids.has(l.from) || ids.has(l.to)), all: !scope.focus && !cats.size }
}
export type Scoped = ReturnType<typeof scopeOf>

export function computeStats(doc: Y.Doc, scoped: Scoped = scopeOf(doc, ALL_SCOPE)) {
  const { things } = getRoots(doc)
  const persons = liveThings(doc, KIND.person).filter(([id]) => scoped.ids.has(id))
  const isOrg = (id: string) => kindOf(things.get(id)) === KIND.org
  const links = scoped.links
  // all organisations, or those the chosen people are connected to
  const orgs = scoped.all ? liveThings(doc, KIND.org) : [...new Set(links.flatMap((l) => [l.from, l.to]).filter(isOrg))]
  const personLinks = links.filter((l) => !isOrg(l.from) && !isOrg(l.to))
  const orgLinks = links.filter((l) => isOrg(l.from) || isOrg(l.to))

  // connections per category, and who has the most of each
  const categories = liveCategories(doc)
    .map((c) => {
      const ls = links.filter((l) => l.category === c.id)
      const per = new Map<string, number>()
      for (const l of ls) for (const id of [l.from, l.to]) if (!isOrg(id)) per.set(id, (per.get(id) ?? 0) + 1)
      const best = Math.max(0, ...per.values())
      const top = [...per.entries()].filter(([, n]) => n === best && best > 0).map(([id]) => ({ id, name: displayName(things.get(id)) }))
      return { ...c, count: ls.length, share: links.length ? ls.length / links.length : 0, top, topCount: best }
    })
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'de'))

  // degrees of separation between people (person ↔ person links only)
  const adj = adjacency(personLinks.filter((l) => scoped.ids.has(l.from) && scoped.ids.has(l.to)).map((l) => ({ a: l.from, b: l.to })))
  const ids = persons.map(([id]) => id)
  // exact up to SEPARATION_EXACT people (a search from every person); above that, from an evenly
  // spread sample of people, which estimates the average well and keeps the dialog fast
  const sampled = ids.length > SEPARATION_EXACT
  const starts = sampled ? ids.filter((_, i) => i % Math.ceil(ids.length / SEPARATION_SAMPLE) === 0) : ids
  const startSet = new Set(starts)
  let sum = 0, pairsReached = 0, max = 0, min = Infinity
  for (const start of starts) {
    const dist = new Map<string, number>([[start, 0]])
    let frontier = [start]
    while (frontier.length) {
      const next: string[] = []
      for (const n of frontier)
        for (const m of adj.get(n) ?? [])
          if (!dist.has(m)) {
            dist.set(m, dist.get(n)! + 1)
            next.push(m)
          }
      frontier = next
    }
    for (const [id, d] of dist)
      if (sampled ? id !== start && !(startSet.has(id) && id < start) : id > start) {
        sum += d
        pairsReached++
        max = Math.max(max, d)
        min = Math.min(min, d)
      }
  }
  const totalPairs = sampled ? (starts.length * (ids.length - 1)) - (starts.length * (starts.length - 1)) / 2 : (ids.length * (ids.length - 1)) / 2
  const separation = {
    min: pairsReached ? min : 0,
    max,
    avg: pairsReached ? sum / pairsReached : 0,
    reachedShare: totalPairs ? pairsReached / totalPairs : 0,
    isolated: ids.filter((id) => !adj.has(id)).length,
    /** true: min/max/avg come from a sample of people (big address books) */
    sampled,
  }

  // how much is known about people
  const has = (fn: (id: string, t: Y.Map<unknown>) => boolean) => {
    const n = persons.filter(([id, t]) => fn(id, t)).length
    return { n, share: persons.length ? n / persons.length : 0 }
  }
  const filled = (t: Y.Map<unknown>, key: string, label?: string) =>
    propsOf(t, key).some(([, p]) => propValue(p).trim() && (!label || String(p.get('label') ?? '').toLowerCase() === label))
  const coverage = [
    { label: 'Vorname', ...has((_, t) => !!val(t, 'givenName')) },
    { label: 'Nachname', ...has((_, t) => !!val(t, 'familyName')) },
    { label: 'Spitzname', ...has((_, t) => !!val(t, 'nickname')) },
    { label: 'Organisation / Arbeit', ...has((id, t) => orgLinksOf(doc, id).length > 0 || !!val(t, 'org')) },
    { label: 'Wohnort / Adresse', ...has((_, t) => !!val(t, 'adr')) },
    { label: 'Online-Profil', ...has((_, t) => filled(t, 'social')) },
    { label: 'Telefon', ...has((_, t) => filled(t, 'tel')) },
    { label: 'E-Mail', ...has((_, t) => filled(t, 'email')) },
    { label: 'Geburtstag', ...has((_, t) => filled(t, 'date', 'geburtstag')) },
    { label: 'Foto', ...has((_, t) => !!t.get('photo')) },
    { label: 'Notiz', ...has((_, t) => filled(t, 'note')) },
  ]

  // contributions: every creation, every saved version of a field and every deletion counts once
  const contrib = new Map<string, number>()
  const add = (who: unknown) => {
    if (typeof who !== 'string' || !who || who === 'system') return
    const id = resolveWho(doc, who) // former names and merged people count for the same person
    contrib.set(id, (contrib.get(id) ?? 0) + 1)
  }
  for (const [id, t] of things) {
    // everything when nothing is chosen; else the people and their connections
    if (!scoped.all && !scoped.ids.has(id) && !(kindOf(t) === KIND.link && (scoped.ids.has(val(t, 'from')) || scoped.ids.has(val(t, 'to'))))) continue
    add(t.get('createdBy'))
    if (t.get('deletedAt')) add(t.get('deletedBy'))
    for (const [, p] of ((t.get('props') as Y.Map<YProp> | undefined)?.entries() ?? []) as Iterable<[string, YProp]>) {
      const history = (p.get('history') as Y.Array<HistoryItem> | undefined)?.toArray() ?? []
      for (const h of history) add(h.by)
      add(p.get('updatedBy'))
      if (p.get('deletedAt')) add(p.get('deletedBy'))
    }
  }
  const contribTotal = [...contrib.values()].reduce((a, b) => a + b, 0)
  const contributors = [...contrib.entries()]
    .map(([id, n]) => ({ id: things.has(id) ? id : '', name: whoName(doc, id), n, share: contribTotal ? n / contribTotal : 0 }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'de'))

  return {
    persons: persons.length,
    orgs: orgs.length,
    links: links.length,
    personLinks: personLinks.length,
    orgLinks: orgLinks.length,
    categories,
    separation,
    coverage,
    contributors,
    contribTotal,
  }
}

export const linkLabel = (doc: Y.Doc, l: Link) => catLinkLabel(categoryOf(doc, l.category), l).text
