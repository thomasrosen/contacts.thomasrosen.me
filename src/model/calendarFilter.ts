import type * as Y from 'yjs'
import { liveEvents, type EventInfo } from './events'
import { idsIn, liveFacts, narrowFacts, type Fact } from './facts'
import { filterActive, filteredEvents, filteredIds, type Filter } from './filter'
import { matching, matchingDays } from './searchMatch'
import { type ListKind, type SpecialDay } from './specialDays'

/** What the filter, the search and the switches of the calendar leave of its events and special days. */
export function calendarFilter(doc: Y.Doc, filter: Filter, hidden: ListKind[]) {
  // words and what else was typed is asked of the day itself, everything else of whose day it is
  const others = { ...filter, tokens: filter.tokens.filter((t) => t.k !== 'text' && t.k !== 'query') }
  const only = filterActive(others) ? new Set(filteredIds(doc, others, { map: true })) : null
  return {
    events: (): EventInfo[] => {
      const left = hidden.includes('event') ? [] : filteredEvents(doc, filter, liveEvents(doc)), fit = matching(doc, [], filter.query)
      return fit ? left.filter((e) => fit.has(e.id)) : left
    },
    days: (days: SpecialDay[]) => {
      const left = days.filter((d) => !hidden.includes(d.kind) && (!only || d.who.some((id) => only.has(id))))
      return matchingDays(doc, filter.tokens, filter.query, left)
    },
    facts: (): Fact[] => {
      if (hidden.includes('fact')) return []
      // somebody or something, a family or words are looked for in the fact itself; whatever else narrows down says whom it may be about
      const named = filter.tokens.some((t) => t.k === 'thing' || t.k === 'family' || t.k === 'text' || t.k === 'query')
      const left = narrowFacts(doc, liveFacts(doc), filter.tokens).filter((f) => named || !only || idsIn(f).some((id) => only.has(id)))
      const fit = matching(doc, [], filter.query)
      return fit ? left.filter((f) => fit.has(f.id)) : left
    },
    /** Something is narrowed down: what is nobody's (holidays) is not asked for. */
    narrowed: filterActive(filter),
  }
}
