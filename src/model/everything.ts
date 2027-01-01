import type * as Y from 'yjs'
import { inArea } from './area'
import { eventPeople, liveEvents, newestFirst, type EventInfo } from './events'
import { factsOf, idsIn, liveFacts, narrowFacts, type Fact } from './facts'
import { aboutToken, areasOf, EMPTY_FILTER, filteredEvents, filteredIds, filteredTasks, type Filter } from './filter'
import { collator, displayName, liveThings } from './ops'
import { addressesAt, categoriesOf, livePlaces, placeTitle, type PlaceInfo } from './places'
import { KIND, type YThing } from './schema'
import { matching } from './searchMatch'
import { byDue, eventsOfTask, liveTasks, ownTasks, responsibleFor, type TaskInfo } from './tasks'

/*
 * The address book as a whole: list and grid show everything there is, by what it is. People, organisations
 * and files have their own ways to be found (filter.ts, mediaFilter.ts); here is the rest, narrowed down
 * by the same search. Connections are only drawn in the graph.
 */

/** What there is, in the order it is shown in. `file`: every file that is no recipe and no note. */
export const PARTS = ['person', 'org', 'place', 'event', 'task', 'fact', 'topic', 'recipe', 'note', 'file'] as const
export type Part = (typeof PARTS)[number]

export type Topic = { id: string; t: YThing; name: string; /** how many facts name it */ facts: number }
export type Others = { places: PlaceInfo[]; events: EventInfo[]; tasks: TaskInfo[]; facts: Fact[]; topics: Topic[] }
const nothing = (): Others => ({ places: [], events: [], tasks: [], facts: [], topics: [] })

/**
 * Places, events, tasks, facts and things the search leaves: places by name, events and facts the newest first, tasks by when they are due, things by name.
 * Asked for somebody, it is what they have to do with: where they live, where they were, what is said about them.
 * The trash has none of them, and whoever asks for people or organisations only gets those.
 */
export function others(doc: Y.Doc, filter: Filter, { trash = false } = {}): Others {
  const { tokens, query } = filter
  if (trash || tokens.some((t) => t.k === 'kind')) return nothing()
  const about = tokens.filter((t) => t.k === 'thing' || t.k === 'family' || t.k === 'links').map((t) => ({ id: t.id, who: new Set(aboutToken(doc, t)) }))
  const labels = tokens.filter((t) => t.k === 'orgCategory').map((t) => t.id), areas = areasOf(filter)
  const fit = matching(doc, tokens, query), typed = query.trim() ? matching(doc, [], query) : null
  // only the core of the family, or only who is connected in some way: what those have to do with
  const few = filter.coreOnly || filter.categories.length ? new Set(filteredIds(doc, { ...EMPTY_FILTER, categories: filter.categories, coreOnly: filter.coreOnly }, { map: true })) : null
  const withAll = (ids: Iterable<string>, own: string) => {
    const here = new Set(ids)
    return about.every((a) => a.id === own || [...a.who].some((id) => here.has(id))) && (!few || [...here].some((id) => few.has(id)))
  }
  const narrowed = about.length > 0 || !!few

  const places = livePlaces(doc)
    .filter((p) => {
      if (fit && !fit.has(p.id)) return false
      if (labels.length && !categoriesOf(doc, p.t).some((c) => labels.includes(c.id))) return false
      if (areas.length && !(p.geo && areas.every((a) => inArea(a, p.geo!)))) return false
      return !narrowed || withAll(addressesAt(doc, p).map((e) => e.id), p.id)
    })
    .sort((a, b) => collator.compare(placeTitle(a), placeTitle(b)))

  const events = filteredEvents(doc, filter, liveEvents(doc))
    .filter((e) => (!typed || typed.has(e.id)) && (!few || (['host', 'guest'] as const).some((role) => eventPeople(doc, e.t, role).some((p) => few.has(p.id)))))
    .sort(newestFirst)

  const tasks = few ? filteredTasks(doc, filter, liveTasks(doc)).filter((x) => responsibleFor(doc, x).some((id) => few.has(id)) || eventsOfTask(doc, x.t).some((e) => (['host', 'guest'] as const).some((role) => eventPeople(doc, e.t, role).some((p) => few.has(p.id))))) : filteredTasks(doc, filter, liveTasks(doc))

  // a label or a circle on the map says nothing about facts and things
  const plain = !labels.length && !areas.length
  const facts = plain ? narrowFacts(doc, liveFacts(doc), tokens).filter((f) => (!typed || typed.has(f.id)) && (!few || idsIn(f).some((id) => few.has(id)))) : []
  const topics = plain
    ? liveThings(doc, KIND.topic)
        .map(([id, t]): Topic => ({ id, t, name: displayName(t), facts: factsOf(doc, id).length }))
        .filter((x) => x.name.trim() && (!fit || fit.has(x.id)) && (!narrowed || withAll(factsOf(doc, x.id).flatMap(idsIn), x.id)))
        .sort((a, b) => collator.compare(a.name, b.name))
    : []
  return { places, events, tasks: ownTasks(doc, tasks).sort(byDue), facts, topics }
}
