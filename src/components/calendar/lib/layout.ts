import { DAY, dayOf, HOUR } from './time'
import type { Occurrence } from './types'

// ---------------------------------------------------------------- the hours of a day

/** Where an event stands: from `left` (a part of the width) and `inset` steps further in, up to `right`. Minutes of the day. */
export type Placed = { o: Occurrence; left: number; inset: number; right: number; top: number; bottom: number; /** Up to where nothing covers it, for its text. */ clear: number }

/** Lowest height of an event, and what its title (and time) need so that they can be read, in px. */
export const LOWEST = 18
const TITLE = 19, TITLE_AND_TIME = 33
/** How far an event that lies on another one is set in, as a guess in parts of the width. */
const STEP = 0.05

/**
 * Places the events of a day so that every title can be read, with as much width as possible: those that
 * begin at about the same time share the width; one that begins later may lie on an earlier one, a step
 * further in, once the text of that one is over.
 */
export function layoutDay(list: Occurrence[], day: number, hourHeight: number): Placed[] {
  const roomy = hourHeight < 44 ? undefined : place(list, day, hourHeight, TITLE_AND_TIME)
  // on a very full day titles alone have to do: fewer stand side by side, more lie on each other
  return roomy && roomy.columns < 3 ? roomy.items : place(list, day, hourHeight, TITLE).items
}

function place(list: Occurrence[], day: number, hourHeight: number, textHeight: number) {
  const from = day * DAY, minutes = (px: number) => (px / hourHeight) * 60
  const shortest = minutes(LOWEST), text = minutes(textHeight)
  let most = 0
  const items = list
    .filter((o) => !isBar(o))
    .map((o): Placed => {
      const top = Math.max(0, o.start - o.fuzzyStart.before - from), end = Math.min(DAY, o.end + o.fuzzyEnd.after - from)
      return { o, left: 0, inset: 0, right: 1, top, bottom: Math.max(end, Math.min(DAY, top + shortest)), clear: DAY }
    })
    .filter((p) => p.bottom > 0 && p.top < DAY)
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom)
  /** The text of an event that begins softly stands a little lower. */
  const read = (p: Placed) => Math.min(p.bottom, p.top + p.o.fuzzyStart.before * 0.5 + text)
  const touch = (a: Placed, b: Placed) => a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5

  const done: Placed[] = []
  for (let i = 0; i < items.length; ) {
    // all that begin before the texts of the others are over stand side by side
    const group = [items[i++]]
    while (i < items.length && group.some((q) => touch(q, items[i]) && items[i].top < read(q))) group.push(items[i++])
    const columns: Placed[][] = []
    for (const p of group) {
      const column = columns.find((c) => p.top >= Math.min(c[c.length - 1].bottom, read(c[c.length - 1])))
      if (column) column.push(p)
      else columns.push([p])
    }
    most = Math.max(most, columns.length)
    const area = widest(done.filter((q) => group.some((p) => touch(p, q))))
    const width = (area.right - area.left) / columns.length
    columns.forEach((column, n) => {
      for (const [k, p] of column.entries()) {
        // on top of those of its own column that still go on
        const under = column.slice(0, k).filter((q) => touch(p, q))
        let to = n + 1
        while (to < columns.length && !columns[to].some((q) => touch(p, q))) to++
        p.left = area.left + n * width
        p.inset = under.length ? Math.max(...under.map((q) => q.inset)) + 1 : n ? 0 : area.inset
        p.right = area.left + to * width
      }
    })
    done.push(...group)
  }
  for (const [i, p] of items.entries()) {
    for (const q of items.slice(i + 1)) if (q.top < p.bottom && q.left < p.right - 0.01 && q.right > p.left + 0.01) p.clear = Math.min(p.clear, q.top)
  }
  return { items, columns: most }
}

/** The widest place on top of what is there already; the left edge of each stays in sight. */
function widest(there: Placed[]) {
  const edges = there.map((q) => q.left).sort((a, b) => a - b)
  // beside them …
  let best = { left: 0, inset: 0, right: 1 }, most = 0
  const offer = (p: typeof best) => {
    const width = p.right - p.left - p.inset * STEP
    if (width >= most - 0.001) {
      most = width
      best = p
    }
  }
  if (!there.length) return best
  const taken = [...there].sort((a, b) => a.left - b.left)
  let free = 0
  for (const q of taken) {
    if (q.left > free) offer({ left: free, inset: 0, right: q.left })
    free = Math.max(free, q.right)
  }
  if (free < 1) offer({ left: free, inset: 0, right: 1 })
  // … or on one of them, up to the next edge
  for (const q of taken) offer({ left: q.left, inset: Math.max(...there.filter((x) => x.left === q.left).map((x) => x.inset)) + 1, right: edges.find((x) => x > q.left + 0.01) ?? 1 })
  return best
}

// ---------------------------------------------------------------- the hours around an event

/** Height of an hour there, in px. */
export const EXCERPT_HOUR = 44

/** An hour before and after it, never more than eight hours in all. */
export function hoursAround(o: Occurrence) {
  const midnight = dayOf(o.start) * DAY
  const from = Math.max(0, Math.floor((o.start - o.fuzzyStart.before - midnight) / HOUR) - 1)
  const to = Math.min(24, Math.max(from + 4, Math.min(from + 8, Math.ceil((o.end + o.fuzzyEnd.after - midnight) / HOUR) + 1)))
  return { from, to }
}

/** Whether anything else stands in the hours around it. Bars don't: they are not drawn among the hours. */
export function hasNeighbours(o: Occurrence, list: Occurrence[]) {
  const { from, to } = hoursAround(o)
  return layoutDay(list, dayOf(o.start), EXCERPT_HOUR).some((p) => p.o.key !== o.key && p.bottom > from * HOUR && p.top < to * HOUR)
}

// ---------------------------------------------------------------- bars over several days

/** All-day, or a day and longer: shown as a bar above the hours and across the days of a month. */
export const isBar = (o: Occurrence) => o.allDay || o.end - o.start >= DAY

export type Bar = { o: Occurrence; lane: number; first: number; last: number; before: boolean; after: boolean }

/** The last day it takes place on, also if only for some hours; an end that is only guessed doesn't reach into the next day. */
export const lastDayOf = (o: Occurrence) => (o.allDay || o.event.end ? Math.max(dayOf(o.start), dayOf(o.end - 1)) : dayOf(o.start))

/** Rows for bars and single entries in a stretch of days, each on all the days it touches; a row is used again once it is free. */
export function layoutBars(list: Occurrence[], first: number, last: number): Bar[] {
  const used: number[][] = []
  const span = (o: Occurrence) => lastDayOf(o) - dayOf(o.start)
  return [...list]
    .filter((o) => dayOf(o.start) <= last && lastDayOf(o) >= first)
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || Number(isBar(b)) - Number(isBar(a)) || Number(span(b) > 0) - Number(span(a) > 0) || dayOf(a.start) - dayOf(b.start) || span(b) - span(a) || a.start - b.start)
    .map((o) => {
      const from = dayOf(o.start), to = lastDayOf(o)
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
