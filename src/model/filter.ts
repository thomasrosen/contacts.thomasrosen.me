import { seenText } from './photoLook'
import { tr } from '../i18n'
import type * as Y from 'yjs'
import type { MainView } from '@/context'
import { areaText, inArea, parseArea } from './area'
import { getRoots, KIND, type YThing } from './schema'
import { displayName, getThing, isDeleted, kindOf, linksOf, liveLinks, liveThings, nickOf, propsOf, propValue, type Link } from './ops'
import { eventPeople, eventPlace, monthOf, wordSearch, type EventInfo } from './events'
import { usualName } from './identities'
import { familyMembers } from './kinship'
import { peoplePlaces, placeOf } from './geoPeople'
import { addressesAt, categoriesOf, linkedPlace, placeInfo, whereIs } from './places'

/**
 * One thing the search narrows everything down to; shown as a chip in the search field.
 * thing: a person, organisation, place or event. family: a person's relatives and the person.
 * links: everyone connected with them. kind: only people, only organisations. orgCategory:
 * organisations of a category. text: whatever contains these words. area: whatever is in a circle
 * on the map (area.ts). seen: photos with this on them (photoLook.ts); other views leave it out.
 */
/** As a kind: photos that show no person and no organisation. */
export const LOOSE = 'loose'
export type TokenKind = 'thing' | 'family' | 'links' | 'kind' | 'orgCategory' | 'text' | 'seen' | 'area'
/** `as`: only photos of a person in this identity (identities.ts), '' for none. */
export type Token = { k: TokenKind; id: string; as?: string; role?: MediaRole }
/** Of photos and files: only those somebody is on, or only those they made; without: both. Other views leave it out. */
export type MediaRole = 'on' | 'made'
export const sameToken = (a: Token, b: Token) => a.k === b.k && a.id === b.id && a.as === b.as && a.role === b.role
export const addToken = (f: Filter, t: Token): Filter => ({ ...f, query: '', tokens: [...f.tokens.filter((x) => !sameToken(x, t) && !(t.k === 'area' && x.k === 'area')), t] })
export const dropToken = (f: Filter, t: Token): Filter => ({ ...f, tokens: f.tokens.filter((x) => !sameToken(x, t)) })

/** Order of the list: what one has most to do with, first name, last name, recently changed, recently added. */
export type Sort = 'relevant' | 'name' | 'familyName' | 'updated' | 'created'
export type Filter = { query: string; categories: string[]; coreOnly: boolean; showOrgs: boolean; sort: Sort; tokens: Token[] }
export const EMPTY_FILTER: Filter = { query: '', categories: [], coreOnly: false, showOrgs: false, sort: 'name', tokens: [] }
export const filterActive = (f: Filter) => !!f.categories.length || f.coreOnly || !!f.tokens.length

/** What a view can be narrowed down by, besides the search and what it has of its own. */
export type ViewFilter = 'person' | 'org' | 'core' | 'links' | 'trash' | 'sort'
export const VIEW_FILTERS: Record<MainView | 'list', ViewFilter[]> = {
  list: ['person', 'org', 'core', 'links', 'trash', 'sort'],
  contacts: ['person', 'org', 'core', 'links', 'trash', 'sort'],
  graph: ['person', 'org', 'core', 'links'],
  // people and organisations have switches of their own there
  map: ['core', 'links'],
  photos: ['person', 'org', 'core', 'trash'],
  documents: ['person', 'org', 'core', 'trash'],
  events: [],
  tree: ['core'],
  orgs: ['core'],
  stats: ['core', 'links'],
  facts: [],
  topics: [],
}

const NAME_KEYS = ['givenName', 'familyName', 'additionalName', 'nickname', 'name']
/** Kinds that appear in the list and as graph nodes. */
export const NODE_KINDS: string[] = [KIND.person, KIND.org]

/** Search only looks at names (display name, first/last/middle names, nicknames, org names). */
export function matchesName(t: YThing, query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  if (displayName(t).toLowerCase().includes(q)) return true
  return propsOf(t).some(([, p]) => NAME_KEYS.includes(p.get('key') as string) && propValue(p).toLowerCase().includes(q))
}

export const filteredLinks = (doc: Y.Doc, filter: Filter): Link[] =>
  liveLinks(doc).filter((l) => !filter.categories.length || filter.categories.includes(l.category))

const ids = (f: Filter, k: TokenKind) => f.tokens.filter((t) => t.k === k).map((t) => t.id)
export const areasOf = (f: Filter) => ids(f, 'area').map(parseArea)

/** The people and organisations one token of the search is about. */
export function aboutToken(doc: Y.Doc, { k, id }: Token): string[] {
  if (k === 'family') return [id, ...familyMembers(doc, id)]
  if (k === 'links') return [id, ...linksOf(doc, id).map((l) => (l.from === id ? l.to : l.from))]
  if (k !== 'thing') return []
  const t = getThing(doc, id)
  if (kindOf(t) === KIND.place) return addressesAt(doc, placeInfo(doc, id, t)).map((e) => e.id)
  if (kindOf(t) === KIND.event) return (['host', 'guest'] as const).flatMap((role) => eventPeople(doc, t!, role).map((p) => p.id))
  return [id]
}
/** Everyone the search is narrowed down to; null: nobody in particular. */
function chosenPeople(doc: Y.Doc, f: Filter): Set<string> | null {
  const about = f.tokens.filter((t) => t.k === 'thing' || t.k === 'family' || t.k === 'links')
  return about.length ? new Set(about.flatMap((t) => aboutToken(doc, t))) : null
}

