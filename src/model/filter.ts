import { tr } from '../i18n'
import type * as Y from 'yjs'
import type { MainView } from '@/context'
import { areaText, inArea, parseArea } from './area'
import { areasCalled } from './areaNames'
import { isLeaf, partsOf, readFormal } from './searchLanguage'
import { getRoots, KIND, type YThing } from './schema'
import { displayName, getThing, isDeleted, isLive, kindOf, linksOf, liveLinks, liveThings, nickOf, propsOf, propValue, type Link } from './ops'
import { eventPeople, wordSearch, type EventInfo } from './events'
import { usualName } from './identities'
import type { Scoped } from './stats'
import { eventsOfTask, responsibleFor, tasksAbove, type TaskInfo } from './tasks'
import type { Token, TokenKind } from './token'
import { familyMembers } from './kinship'
import { peoplePlaces, placeOf } from './geoPeople'
import { matching, understand } from './searchMatch'
import { describe } from './searchSays'
import { pileLabel } from './pileNames'
import { addressesAt, categoriesOf, linkedPlace, orgCategories, placeInfo, whereIs } from './places'

/** As a kind: photos that show no person and no organisation. */
export const LOOSE = 'loose'
export type { MediaRole, Token, TokenKind } from './token'
export const sameToken = (a: Token, b: Token) => a.k === b.k && a.id === b.id && a.as === b.as && a.role === b.role
/** A picture that is looked for; there is only one at a time. */
const isPictureToken = (t: Token) => t.k === 'like' || t.k === 'stack'
export const addToken = (f: Filter, t: Token): Filter => ({ ...f, query: '', tokens: [...f.tokens.filter((x) => !sameToken(x, t) && !(t.k === 'area' && x.k === 'area')), t] })
/** With the picture go its hints. */
export const dropToken = (f: Filter, t: Token): Filter => ({ ...f, tokens: f.tokens.filter((x) => !sameToken(x, t) && !(isPictureToken(t) && x.k === 'hint')) })
/** Looks for photos like a picture (`lookFor`, likeThis.ts) instead of the one before. */
export const withPicture = (f: Filter, picture: Token[]): Filter => ({ ...f, tokens: [...picture, ...f.tokens.filter((t) => !isPictureToken(t) && t.k !== 'hint')] })
/** A file that is only looked at here has such an id. */
export const FILE = 'file:'
/** The picture and its hints, and an open stack, which only photos are looked for with. */
export const isAbout = (t: Token) => isPictureToken(t) || t.k === 'hint' || t.k === 'pile'
/** Without what is only known while the app is open. */
export const withoutFiles = (f: Filter): Filter => (f.tokens.some((t) => t.id.startsWith(FILE)) ? { ...f, tokens: f.tokens.filter((t) => !isPictureToken(t) && t.k !== 'hint') } : f)
/** The stack of the gallery that is open; '': the whole gallery. */
export const pileIn = (f: Filter) => f.tokens.find((t) => t.k === 'pile')?.id ?? ''
/** Opens a stack in the one that is open; whatever else is looked for stays. */
export const inPile = (f: Filter, id: string): Filter => ({ ...f, tokens: [...f.tokens.filter((t) => t.k !== 'pile'), { k: 'pile', id }] })
export const pictureIn = (f: Filter) => f.tokens.find(isPictureToken)

/** Order of the list: what one has most to do with, first name, last name, recently changed, recently added. */
export type Filter = { query: string; categories: string[]; coreOnly: boolean; showOrgs: boolean; tokens: Token[] }
export const EMPTY_FILTER: Filter = { query: '', categories: [], coreOnly: false, showOrgs: false, tokens: [] }
export const filterActive = (f: Filter) => !!f.categories.length || f.coreOnly || !!f.tokens.length

