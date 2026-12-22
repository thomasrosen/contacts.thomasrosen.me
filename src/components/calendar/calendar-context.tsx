import { createContext, use } from 'react'
import { OccurrenceIndex } from './lib/recurrence'
import { nowMinutes } from './lib/time'
import type { CalendarSource, Occurrence } from './lib/types'

/** What all parts of a calendar share: its events, what is open, and what happens on a tap. */
export type CalendarState = {
  index: OccurrenceIndex
  sources: CalendarSource[]
  /** Now in minutes; moves on by itself. */
  now: number
  /** Key of the event that is open; it is shown in its full colour everywhere. */
  selected?: string
  open: (o: Occurrence) => void
  /** Moves an event and changes how long it takes, in minutes. Returns the key it then has. */
  move?: (o: Occurrence, by: number, longer: number) => string | void
  /** A new event at this time. */
  create?: (start: number, end: number, allDay?: boolean) => void
  /** Show a day in detail. */
  openDay?: (day: number) => void
}

export const CalendarContext = createContext<CalendarState>({ index: new OccurrenceIndex([], []), sources: [], now: nowMinutes(), open: () => {} })
export const useCalendar = () => use(CalendarContext)
