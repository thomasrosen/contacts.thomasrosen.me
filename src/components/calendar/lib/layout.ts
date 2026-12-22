import { DAY, dayOf } from './time'
import type { Occurrence } from './types'

// ---------------------------------------------------------------- side by side in a day

export type Placed = { o: Occurrence; column: number; columns: number; span: number; top: number; bottom: number }

/** Shortest block that can still be read and tapped, in minutes. */
const MIN_LENGTH = 25

/** Places overlapping events of a day next to each other; each grows to the right over free columns. */
export function layoutDay(list: Occurrence[], day: number): Placed[] {
  const from = day * DAY
  const items = list
    .filter((o) => !isBar(o))
    .map((o) => {
      const top = Math.max(0, o.start - o.fuzzyStart.before - from), end = Math.min(DAY, o.end + o.fuzzyEnd.after - from)
      return { o, column: 0, columns: 1, span: 1, top, bottom: Math.max(end, Math.min(DAY, top + MIN_LENGTH)) }
    })
    .filter((p) => p.bottom > 0 && p.top < DAY)
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom)
  // groups that touch each other share their columns
  let group: Placed[] = [], groupEnd = -1
  const close = () => {
    const columns = Math.max(0, ...group.map((p) => p.column + 1))
    for (const p of group) {
      p.columns = columns
      while (p.column + p.span < columns && !group.some((q) => q.column === p.column + p.span && q.top < p.bottom && q.bottom > p.top)) p.span++
    }
    group = []
  }
  for (const p of items) {
    if (p.top >= groupEnd) {
      close()
      groupEnd = -1
    }
    while (group.some((q) => q.column === p.column && q.bottom > p.top)) p.column++
    group.push(p)
    groupEnd = Math.max(groupEnd, p.bottom)
  }
  close()
  return items
}

// ---------------------------------------------------------------- bars over several days

/** All-day, or a day and longer: shown as a bar above the hours and across the days of a month. */
export const isBar = (o: Occurrence) => o.allDay || o.end - o.start >= DAY

export type Bar = { o: Occurrence; lane: number; first: number; last: number; before: boolean; after: boolean }

export const lastDayOf = (o: Occurrence) => dayOf(o.end - 1)

/** Rows for bars and single entries in a stretch of days; a row is used again once it is free. */
export function layoutBars(list: Occurrence[], first: number, last: number): Bar[] {
  const used: number[][] = []
  const span = (o: Occurrence) => (isBar(o) ? lastDayOf(o) - dayOf(o.start) : 0)
  return [...list]
    .filter((o) => dayOf(o.start) <= last && (isBar(o) ? lastDayOf(o) : dayOf(o.start)) >= first)
    .sort((a, b) => Number(isBar(b)) - Number(isBar(a)) || Number(span(b) > 0) - Number(span(a) > 0) || dayOf(a.start) - dayOf(b.start) || span(b) - span(a) || a.start - b.start)
    .map((o) => {
      const from = dayOf(o.start), to = isBar(o) ? lastDayOf(o) : from
      const a = Math.max(first, from), b = Math.min(last, to)
      let lane = 0
      while (used[lane]?.some((d) => d >= a && d <= b)) lane++
      used[lane] ??= []
      for (let d = a; d <= b; d++) used[lane].push(d)
      return { o, lane, first: a, last: b, before: from < first, after: to > last }
    })
}

// ---------------------------------------------------------------- rows of the timeline

export type LaneItem = { id: string; from: number; to: number }

/** Puts items (positions in px) into as few rows as possible, with a gap between neighbours. */
export function packLanes(items: LaneItem[], gap: number) {
  const ends: number[] = []
  const lanes = new Map<string, number>()
  for (const it of [...items].sort((a, b) => a.from - b.from || b.to - a.to)) {
    let lane = ends.findIndex((end) => end + gap <= it.from)
    if (lane < 0) lane = ends.length
    ends[lane] = it.to
    lanes.set(it.id, lane)
  }
  return { lanes, count: ends.length }
}
