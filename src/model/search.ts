import type * as Y from 'yjs'
import { eventOf, type EventInfo } from './events'
import type { Token } from './token'
import type { FactPlace } from './factPlaces'
import type { Fact } from './facts'
import { isDocument, type Media } from './media'
import { labelCounts } from './mediaLabels'
import { collator, displayName, getThing, liveCategories, val, type CategoryInfo } from './ops'
import { parseColor } from './photoColors'
import { livePlaces, orgCategories, orgsByCategory, peopleByCategory, placesByCategory, tasksByCategory, type PlaceInfo } from './places'
import { KIND } from './schema'
import { either, LEAST, type Day, type Files, type Node } from './searchIndex'
import { all, any, isLeaf, isWord, partsOf, printQuery, readFormal, SEARCH_KINDS, type Leaf, type Query, type SearchKind } from './searchLanguage'
import { indexNow, labelsLike, onDevice, understand } from './searchMatch'
import type { Understood } from './searchRules'
import { runSearch, sorted, sortOf, together, type Hit } from './searchRun'
import { KIND_NAMES } from './searchSays'
import { awaits, waysToSay } from './searchWords'
import { ORDER } from '../i18n'
import { fold } from './text'
import { textsOf } from './words'

/*
 * The one search of the app: what is typed is understood (searchRules.ts) and looked for in everything
 * there is, grouped by what it is, the group with the best find first. Each find can be opened, or
 * becomes a filter for all views (filter.ts).
 */

export type Group = 'people' | 'orgs' | 'places' | 'events' | 'tasks' | 'days' | 'topics' | 'facts' | 'photos' | 'documents'
export const GROUPS: Group[] = ['people', 'orgs', 'places', 'photos', 'documents', 'events', 'tasks', 'facts', 'topics', 'days']
export type Found = {
  /** what the rules made of it */
  read: Understood
  /** what the search can be narrowed down to */
  filters: ({ token: Token } | { category: CategoryInfo })[]
  people: string[]
  orgs: string[]
  places: PlaceInfo[]
  /** towns, streets and countries that only stand in addresses */
  areas: FactPlace[]
  events: EventInfo[]
  tasks: string[]
  days: (Day & { id: string })[]
  topics: string[]
  facts: Fact[]
  photos: Media[]
  documents: Media[]
  /** the groups that have something, the best first */
  order: Group[]
  /** how well the best one fits, 0 to 1 */
  best: number
  /** how many there are of each, also those that are not listed */
  count: Record<Group, number>
}

const groupOf = (n: Node): Group | null => {
  if (n.media) return n.media.deletedAt || n.media.props.comment ? null : isDocument(n.media) ? 'documents' : 'photos'
  return ({ person: 'people', org: 'orgs', place: 'places', event: 'events', task: 'tasks', day: 'days', topic: 'topics', fact: 'facts' } as Record<string, Group>)[n.kind]
}
/** What the open view shows stands higher; anything that fits clearly better still comes before it. */
const HERE = 0.3
export type SearchOptions = {
  /** how many of each */
  max?: number
  /** a group that is wanted as a whole */
  whole?: Group
  /** what the search is narrowed down to already */
  also?: Query | null
  /** the groups the open view is about */
  here?: Group[]
  /** the search as the AI understood it */
  ai?: Query | null
  /** the library, where it is not that of this device */
  files?: Files
  relevant?: (id: string) => number
}

/** What fits, the best first, everything together. */
export function findAll(doc: Y.Doc, query: string, { here = [], ai, also, files, relevant }: SearchOptions = {}) {
  const ix = indexNow(doc, files), read = understand(doc, query, ix), o = onDevice()
  const both = (q: Query | null | undefined) => (q && also ? all([also, q]) : (q ?? also)), q = both(read.q)
  let hits: Hit[] = q ? runSearch(doc, ix, q, { ...o, phrase: read.plain }) : []
  if (ai) hits = together(hits, runSearch(doc, ix, both(ai)!, o))
  if (here.length) hits = hits.map((h) => (here.includes(groupOf(ix.nodes[h.i])!) ? { i: h.i, s: either(h.s, HERE) } : h))
  return { ix, read, hits: sorted(ix, hits.filter((h) => h.s >= LEAST * 0.5), (read.q && sortOf(read.q)) || (ai ? sortOf(ai) : undefined), relevant) }
}