/** Whether a person or organisation has every word: in the name, the place, the note, or what connects them. */
const textOf = (doc: Y.Doc, t: YThing) => [
  displayName(t),
  ...propsOf(t).flatMap(([, p]) => (NAME_KEYS.includes(p.get('key') as string) || ['note', 'email', 'tel', 'social', 'adr'].includes(p.get('key') as string) ? [propValue(p), String(p.get('locality') ?? ''), String(p.get('country') ?? '')] : [])),
  ...(kindOf(t) === KIND.org ? categoriesOf(doc, t).map((c) => c.label) : []),
]

/**
 * Ids of people/organisations matching the filter. What is being typed (`query`) only narrows the
 * list right away; everything else holds in every view.
 * - trash: deleted ones instead of live ones
 * - graph: organisations only when "showOrgs" is on or they are asked for
 */
export function filteredIds(doc: Y.Doc, filter: Filter, opts: { trash?: boolean; graph?: boolean; map?: boolean } = {}): string[] {
  const { things, core } = getRoots(doc)
  let withCategory: Set<string> | null = null
  if (filter.categories.length && !opts.trash) {
    withCategory = new Set()
    for (const l of filteredLinks(doc, filter)) {
      withCategory.add(l.from)
      withCategory.add(l.to)
    }
  }
  const people = opts.trash ? null : chosenPeople(doc, filter)
  const kinds = ids(filter, 'kind').filter((k) => k !== LOOSE), orgCategories = ids(filter, 'orgCategory'), texts = ids(filter, 'text').map(wordSearch)
  const orgs = !opts.graph || filter.showOrgs || kinds.includes(KIND.org) || !!orgCategories.length
  const asked = new Set(ids(filter, 'thing'))
  const areas = areasOf(filter)
  let there: Set<string> | null = null
  if (areas.length && !opts.trash) {
    const { places, spots } = peoplePlaces(doc, liveThings(doc).filter(([, t]) => NODE_KINDS.includes(kindOf(t))).map(([id]) => id))
    there = new Set([...places, ...spots.map((s) => ({ at: s.at, ids: [s.id] }))].filter((p) => areas.every((a) => inArea(a, p.at))).flatMap((p) => p.ids))
  }
  const out: string[] = []
  for (const [id, t] of things) {
    const kind = kindOf(t)
    if (!NODE_KINDS.includes(kind)) continue
    if (opts.trash ? !t.get('deletedAt') : isDeleted(t)) continue
    if (kind === KIND.org && (filter.coreOnly || (!orgs && !asked.has(id)))) continue
    if (kind === KIND.person && filter.coreOnly && !core.has(id)) continue
    if (withCategory && !withCategory.has(id)) continue
    if (people && !people.has(id)) continue
    if (there && !there.has(id)) continue
    if (kinds.length && !kinds.includes(kind)) continue
    if (orgCategories.length && !(kind === KIND.org && categoriesOf(doc, t).some((c) => orgCategories.includes(c.id)))) continue
    if (texts.length && !texts.every((has) => has(textOf(doc, t)))) continue
    if (!opts.graph && !opts.map && !matchesName(t, filter.query)) continue
    out.push(id)
  }
  return out
}

/** Events the filter leaves: with everyone and at every place that was chosen. */
export function filteredEvents(doc: Y.Doc, filter: Filter, events: EventInfo[]): EventInfo[] {
  const about = filter.tokens.filter((t) => t.k === 'thing' || t.k === 'family' || t.k === 'links')
  const texts = ids(filter, 'text').map(wordSearch), orgCategories = ids(filter, 'orgCategory'), areas = areasOf(filter)
  if (!about.length && !texts.length && !orgCategories.length && !areas.length) return events
  const groups = about.map((t) => ({ id: t.id, people: kindOf(getThing(doc, t.id)) === KIND.place ? null : new Set(aboutToken(doc, t)) }))
  return events.filter((e) => {
    const who = (['host', 'guest'] as const).flatMap((role) => eventPeople(doc, e.t, role).map((p) => p.id))
    if (orgCategories.length && !who.some((id) => categoriesOf(doc, getThing(doc, id)).some((c) => orgCategories.includes(c.id)))) return false
    if (areas.length && !propsOf(e.t, 'adr').some(([, p]) => {
      const { geo, parts } = whereIs(doc, p), at = geo ?? placeOf(parts)?.entry.center
      return !!at && areas.every((a) => inArea(a, at))
    })) return false
    if (!groups.every((g) => g.id === e.id || (g.people ? who.some((id) => g.people!.has(id)) : propsOf(e.t, 'adr').some(([, p]) => linkedPlace(doc, p)?.id === g.id)))) return false
    const text = [e.title, monthOf(e), eventPlace(e.t), ...who.map((id) => displayName(getThing(doc, id))), ...propsOf(e.t, 'note').map(([, p]) => propValue(p))]
    return texts.every((has) => has(text))
  })
}

/** What a chip says. */
export function tokenLabel(doc: Y.Doc, { k, id, as, role }: Token): string {
  if (k === 'text') return `„${id}“`
  if (k === 'seen') return seenText(id)
  if (k === 'area') return areaText(id)
  if (k === 'kind') return id === LOOSE ? tr('filter.unassigned') : id === KIND.org ? tr('common.orgs') : tr('common.persons')
  const name = displayName(getThing(doc, id))
  if (role) return role === 'on' ? tr('filter.with', { name }) : tr('filter.made-by', { name })
  return k === 'family' ? tr('filter.family-of', { name }) : k === 'links' ? tr('filter.connections-of', { name }) : as === undefined ? name : `${name} · ${nickOf(doc, id, as)?.name ?? usualName(doc, id)}`
}
