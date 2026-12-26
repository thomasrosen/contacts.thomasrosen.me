import { textsOf } from './words'
import { tr } from '../i18n'
import type * as Y from 'yjs'
import { documents, photos } from './documents'
import { liveEvents, newestFirst, searchEvents, wordSearch, type EventInfo } from './events'
import type { Token } from './filter'
import { factsOf, liveFacts, type Fact } from './facts'
import { nameRank, thingRank } from './fuzzy'
import type { Media } from './media'
import { searchMedia } from './mediaFilter'
import { collator, displayName, liveCategories, liveThings, type CategoryInfo } from './ops'
import { labelCounts } from './mediaLabels'
import { labelWords } from './mediaFilter'
import { library } from './mediaStore'
import { parseColor } from './photoColors'
import { livePlaces, orgCategories, orgsByCategory, peopleByCategory, partsText, placeTitle, type PlaceInfo } from './places'
import { KIND } from './schema'
import { fold } from './text'
import { topicNames } from './topics'

/*
 * The one search of the app: whatever is typed is looked for in everything there is, grouped by
 * what it is. Each find can be opened, or becomes a filter for all views (filter.ts).
 */

export type Found = {
  /** what the search can be narrowed down to */
  filters: ({ token: Token } | { category: CategoryInfo })[]
  people: string[]
  orgs: string[]
  places: PlaceInfo[]
  events: EventInfo[]
  topics: string[]
  facts: Fact[]
  photos: Media[]
  documents: Media[]
}

/** 0: begins with it, 1: a word in it does, 2: somewhere in it. */
function rank(name: string, q: string) {
  const n = fold(name)
  return n.startsWith(q) ? 0 : n.split(/[\s\-/(]+/).some((w) => w.startsWith(q)) ? 1 : 2
}

export function searchAll(doc: Y.Doc, query: string, max = 5): Found {
  const q = fold(query.trim()), has = wordSearch(query)
  const by = (kind: string) =>
    liveThings(doc, kind)
      .flatMap(([id, t]) => {
        const r = thingRank(t, query)
        return r === null ? [] : [{ id, name: displayName(t), r }]
      })
      .sort((a, b) => a.r - b.r || collator.compare(a.name, b.name))
      .map((x) => x.id)
  const people = by(KIND.person), orgs = by(KIND.org)
  const filters: Found['filters'] = []
  if (q) {
    for (const [id, label] of [[KIND.person, tr('common.persons')], [KIND.org, tr('common.orgs')]]) if (fold(label).startsWith(q)) filters.push({ token: { k: 'kind', id } })
    const color = parseColor(q)
    if (color) filters.push({ token: { k: 'color', id: color } })
    const ofOrgs = orgsByCategory(doc), ofPeople = peopleByCategory(doc), ofMedia = labelCounts(doc, library().live)
    for (const c of orgCategories(doc)) if ((ofOrgs.has(c.id) || ofPeople.has(c.id) || ofMedia.has(c.id)) && (has([c.label, ...Object.values(textsOf(doc, c.name))]) || labelWords(doc, c).some((w) => w.startsWith(q)))) filters.push({ token: { k: 'orgCategory', id: c.id } })
    for (const c of liveCategories(doc)) if (has([c.label, c.labelPast, ...Object.values({ ...textsOf(doc, c.name), ...textsOf(doc, c.namePast) })])) filters.push({ category: c })
    // about whoever is meant most likely
    for (const id of people.slice(0, 1)) filters.push({ token: { k: 'thing', id } }, { token: { k: 'thing', id, role: 'on' } }, { token: { k: 'thing', id, role: 'made' } }, { token: { k: 'family', id } }, { token: { k: 'links', id } })
    if (!people.length) for (const id of orgs.slice(0, 1)) filters.push({ token: { k: 'thing', id } }, { token: { k: 'thing', id, role: 'on' } }, { token: { k: 'thing', id, role: 'made' } }, { token: { k: 'links', id } })
  }
  return {
    filters: filters.slice(0, 9),
    people: people.slice(0, max),
    orgs: orgs.slice(0, max),
    places: livePlaces(doc)
      .filter((p) => p.name && has([p.name, partsText(p.parts)]))
      .sort((a, b) => rank(a.name, q) - rank(b.name, q) || collator.compare(placeTitle(a), placeTitle(b)))
      .slice(0, max),
    events: searchEvents(doc, liveEvents(doc), query).sort(newestFirst).slice(0, max),
    topics: liveThings(doc, KIND.topic)
      .flatMap(([id, t]) => {
        const r = nameRank(topicNames(t), query)
        return r === null ? [] : [{ id, r, n: factsOf(doc, id).length }]
      })
      .sort((a, b) => a.r - b.r || b.n - a.n)
      .slice(0, max)
      .map((x) => x.id),
    facts: liveFacts(doc).filter((f) => has([f.text])).slice(0, max),
    photos: searchMedia(doc, photos(), query).slice(0, 16),
    documents: searchMedia(doc, documents(), query).slice(0, max),
  }
}