/** What a view can be narrowed down by, besides the search and what it has of its own. */
export type ViewFilter = 'person' | 'org' | 'core' | 'links' | 'trash'
export const VIEW_FILTERS: Record<MainView, ViewFilter[]> = {
  contacts: ['person', 'org', 'core', 'links', 'trash'],
  files: ['person', 'org', 'core', 'trash'],
  graph: ['person', 'org', 'core', 'links'],
  // people and organisations have switches of their own there
  map: ['core', 'links'],
  photos: ['person', 'org', 'core', 'trash'],
  recipes: ['person', 'org', 'core', 'trash'],
  notes: ['person', 'org', 'core', 'trash'],
  events: [],
  tree: ['core'],
  orgs: ['core'],
  stats: ['core', 'links'],
  facts: ['core'],
  topics: [],
  tasks: [],
  money: [],
  search: ['person', 'org'],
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

export const filteredLinks = (doc: Y.Doc, filter: Filter, shells = false): Link[] =>
  liveLinks(doc, shells).filter((l) => !filter.categories.length || filter.categories.includes(l.category))

const ids = (f: Filter, k: TokenKind) => f.tokens.filter((t) => t.k === k).map((t) => t.id)
/** The chosen labels people and organisations can have; those for photos only narrow down photos. */
const labelIds = (doc: Y.Doc, f: Filter) => {
  const chosen = ids(f, 'orgCategory')
  return chosen.length ? chosen.filter((id) => orgCategories(doc).find((c) => c.id === id)?.uses.some((u) => u === 'org' || u === 'person') ?? true) : chosen
}
export const areasOf = (f: Filter) => ids(f, 'area').map(parseArea)
/** The areas of the address book (src/model/areas) the search asks for with `area:`, as it stands and not in an "or" or a "not". */
export function areasAsked(doc: Y.Doc, f: Filter): string[] {
  const parts = f.tokens.flatMap((t) => (t.k === 'query' ? partsOf(readFormal(t.id) ?? { and: [] }) : []))
  return [...new Set(parts.flatMap((q) => (isLeaf(q) && q.key === 'area' ? q.values.flatMap((v) => areasCalled(doc, v)) : [])))]
}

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
export const textOf = (doc: Y.Doc, t: YThing) => [
  displayName(t),
  ...propsOf(t).flatMap(([, p]) => (NAME_KEYS.includes(p.get('key') as string) || (p.get('key') === 'adr' ? !isLive(p) : ['note', 'email', 'tel', 'social'].includes(p.get('key') as string)) ? [propValue(p), String(p.get('locality') ?? ''), String(p.get('country') ?? '')] : [])),
  ...categoriesOf(doc, t).map((c) => c.label),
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
  // in the trash only words are looked for, and only in the thing itself
  const kinds = ids(filter, 'kind').filter((k) => k !== LOOSE), labels = labelIds(doc, filter), texts = opts.trash ? ids(filter, 'text').map(wordSearch) : []
  const fit = opts.trash ? null : matching(doc, filter.tokens)
  const orgs = !opts.graph || filter.showOrgs || kinds.includes(KIND.org) || !!labels.length
  const asked = new Set(ids(filter, 'thing'))
  // names while a word is typed; what is understood as more than that holds right away
  const typed = opts.graph || opts.map || opts.trash || !filter.query.trim() || !understand(doc, filter.query).parts.length ? null : matching(doc, [], filter.query)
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
    if (labels.length && !categoriesOf(doc, t).some((c) => labels.includes(c.id))) continue
    if (texts.length && !texts.every((has) => has(textOf(doc, t)))) continue
    if (fit && !fit.has(id)) continue
    if (typed ? !typed.has(id) : !opts.graph && !opts.map && !matchesName(t, filter.query)) continue
    out.push(id)
  }
  return out
}

