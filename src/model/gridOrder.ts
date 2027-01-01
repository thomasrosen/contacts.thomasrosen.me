import { monthText } from '@/i18n/when'
import { sortedBy, startsAt, type EventInfo } from './events'
import { sortTime, takenAt, type Media } from './media'
import { collator, signRank } from './alphabet'
import { flat, least, pileKind, type Pile } from './piles'
import type { TaskInfo } from './tasks'

/*
 * How the grid is laid out: under which headings its tiles stand, and in which order. Both are chosen in its
 * view options and kept on the device.
 */

export const GRID_GROUPS = ['none', 'kind', 'date', 'label', 'place'] as const
export type GridGroup = (typeof GRID_GROUPS)[number]
/** `relevant`: what matters now (matters.ts); the same much: what is closest to today. `distance`: from where one is right now (whereabouts.ts). */
export const GRID_SORTS = ['relevant', 'name', 'familyName', 'kind', 'date', 'distance', 'updated', 'created'] as const
export type GridSort = { by: (typeof GRID_SORTS)[number]; desc: boolean }
export const DEFAULT_SORT: GridSort = { by: 'relevant', desc: true }

/** What one tile is sorted by. `at`: when it was, else when it was added; `away`: how far that is from now. What is missing stands last either way. */
export type Keys = { relevant?: number; away?: number; name?: string; /** people by their last name, then the first */ familyName?: string; kind?: number; at?: number; /** metres */ distance?: number; updated?: number; created?: number }
/** Those that are equal stay in the order they had. Names that begin with a number stand after all others, either way. */
export function inOrder<T>(list: T[], { by, desc }: GridSort, keys: (x: T) => Keys): T[] {
  const way = desc ? -1 : 1, field = by === 'date' ? 'at' : by
  return list
    .map((x) => {
      const all = keys(x)
      return { x, k: all[field], away: all.away ?? Infinity }
    })
    .sort((a, b) => {
      const none = Number(a.k === undefined || a.k === '') - Number(b.k === undefined || b.k === '')
      if (none || a.k === undefined || b.k === undefined) return none
      const sign = typeof a.k === 'string' ? signRank(a.k) - signRank(String(b.k)) : 0
      if (sign) return sign
      const d = way * (typeof a.k === 'string' ? collator.compare(a.k, String(b.k)) : a.k - Number(b.k))
      return d || (a.away === b.away ? 0 : a.away - b.away)
    })
    .map(({ x }) => x)
}

// ---------------------------------------------------------------- by date

const two = (n: number) => String(n).padStart(2, '0')
const keyOf = (y?: number, m?: number) => (!y ? '' : m ? `${y}-${two(m)}` : String(y))
/** The month something stands under: "2026-12", "2015" when only the year is known, '' without a date. */
export const monthAt = (at: number | undefined) => {
  const d = at ? new Date(at) : undefined
  return d ? keyOf(d.getFullYear(), d.getMonth() + 1) : ''
}
/** The same of a file; `at`: of one that is not in memory only this is known. */
export const monthOfFile = (m: Media | { at: number }) => ('at' in m ? monthAt(m.at) : /^\d{4}$/.test(takenAt(m)) ? takenAt(m) : monthAt(sortTime(m)))
export function monthOfEvent(e: EventInfo) {
  const { y, m } = sortedBy(e)
  return keyOf(y, m)
}
/** When a task is due. */
export const dueAt = (x: TaskInfo) => startsAt({ start: x.due, end: '', startApprox: '', endApprox: '' }) ?? undefined
/** What stands over a month; '' for those without a date. */
export function monthTitle(key: string) {
  const [y, m] = key.split('-').map(Number)
  return !key ? '' : m ? monthText(y, m) : key
}
/** The newest month first, a year alone after its months; the other way round when asked; without a date last. */
export const monthsInOrder = (keys: Iterable<string>, old = false) => [...keys].sort((a, b) => (!a || !b ? Number(!a) - Number(!b) : (a < b ? 1 : -1) * (old ? -1 : 1)))

// ---------------------------------------------------------------- by place

/** Towns and countries by their name, or with `distance` by what is the nearest in each; nobody knows where: last either way. */
export function placesInOrder<T extends { title: string; metres?: number }>(places: T[], { by, desc }: GridSort): T[] {
  const way = desc && ['name', 'familyName', 'distance'].includes(by) ? -1 : 1
  return [...places].sort((a, b) => {
    const none = Number(!a.title) - Number(!b.title), far = by === 'distance' ? Number(a.metres === undefined) - Number(b.metres === undefined) : 0
    return none || far || (by === 'distance' ? way * ((a.metres ?? 0) - (b.metres ?? 0)) : 0) || signRank(a.title) - signRank(b.title) || way * collator.compare(a.title, b.title)
  })
}
const AROUND = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 21_000]
/** The circle something that is so many metres away lies in, for the labels in between. */
export const circleAround = (metres: number) => 1000 * (AROUND.find((km) => metres <= km * 1000) ?? AROUND.at(-1)!)

/**
 * Files under headings of which each stands under one, with the stacks that lie there: a stack stays whole and stands
 * where the newest in it does, so that it has in it what it says. Years and months are taken apart, the headings say them.
 */
export function spread<T extends { id: string }>(list: T[], items: (string | Pile)[], keyOf: (m: T) => string): Map<string, { list: T[]; items: (string | Pile)[] }> {
  const here = new Map(list.map((m) => [m.id, m])), under = new Map<string, string>(), out = new Map<string, { list: T[]; items: (string | Pile)[] }>()
  const at = (key: string) => {
    let group = out.get(key)
    if (!group) out.set(key, (group = { list: [], items: [] }))
    return group
  }
  const walk = (items: (string | Pile)[]) => {
    for (const x of items) {
      if (typeof x === 'string') continue
      if (['year', 'month'].includes(pileKind(x.id))) {
        walk(x.items)
        continue
      }
      const ids = flat([x]).filter((id) => here.has(id))
      // too few are left of it: they stand alone
      if (ids.length < least(x)) continue
      const key = keyOf(here.get(ids[0])!)
      at(key).items.push(x)
      for (const id of ids) under.set(id, key)
    }
  }
  walk(items)
  for (const m of list) at(under.get(m.id) ?? keyOf(m)).list.push(m)
  return out
}
