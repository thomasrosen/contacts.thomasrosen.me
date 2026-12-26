import { monthText } from '../i18n/when'
import type * as Y from 'yjs'
import { inArea, parseArea } from './area'
import { photoTest } from './eventArea'
import { eventOf } from './events'
import { aboutToken, EMPTY_FILTER, filteredIds, LOOSE, type Filter } from './filter'
import { identityOn } from './identities'
import { sortTime, takenAt, type Media } from './media'
import { searchTexts } from './mediaText'
import { displayName, getThing, isDeleted, kindOf, resolveWho } from './ops'
import { MONTH_NAMES } from './period'
import { categoriesOf, parseGeo } from './places'
import { hasWord, shows } from './photoLook'
import { KIND } from './schema'
import { fold } from './text'

/** Everybody and everything on a picture (merged ones by who they are now). */
export const shownOn = (doc: Y.Doc, m: Media) => [...new Set(m.links.map((l) => resolveWho(doc, l.thing)))].filter(Boolean)

/** Who made it (merged ones by who they are now, without deleted ones). */
export const makersOf = (doc: Y.Doc, m: Media) => [...new Set((m.props.madeBy ?? []).map((id) => resolveWho(doc, id)))].filter((id) => !isDeleted(getThing(doc, id)))

/** No person and no organisation is on it. */
export const isLoose = (doc: Y.Doc, m: Media) => !m.links.some((l) => ([KIND.person, KIND.org] as string[]).includes(kindOf(getThing(doc, resolveWho(doc, l.thing)))))

/** Everything a picture can be found by. */
function textOf(doc: Y.Doc, m: Media) {
  const [y, mo] = takenAt(m).split('-')
  return [m.props.title ?? '', m.props.note ?? '', m.name, m.props.camera?.model ?? '', m.props.camera?.make ?? '', y ?? '', mo ? (MONTH_NAMES[Number(mo) - 1] ?? '') : '', ...shownOn(doc, m).map((id) => displayName(getThing(doc, id)))]
}
/** Whether every word is in what is known about it, on it to be seen, or in what is written or said in it. */
function finder(doc: Y.Doc, query: string) {
  const words = fold(query).split(/\s+/).filter(Boolean), inside = searchTexts(query)
  return (m: Media) => {
    if (inside.has(m.id)) return true
    const text = fold(textOf(doc, m).join(' \n'))
    return words.every((w) => text.includes(w) || shows(m, w))
  }
}
export const searchMedia = (doc: Y.Doc, list: Media[], query: string) => (query.trim() ? list.filter(finder(doc, query)) : list)

/** The pictures the filter leaves: everyone chosen is on them or made them, as the search says (of a family: at least one is on them). */
export function filteredMedia(doc: Y.Doc, filter: Filter, list: Media[]): Media[] {
  const tests: ((m: Media, on: string[]) => boolean)[] = []
  const kinds: string[] = [], orgCategories: string[] = []
  for (const t of filter.tokens) {
    if (t.k === 'text') tests.push(finder(doc, t.id))
    else if (t.k === 'seen') tests.push((m) => hasWord(m, t.id))
    else if (t.k === 'area') {
      const area = parseArea(t.id)
      tests.push((m) => {
        const at = m.props.geo && parseGeo(m.props.geo)
        return !!at && inArea(area, at)
      })
    } else if (t.k === 'kind') kinds.push(t.id)
    else if (t.k === 'orgCategory') orgCategories.push(t.id)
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
  if (orgCategories.length) tests.push((_, on) => on.some((id) => categoriesOf(doc, getThing(doc, id)).some((c) => orgCategories.includes(c.id))))
  if (filter.categories.length || filter.coreOnly) {
    const who = new Set(filteredIds(doc, { ...EMPTY_FILTER, categories: filter.categories, coreOnly: filter.coreOnly }, { map: true }))
    tests.push((_, on) => on.some((id) => who.has(id)))
  }
  const found = tests.length ? list.filter((m) => {
    const on = shownOn(doc, m)
    return tests.every((ok) => ok(m, on))
  }) : list
  return searchMedia(doc, found, filter.query)
}

/** "Dezember 2026", or the year when nothing more is known; without a date of its own: when it was added. */
export function monthTitle(m: Media) {
  const d = takenAt(m)
  if (/^\d{4}$/.test(d)) return d
  const at = new Date(sortTime(m))
  return monthText(at.getFullYear(), at.getMonth() + 1)
}