/** Events the filter leaves: with everyone and at every place that was chosen. */
export function filteredEvents(doc: Y.Doc, filter: Filter, events: EventInfo[]): EventInfo[] {
  const about = filter.tokens.filter((t) => t.k === 'thing' || t.k === 'family' || t.k === 'links')
  const fit = matching(doc, filter.tokens), labels = labelIds(doc, filter), areas = areasOf(filter)
  if (!about.length && !fit && !labels.length && !areas.length) return events
  const groups = about.map((t) => ({ id: t.id, people: kindOf(getThing(doc, t.id)) === KIND.place ? null : new Set(aboutToken(doc, t)) }))
  return events.filter((e) => {
    const who = (['host', 'guest'] as const).flatMap((role) => eventPeople(doc, e.t, role).map((p) => p.id))
    if (labels.length && !who.some((id) => categoriesOf(doc, getThing(doc, id)).some((c) => labels.includes(c.id)))) return false
    if (areas.length && !propsOf(e.t, 'adr').some(([, p]) => {
      const { geo, parts } = whereIs(doc, p), at = geo ?? placeOf(parts)?.entry.center
      return !!at && areas.every((a) => inArea(a, at))
    })) return false
    if (!groups.every((g) => g.id === e.id || (g.people ? who.some((id) => g.people!.has(id)) : propsOf(e.t, 'adr').some(([, p]) => linkedPlace(doc, p)?.id === g.id)))) return false
    return !fit || fit.has(e.id)
  })
}

/** Tasks the filter leaves, typed words included: with these labels, about these events or whoever is there. */
export function filteredTasks(doc: Y.Doc, filter: Filter, tasks: TaskInfo[]): TaskInfo[] {
  // a circle on the map says nothing about tasks
  if (areasOf(filter).length) return []
  const about = filter.tokens.filter((t) => t.k === 'thing' || t.k === 'family' || t.k === 'links').map((t) => ({ id: t.id, who: new Set(aboutToken(doc, t)) }))
  const fit = matching(doc, filter.tokens, filter.query), labels = ids(filter, 'orgCategory')
  if (!about.length && !fit && !labels.length) return tasks
  return tasks.filter((x) => {
    if (fit && !fit.has(x.id)) return false
    if (labels.length && !categoriesOf(doc, x.t).some((c) => labels.includes(c.id))) return false
    if (!about.length) return true
    const events = eventsOfTask(doc, x.t), who = new Set([x.id, ...responsibleFor(doc, x), ...tasksAbove(doc, x.id).map((up) => up.id), ...events.flatMap((e) => [e.id, ...(['host', 'guest'] as const).flatMap((role) => eventPeople(doc, e.t, role).map((p) => p.id))])])
    return about.every((a) => who.has(a.id) || [...a.who].some((id) => who.has(id)))
  })
}

/** What a chip says. */
export function tokenLabel(doc: Y.Doc, { k, id, as, role }: Token): string {
  if (k === 'text') return tr('common.quoted', { x: id })
  if (k === 'query') return describe(doc, id)
  if (k === 'color') return id
  if (k === 'like' || k === 'stack') return k === 'like' ? tr('filter.similar') : tr('filter.stack')
  if (k === 'pile') return pileLabel(doc, id)
  if (k === 'hint' && id.startsWith('geo:')) return tr('filter.taken-here')
  if (k === 'area') return areaText(id)
  if (k === 'kind') return id === LOOSE ? tr('filter.unassigned') : id === KIND.org ? tr('common.orgs') : tr('common.persons')
  const name = displayName(getThing(doc, id))
  if (role === 'at') return tr('filter.places-of', { name })
  if (role) return role === 'on' ? tr('filter.with', { name }) : tr('filter.made-by', { name })
  return k === 'family' ? tr('filter.family-of', { name }) : k === 'links' ? tr('filter.connections-of', { name }) : as === undefined ? name : `${name} · ${nickOf(doc, id, as)?.name ?? usualName(doc, id)}`
}

/** Who the statistics are about: everyone, or those the filter leaves (stats.ts). */
export function scopeOf(doc: Y.Doc, filter: Filter = EMPTY_FILTER): Scoped {
  const things = getRoots(doc).things
  const ids = new Set(filteredIds(doc, filter, { map: true }).filter((id) => kindOf(things.get(id)) === KIND.person))
  return { ids, links: filteredLinks(doc, filter).filter((l) => ids.has(l.from) || ids.has(l.to)), all: !filterActive(filter) }
}
