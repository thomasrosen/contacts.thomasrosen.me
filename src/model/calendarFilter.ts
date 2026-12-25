import type * as Y from 'yjs'
import { liveEvents, searchEvents, type EventInfo } from './events'
import { filterActive, filteredEvents, filteredIds, type Filter } from './filter'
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
    /** Something is narrowed down: what is nobody's (holidays) is not asked for. */
    narrowed: !!only,
  }
}
