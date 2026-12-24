/*
 * What the timeline shows: every connection that has a beginning or an end, as long as it lasted, and
 * the day everyone was born. How exactly a date is known goes along ("2019", "2019-04", `approx`).
 */
import type * as Y from 'yjs'
import type { CalendarEvent, CalendarPerson, CalendarSource } from '@/components/calendar/lib/types'
import { EMPTY_FILTER, filterActive, filteredIds, filteredLinks, type Filter } from './filter'
import { categoryOf, dateVal, dateWithLabel, displayName, getThing, kindOf, linkApprox, linkEnded, liveCategories, liveThings, propValue, UNSET_CATEGORY, val, type Link } from './ops'
import { approxOf, approxString, formatPeriod, parseApprox, parsePartialDate, type Approx } from './period'
import { KIND } from './schema'

export const BIRTHS = 'births'
/** 1604 is Apple's marker for "year left out" */
const NO_YEAR = 1604

/** A date with how inexact it is, as the timeline takes it; undefined if its year isn't known. */
function known(value: string, approx: Approx | undefined) {
  const p = parsePartialDate(value)
  if (!p || p.y === NO_YEAR) return undefined
  return { p, iso: value.trim().slice(0, p.d ? 10 : p.m ? 7 : 4), approx: approxString(approxOf(approx ?? { later: 0, earlier: 0 }, p)) }
}

/** Someone as the timeline names them; organisations have no shorter name. */
function named(doc: Y.Doc, id: string): CalendarPerson {
  const t = getThing(doc, id)
  return { id, name: displayName(t), short: kindOf(t) === KIND.org ? undefined : val(t, 'givenName') || displayName(t) }
}

function connection(doc: Y.Doc, l: Link): CalendarEvent | undefined {
  const approx = linkApprox(l), start = known(dateVal(l.t, 'start'), approx.start), end = known(dateVal(l.t, 'end'), approx.end)
  const begin = start ?? end
  if (!begin) return undefined
  // in the order in which it is read: who works, then where
  const [a, b] = l.dir === 'ba' ? [l.to, l.from] : [l.from, l.to]
  const c = categoryOf(doc, l.category), names = [named(doc, a), named(doc, b)]
  return {
    id: l.id,
    calendar: l.category,
    title: names.map((n) => n.name).join(' – '),
    names,
    start: begin.iso,
    startApprox: start?.approx,
    openStart: !start,
    end: end?.iso,
    endApprox: end?.approx,
    // an end without its year is one too
    ongoing: !dateVal(l.t, 'end').trim(),
    note: [[(linkEnded(l) && c.labelPast) || c.label, val(l.t, 'role')].filter(Boolean).join(', '), formatPeriod(dateVal(l.t, 'start'), dateVal(l.t, 'end'), approx)].filter(Boolean).join('\n'),
  }
}

export type Lifelines = { items: CalendarEvent[]; groups: CalendarSource[]; /** Who is connected by an entry, or was born. */ who: Map<string, string[]> }

/** `births`: how their group is called; `filter`: only births of the people it leaves, and what they are connected by. */
export function lifelines(doc: Y.Doc, births: CalendarSource, filter: Filter = EMPTY_FILTER): Lifelines {
  const only = filterActive(filter) ? new Set(filteredIds(doc, filter, { map: true })) : null
  const items: CalendarEvent[] = [], who = new Map<string, string[]>()
  for (const [id, t] of liveThings(doc, KIND.person)) {
    if (only && !only.has(id)) continue
    const p = dateWithLabel(t, 'Geburtstag')?.[1], date = p && known(propValue(p), parseApprox(p.get('approx') as string))
    if (!date) continue
    items.push({ id, calendar: births.id, title: displayName(t), names: [named(doc, id)], start: date.iso, startApprox: date.approx, moment: true })
    who.set(id, [id])
  }
  for (const l of filteredLinks(doc, filter)) {
    if (only && !only.has(l.from) && !only.has(l.to)) continue
    const e = connection(doc, l)
    if (!e) continue
    items.push(e)
    who.set(l.id, [l.from, l.to])
  }
  const used = new Set(items.map((i) => i.calendar))
  const kinds = [...liveCategories(doc), categoryOf(doc, UNSET_CATEGORY)].filter((c, i, all) => used.has(c.id) && all.findIndex((x) => x.id === c.id) === i)
  return { items, who, groups: [...(used.has(births.id) ? [births] : []), ...kinds.map((c) => ({ id: c.id, name: c.label, color: c.color }))] }
}
