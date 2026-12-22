import { DAY, partialRange } from '@/components/calendar/lib/time'
import type { Era } from '@/components/calendar/timeline-eras'
import { LIFE, SOURCES, TODAY } from './data'

/** Eras of the invented life; the last one goes on. */
export const ERAS: Era[] = LIFE.eras.map((e) => ({ title: e.title, from: partialRange(e.start)[0], to: e.end ? partialRange(e.end)[0] : (TODAY + 400) * DAY }))
/** What the timeline is grouped by: the parts of a life, then the calendars that aren't one of them. */
export const GROUPS = [...LIFE.groups, ...SOURCES.filter((s) => !LIFE.groups.some((g) => g.id === s.id))]