export function searchAll(doc: Y.Doc, query: string, options: SearchOptions | number = {}): Found {
  const o = typeof options === 'number' ? { max: options } : options, max = o.max ?? 5
  const { ix, read, hits } = findAll(doc, query, o)
  const out: Found = { read, filters: [], people: [], orgs: [], places: [], areas: [], events: [], tasks: [], days: [], topics: [], facts: [], photos: [], documents: [], order: [], best: 0, count: Object.fromEntries(GROUPS.map((g) => [g, 0])) as Record<Group, number> }
  const best = new Map<Group, number>(), places = new Map(livePlaces(doc).map((p) => [p.id, p]))
  for (const { i, s } of hits) {
    const n = ix.nodes[i], g = groupOf(n)
    if (!g) continue
    // a town many live in only says something when it is looked for itself
    if (n.area && s < 0.4) continue
    best.set(g, Math.max(best.get(g) ?? 0, s))
    if (++out.count[g] > (g === o.whole ? 500 : g === 'photos' ? Math.max(16, max) : max)) continue
    if (n.media) out[g as 'photos' | 'documents'].push(n.media)
    else if (n.fact) out.facts.push(n.fact)
    else if (n.day) out.days.push({ ...n.day, id: n.id })
    else if (n.area) out.areas.push(n.area)
    else if (g === 'places') out.places.push(places.get(n.id)!)
    else if (g === 'events') out.events.push(eventOf(n.id, n.t!))
    else out[g as 'people' | 'orgs' | 'tasks' | 'topics'].push(n.id)
  }
  out.order = [...best].sort((a, b) => Math.round(b[1] * 20) - Math.round(a[1] * 20) || GROUPS.indexOf(a[0]) - GROUPS.indexOf(b[0])).map(([g]) => g)
  out.best = Math.max(0, ...best.values())
  out.filters = suggested(doc, query, read, out, o.files)
  return out
}

/** Kinds that begin like what was typed, in the language of the app. */
export const kindsLike = (q: string): SearchKind[] => (q.length < 2 ? [] : SEARCH_KINDS.filter((k) => fold(KIND_NAMES[k]).startsWith(q) || waysToSay(`kind-${k}`, ORDER[0]).some((x) => fold(x).startsWith(q))))

function suggested(doc: Y.Doc, query: string, read: Understood, { people, orgs, order }: Found, files?: Files): Found['filters'] {
  const q = fold(query.trim()), out: Found['filters'] = []
  // it is a sentence already
  if (!q || read.parts.length) return out
  for (const kind of kindsLike(q)) out.push({ token: tokenFor(doc, { key: 'kind', values: [kind] }) })
  const color = parseColor(q)
  if (color) out.push({ token: { k: 'color', id: color } })
  const ofOrgs = orgsByCategory(doc), ofPeople = peopleByCategory(doc), ofPlaces = placesByCategory(doc), ofTasks = tasksByCategory(doc), ofMedia = labelCounts(doc, (files ? files.list : indexNow(doc).files).filter((m) => !m.deletedAt))
  for (const c of labelsLike(doc, q)) if (ofOrgs.has(c.id) || ofPeople.has(c.id) || ofPlaces.has(c.id) || ofTasks.has(c.id) || ofMedia.has(c.id)) out.push({ token: { k: 'orgCategory', id: c.id } })
  for (const c of liveCategories(doc)) if ([c.label, c.labelPast, ...Object.values({ ...textsOf(doc, c.name), ...textsOf(doc, c.namePast) })].some((x) => fold(x).includes(q))) out.push({ category: c })
  // about whoever is meant most likely
  const [who] = order[0] === 'people' ? people : order[0] === 'orgs' ? orgs : []
  if (who) for (const t of [{ k: 'thing' }, { k: 'thing', role: 'on' }, { k: 'thing', role: 'made' }, ...(order[0] === 'people' ? [{ k: 'family' }] : []), { k: 'links' }] as Omit<Token, 'id'>[]) out.push({ token: { ...t, id: who } })
  return out.slice(0, 9)
}

// ---------------------------------------------------------------- as chips

