import { createContext, use } from 'react'
import { nowMinutes } from './lib/time'
import type { CalendarSource, Occurrence } from './lib/types'

/** What all parts of a calendar share: its events, what is open, and what happens on a tap. */
export type CalendarState = {
  /** Its events, asked for by days (an OccurrenceIndex, or anything else that knows them). */
  index: { days: (first: number, last?: number) => Occurrence[] }
  sources: CalendarSource[]
  /** Now in minutes; moves on by itself. */
  now: number
  /** Key of the event that is open; it is shown in its full colour everywhere. */
  selected?: string
  open: (o: Occurrence) => void
  /** Moves an event and changes how long it takes, in minutes. Returns the key it then has. */
  move?: (o: Occurrence, by: number, longer: number) => string | void
  /** Whether it can be moved; without this all can. */
  movable?: (o: Occurrence) => boolean
  /** A new event at this time. */
  create?: (start: number, end: number, allDay?: boolean) => void
  /** A new event for all of this day: its number or an empty part of it was pressed long. */
  createDay?: (day: number) => void
  /** What is about a whole month, by its first day: it stands under the month's name. */
  notes?: Map<number, { key: string; title: string }[]>
  openNotes?: (month: number) => void
  /** Show a day in detail. */
  openDay?: (day: number) => void
}

export const CalendarContext = createContext<CalendarState>({ index: { days: () => [] }, sources: [], now: nowMinutes(), open: () => {} })
export const useCalendar = () => use(CalendarContext)
