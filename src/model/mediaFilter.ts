import { monthText } from '../i18n/when'
import type * as Y from 'yjs'
import { inArea, parseArea } from './area'
import { photoTest } from './eventArea'
import { eventOf } from './events'
import { mediaPage } from './facts'
import { filesHere } from './searchHere'
import type { Files } from './searchIndex'
import { matching } from './searchMatch'
import { aboutToken, EMPTY_FILTER, filteredIds, LOOSE, type Filter } from './filter'
import { identityOn } from './identities'
import { sortTime, takenAt, type Media } from './media'
import { getThing, isDeleted, kindOf, resolveWho, val } from './ops'
import { categoriesOf, parseGeo } from './places'
import { labelsOn } from './mediaLabels'
import { hasColor } from './photoColors'
import { KIND } from './schema'

/** What a note is on; both ends of a connection. */
export const noted = (doc: Y.Doc, m: Media) => {
  const t = m.props.noteOf ? getThing(doc, m.props.noteOf) : undefined
  return !t ? [] : kindOf(t) === KIND.link ? [val(t, 'from'), val(t, 'to')] : [m.props.noteOf!]
}
/** Everybody and everything on a picture (merged ones by who they are now). */
export const shownOn = (doc: Y.Doc, m: Media) => [...new Set([...m.links.map((l) => l.thing), ...noted(doc, m)].map((id) => resolveWho(doc, id)))].filter(Boolean)

/** Who made it (merged ones by who they are now, without deleted ones). */
export const makersOf = (doc: Y.Doc, m: Media) => [...new Set((m.props.madeBy ?? []).map((id) => resolveWho(doc, id)))].filter((id) => !isDeleted(getThing(doc, id)))

/** No person and no organisation is on it. */
export const isLoose = (doc: Y.Doc, m: Media) => !m.links.some((l) => ([KIND.person, KIND.org] as string[]).includes(kindOf(getThing(doc, resolveWho(doc, l.thing)))))

/** What the search looks in: the library, or this list where it is another one. */
export const filesOf = (list: Media[]): Files => {
  const here = filesHere(), known = new Set(here.list)
  return list.every((m) => known.has(m)) ? here : { list, stamp: list }
}
/** Those that have every word, by themselves or in the name of something they are linked with; and what else the search understands. */
export function searchMedia(doc: Y.Doc, list: Media[], query: string) {
  const fit = matching(doc, [], query, filesOf(list))
  return fit ? list.filter((m) => fit.has(mediaPage(m.id))) : list
}

/** The pictures the filter leaves: everyone chosen is on them or made them, as the search says (of a family: at least one is on them). */
export function filteredMedia(doc: Y.Doc, filter: Filter, list: Media[]): Media[] {
  const tests: ((m: Media, on: string[]) => boolean)[] = []
  const kinds: string[] = []
  for (const t of filter.tokens) {
    if (['text', 'query', 'like', 'stack', 'hint', 'pile'].includes(t.k)) continue
    if (t.k === 'color') tests.push((m) => hasColor(m.props.colors, t.id))
    else if (t.k === 'area') {
      const area = parseArea(t.id)
      tests.push((m) => {
        const at = m.props.geo && parseGeo(m.props.geo)
        return !!at && inArea(area, at)
      })
    } else if (t.k === 'kind') kinds.push(t.id)
    else if (t.k === 'orgCategory') tests.push((m, on) => labelsOn(doc, m).some((l) => l.id === t.id) || on.some((id) => categoriesOf(doc, getThing(doc, id)).some((c) => c.id === t.id)))
    else if (t.k === 'thing') {
      const thing = getThing(doc, t.id)
      if (kindOf(thing) === KIND.event) {
        const belongs = photoTest(doc, eventOf(t.id, thing!))
        tests.push((m) => belongs(m))
      } else tests.push((m, on) => (t.role !== 'made' && on.includes(t.id) && (t.as === undefined || identityOn(doc, m, t.id) === t.as)) || (t.role !== 'on' && t.as === undefined && makersOf(doc, m).includes(t.id)))
    } else {
      const who = new Set(aboutToken(doc, t))
      tests.push((_, on) => on.some((id) => who.has(id)))
    }
  }
  if (kinds.length) tests.push((m, on) => (kinds.includes(LOOSE) && isLoose(doc, m)) || on.some((id) => kinds.includes(kindOf(getThing(doc, id)))))
  if (filter.categories.length || filter.coreOnly) {
    const who = new Set(filteredIds(doc, { ...EMPTY_FILTER, categories: filter.categories, coreOnly: filter.coreOnly }, { map: true }))
    tests.push((_, on) => on.some((id) => who.has(id)))
  }
  const fit = matching(doc, filter.tokens, filter.query, filesOf(list))
  if (fit) tests.unshift((m) => fit.has(mediaPage(m.id)))
  const found = tests.length ? list.filter((m) => {
    const on = shownOn(doc, m)
    return tests.every((ok) => ok(m, on))
  }) : list
  return found
}

/** "Dezember 2026", or the year when nothing more is known; without a date of its own: when it was added. */
export function monthTitle(m: Media) {
  const d = takenAt(m)
  if (/^\d{4}$/.test(d)) return d
  const at = new Date(sortTime(m))
  return monthText(at.getFullYear(), at.getMonth() + 1)
}
