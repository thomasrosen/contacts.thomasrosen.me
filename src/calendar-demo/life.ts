import { LIFE, SOURCES } from './data'

/** What the timeline is grouped by: the parts of a life, then the calendars. */
export const GROUPS = [...LIFE.groups, ...SOURCES]