/** A condition as a filter: the same as the menu makes, where there is one. */
export function tokenFor(doc: Y.Doc, q: Query): Token {
  if (isLeaf(q) && q.values.length === 1) {
    const [v] = q.values
    if (q.key === 'kind' && (v === KIND.person || v === KIND.org)) return { k: 'kind', id: v }
    if (q.key === 'is' && v === 'unassigned') return { k: 'kind', id: 'loose' }
    if (q.key === 'color') return { k: 'color', id: v }
    if (q.key === 'label') {
      const found = labelsLike(doc, fold(v)), exact = found.filter((c) => Object.values(textsOf(doc, c.name)).some((x) => fold(x) === fold(v)))
      if (exact.length === 1) return { k: 'orgCategory', id: exact[0].id }
    }
  }
  return { k: 'query', id: printQuery(q) }
}
export type Committed = { tokens: Token[]; sort?: string; trash: boolean; core: boolean; /** kinds that are asked for, for the view that shows them */ kinds: SearchKind[] }
/** What was typed, piece by piece as filters: what belongs together stays together. */
export function asTokens(doc: Y.Doc, q: Query | null, plain: string): Committed {
  const out: Committed = { tokens: [], trash: false, core: false, kinds: [] }, words: string[] = []
  for (const x of q ? partsOf(q) : []) {
    if ('word' in x && !x.exact) {
      words.push(x.word)
      continue
    }
    const { key, values } = (isLeaf(x) ? x : { key: '', values: [] }) as Leaf
    if (key === 'sort') out.sort = values[0]
    else if (key === 'is' && values[0] === 'trash') out.trash = true
    else if (key === 'is' && values[0] === 'core') out.core = true
    else {
      if (key === 'kind') out.kinds = values as SearchKind[]
      out.tokens.push(tokenFor(doc, x))
    }
  }
  if (words.length) out.tokens.push({ k: 'text', id: plain && fold(plain).split(/\s+/).length >= words.length && !out.tokens.length ? plain : words.join(' ') })
  return out
}

/** The chips of the search as one condition: what they ask for in every view; null: nothing. */
export function askedBy(doc: Y.Doc, tokens: Token[]): Query | null {
  const name = (id: string) => displayName(getThing(doc, id))
  const parts = tokens.flatMap(({ k, id, role }): Query[] => {
    if (k === 'text') return id.split(/\s+/).filter(Boolean).map((word) => ({ word }))
    if (k === 'query') return [readFormal(id) ?? { word: id }]
    if (k === 'kind') return [id === 'loose' ? { key: 'is', values: ['unassigned'] } : { key: 'kind', values: [id] }]
    if (k === 'color') return [{ key: 'color', values: [id] }]
    if (k === 'orgCategory') return [{ key: 'label', values: [orgCategories(doc).find((c) => c.id === id)?.label ?? id] }]
    if (k === 'family' || k === 'links') return [{ key: k, values: [name(id)] }]
    if (k === 'thing') return [role && role !== 'at' ? { key: role === 'on' ? 'with' : 'made', values: [name(id)] } : any([{ key: 'only', values: [name(id)] }, { key: 'about', values: [name(id)] }])]
    return []
  })
  return parts.length ? all(parts) : null
}
/** The words in it, to show where they stand. */
export const wordsIn = (q: Query | null): string => (q ? partsOf(q).flatMap((x) => (isWord(x) ? [x.word] : [])).join(' ') : '')

/** Names that can go on from what is typed: "Fotos mit An" → "Anna Becker". */
export function completions(doc: Y.Doc, text: string, max = 4): string[] {
  const [, before, last] = /^(.*\s)?(\p{L}+)$/su.exec(text) ?? []
  const slot = last && before ? awaits(before) : ''
  if (!slot) return []
  const ix = indexNow(doc), q = fold(last)
  return [...new Set(ix.nodes.flatMap((n) => {
    if (slot === 'where' ? n.kind !== 'place' : n.kind !== 'person' && n.kind !== 'org') return []
    const name = n.area?.name ?? (n.kind === 'person' ? [val(n.t, 'givenName'), val(n.t, 'familyName')].filter(Boolean).join(' ') : (n.t && (val(n.t, 'name') || val(n.t, 'title'))) || '')
    return name && fold(name).startsWith(q) && fold(name) !== q ? [name] : []
  }))].sort(collator.compare).slice(0, max).map((name) => before + name)
}
