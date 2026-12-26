import type * as Y from 'yjs'
import { liveEvents, searchEvents, wordSearch, type EventInfo } from './events'
import { idsIn, liveFacts, narrowFacts, type Fact } from './facts'
import { filterActive, filteredEvents, filteredIds, type Filter } from './filter'
import { displayName, getThing } from './ops'
import { searchDays, type ListKind, type SpecialDay } from './specialDays'

/** What the filter, the search and the switches of the calendar leave of its events and special days. */
export function calendarFilter(doc: Y.Doc, filter: Filter, hidden: ListKind[]) {
  const only = filterActive(filter) ? new Set(filteredIds(doc, filter, { map: true })) : null
  return {
    events: (): EventInfo[] => (hidden.includes('event') ? [] : searchEvents(doc, filteredEvents(doc, filter, liveEvents(doc)), filter.query)),
    days: (days: SpecialDay[]) => {
      const left = days.filter((d) => !hidden.includes(d.kind) && (!only || d.who.some((id) => only.has(id))))
      return filter.query.trim() ? searchDays(doc, left, filter.query) : left
    },
    facts: (): Fact[] => {
      if (hidden.includes('fact')) return []
      // somebody or something, a family or words are looked for in the fact itself; whatever else narrows down says whom it may be about
      const named = filter.tokens.some((t) => t.k === 'thing' || t.k === 'family' || t.k === 'text')
      const left = narrowFacts(doc, liveFacts(doc), filter.tokens).filter((f) => named || !only || idsIn(f).some((id) => only.has(id)))
      if (!filter.query.trim()) return left
      const found = wordSearch(filter.query)
      return left.filter((f) => found([f.text, ...idsIn(f).map((id) => displayName(getThing(doc, id)))]))
    },
    /** Something is narrowed down: what is nobody's (holidays) is not asked for. */
    narrowed: !!only,
  }
}
