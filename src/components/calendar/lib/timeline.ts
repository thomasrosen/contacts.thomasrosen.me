import { fuzzyFrom } from './approx'
import { addMonths, dateFrom, DAY, dayFrom, dayOf, HOUR, monthStart, partialRange, weekStart } from './time'
import type { CalendarEvent, CalendarPerson, CalendarSource, Occurrence } from './types'

// ---------------------------------------------------------------- what is shown

/**
 * An entry of the timeline, in minutes. It began at some time between `from` and `surely`, and ended
 * between `until` and `to`; where these lie apart, the bar runs out softly.
 */
export type TimelineItem = {
  key: string
  title: string
  /** Who it is about, instead of the title. */
  names?: CalendarPerson[]
  color: string
  group: string
  from: number
  surely: number
  until: number
  to: number
  ongoing: boolean
  /** Began at some time before. */
  openStart: boolean
  /** Only a stroke. */
  moment: boolean
  faint: boolean
  phases: { title: string; from: number; to: number }[]
  occurrence: Occurrence
}

export function timelineItem(e: CalendarEvent, source: CalendarSource | undefined, now: number): TimelineItem {
  const [a, b] = partialRange(e.start), start = fuzzyFrom(e.startApprox)
  // a whole day is exact enough; a month or a year alone leaves open when in it
  const exactStart = e.start.length >= 10
  const [c, d] = e.end ? partialRange(e.end) : e.ongoing ? [now, now] : [a, b], end = fuzzyFrom(e.endApprox)
  const exactEnd = e.ongoing || (e.end ?? e.start).length >= 10
  const from = a - start.before, to = Math.max(from + 5, d + end.after)
  let surely = Math.min(to, (exactStart ? a : b) + start.after), until = Math.max(from, (exactEnd ? d : c) - end.before)
  if (surely > until) surely = until = (from + to) / 2
  const span = (iso: string | undefined, last: boolean) => (iso ? partialRange(iso)[last && iso.length === 10 ? 1 : 0] : now)
  return {
    key: e.id, title: e.title, names: e.names, color: source?.color ?? '#888', group: e.calendar, from, surely, until, to,
    ongoing: !!e.ongoing,
    openStart: !!e.openStart,
    moment: !!e.moment,
    faint: e.status === 'tentative' || e.status === 'declined',
    phases: (e.phases ?? []).map((p) => ({ title: p.title, from: span(p.start, false), to: span(p.end, true) })),
    occurrence: { key: e.id, event: e, color: source?.color ?? '#888', allDay: e.start.length < 11, recurring: false, start: a, end: e.ongoing ? now : d, fuzzyStart: start, fuzzyEnd: end },
  }
}

export const itemOf = (o: Occurrence): TimelineItem => {
  const from = o.start - o.fuzzyStart.before, to = o.end + o.fuzzyEnd.after
  let surely = o.start + o.fuzzyStart.after, until = o.end - o.fuzzyEnd.before
  if (surely > until) surely = until = (from + to) / 2
  return { key: o.key, title: o.event.title, color: o.color, group: o.event.calendar, from, surely, until, to, ongoing: false, openStart: false, moment: false, faint: !!o.event.status, phases: (o.recurring ? [] : (o.event.phases ?? [])).map((p) => ({ title: p.title, from: partialRange(p.start)[0], to: partialRange(p.end ?? p.start)[1] })), occurrence: o }
}

// ---------------------------------------------------------------- the scale

type Unit = 'hour' | 'day' | 'month' | 'year'
export type Step = { unit: Unit; n: number }
const YEAR = 365.25 * DAY
const LENGTH: Record<Unit, number> = { hour: HOUR, day: DAY, month: YEAR / 12, year: YEAR }
/** From fine to coarse, with the room in px that a label of it needs. */
const STEPS: (Step & { room: number })[] = [
  { unit: 'hour', n: 1, room: 52 }, { unit: 'hour', n: 3, room: 52 }, { unit: 'hour', n: 6, room: 52 },
  { unit: 'day', n: 1, room: 34 }, { unit: 'day', n: 7, room: 40 },
  { unit: 'month', n: 1, room: 40 }, { unit: 'month', n: 3, room: 40 },
  { unit: 'year', n: 1, room: 46 }, { unit: 'year', n: 5, room: 46 }, { unit: 'year', n: 10, room: 46 }, { unit: 'year', n: 50, room: 46 }, { unit: 'year', n: 100, room: 46 }, { unit: 'year', n: 500, room: 46 },
]
const stepPx = (s: Step, ppm: number) => LENGTH[s.unit] * s.n * ppm

/** Which steps carry a label, which only a line, and which larger unit names the stretch. */
export function scaleSteps(ppm: number) {
  const label = STEPS.find((s) => stepPx(s, ppm) >= s.room) ?? STEPS[STEPS.length - 1]
  const minor = STEPS.find((s) => stepPx(s, ppm) >= 9 && stepPx(s, ppm) < stepPx(label, ppm))
  const context: Step | undefined = label.unit === 'hour' ? { unit: 'day', n: 1 } : label.unit === 'day' ? { unit: 'month', n: 1 } : label.unit === 'month' ? { unit: 'year', n: 1 } : undefined
  return { label, minor, context }
}

/** The moments of a step in [from, to], beginning with the one before `from`. */
export function ticks(step: Step, from: number, to: number): number[] {
  const out: number[] = []
  if (step.unit === 'hour' || step.unit === 'day') {
    const len = LENGTH[step.unit] * step.n
    const first = step.unit === 'day' && step.n === 7 ? weekStart(dayOf(from)) * DAY : Math.floor(from / len) * len
    for (let m = first; m <= to; m += len) out.push(m)
    return out
  }
  const months = step.unit === 'year' ? step.n * 12 : step.n
  const d = dateFrom(monthStart(dayOf(from)))
  const y = step.unit === 'year' ? Math.floor(d.year / step.n) * step.n : d.year
  const m = step.unit === 'year' ? 1 : Math.floor((d.month - 1) / step.n) * step.n + 1
  let day = dayFrom(d.with({ year: y, month: m, day: 1 }).toString())
  while (day * DAY <= to) {
    out.push(day * DAY)
    day = addMonths(day, months)
  }
  return out
}

/** Limits of zooming, in px per minute: an hour as wide as a hand, or a millennium on the screen. */
export const MIN_PPM = 200 / (1000 * YEAR)
export const MAX_PPM = 160 / HOUR
export const clampPpm = (p: number) => Math.min(MAX_PPM, Math.max(MIN_PPM, p))

let canvas: CanvasRenderingContext2D | null | undefined
const widths = new Map<string, number>()
/** Width of a title in px, to know how much room it takes before it is drawn. */
export function textWidth(text: string, font = '500 12px "Geist Variable", sans-serif') {
  const key = font + text
  let w = widths.get(key)
  if (w === undefined) {
    canvas ??= document.createElement('canvas').getContext('2d')
    if (canvas) canvas.font = font
    widths.set(key, (w = canvas?.measureText(text).width ?? text.length * 7))
  }
  return w
}
