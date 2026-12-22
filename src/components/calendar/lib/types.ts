/** What the calendar components need to know about an event. Dates are wall-clock time at the place, without a zone. */

/** A set of events that belong together, with one colour ("Familie", "Arbeit" …). */
export type CalendarSource = { id: string; name: string; color: string }

export type CalendarPerson = { id: string; name: string; image?: string; status?: 'yes' | 'maybe' | 'no' }

export type CalendarPlace = { name: string; address?: string; lat?: number; lon?: number }

export type EventIconName = 'birthday' | 'holiday' | 'party' | 'travel' | 'food' | 'work' | 'sport' | 'music' | 'health' | 'home' | 'star'

/** A part of a longer event, e.g. the stages of a journey or the jobs at one company. */
export type EventPhase = { title: string; start: string; end?: string }

export type CalendarEvent = {
  id: string
  calendar: string
  title: string
  /** "2026-12-24", "2026-12-24T19:00"; in the timeline also only "2019" or "2019-04" */
  start: string
  /** The last day (all-day) or the moment it ends. */
  end?: string
  /** Has no end yet (a job, a flat, a friendship). */
  ongoing?: boolean
  /** How inexact start and end are: "+2h/-1h", "+1/-1" (years), "+3m" (months). */
  startApprox?: string
  endApprox?: string
  icon?: EventIconName
  /** Not certain yet, or the person said no. */
  status?: 'tentative' | 'declined'
  place?: CalendarPlace
  host?: CalendarPerson
  people?: CalendarPerson[]
  note?: string
  url?: string
  /** RFC 5545, without "RRULE:". */
  rrule?: string
  /** Dates of a series that don't take place. */
  exdates?: string[]
  alerts?: number[]
  phases?: EventPhase[]
}

/** One date of an event, in minutes and days since 1970 (wall clock). */
export type Occurrence = {
  key: string
  event: CalendarEvent
  color: string
  allDay: boolean
  recurring: boolean
  /** Minutes; all-day: start of the first and end of the last day. */
  start: number
  end: number
  /** Minutes by which start and end can lie earlier or later. */
  fuzzyStart: Fuzzy
  fuzzyEnd: Fuzzy
}

export type Fuzzy = { before: number; after: number }
