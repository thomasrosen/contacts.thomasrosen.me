import { areaName, areaPeople, areasCalled } from './areaNames'
import { areaInfo } from './areas/list'
import type * as Y from 'yjs'
import { number, tr } from '../i18n'
import { MONTH_NAMES, MONTHS_IN, WEEKDAYS } from '../i18n/when'
import { formatPartialDate, parseDateParts } from './period'
import { isLeaf, isWord, nearOf, readFormal, type Leaf, type Query, type SearchKind } from './searchLanguage'
import { WEEK } from './searchDates'
import { nameOfWord, wordText } from './words'

/*
 * What a search asks for, in words: on the chips, and as text when one of them is tapped. The words are
 * such that the rules read the same out of them again.
 */

export const KIND_NAMES: Record<SearchKind, string> = {
  person: tr('common.persons'), org: tr('common.orgs'), place: tr('common.places'), event: tr('common.events'), task: tr('common.tasks'), fact: tr('common.facts'), topic: tr('common.things'),
  photo: tr('common.photos'), video: tr('searchSays.videos'), audio: tr('searchSays.audio'), pdf: tr('searchSays.pdfs'), table: tr('searchSays.tables'), text: tr('searchSays.texts'), note: tr('searchSays.notes'), document: tr('common.documents'),
  birthday: tr('days.birthdays'), anniversary: tr('days.anniversaries'), death: tr('days.deaths'), holiday: tr('searchSays.holidays'),
}
const IS: Record<string, string> = { core: tr('searchSays.core'), trash: tr('search.trash'), unassigned: tr('filter.unassigned') }
const SORTS: Record<string, string> = { name: tr('searchSays.sort-name'), last: tr('searchSays.sort-last'), changed: tr('searchSays.sort-changed'), added: tr('searchSays.sort-added'), relevant: tr('searchSays.sort-relevant'), newest: tr('searchSays.sort-newest'), oldest: tr('searchSays.sort-oldest') }

const seasons: [string, string][] = [['03..05', tr('searchSays.spring')], ['06..08', tr('searchSays.summer')], ['09..11', tr('searchSays.autumn')], ['12..02', tr('searchSays.winter')]]
function pointText(v: string): string {
  const [day, clock] = v.split('T')
  if (/^--\d\d$/.test(day)) return MONTH_NAMES[Number(day.slice(2)) - 1]
  const said = formatPartialDate(parseDateParts(day))
  return clock ? tr('searchSays.at-time', { day: said, time: clock.includes(':') ? clock : `${clock}:00` }) : said
}
/** "2020 bis 2023", "seit 2023", "im Mai", "jeden Montag" */
export function dateText(v: string): string {
  const weekday = WEEK.indexOf(v)
  if (weekday >= 0) return tr('searchSays.every', { x: WEEKDAYS[weekday] })
  const [a, b] = v.split('..')
  if (b === undefined) return /^--\d\d$/.test(a) ? tr('searchSays.in-month', { x: MONTHS_IN[Number(a.slice(2)) - 1] }) : a.startsWith('--') ? tr('searchSays.on-day', { x: pointText(a) }) : pointText(a)
  const same = a.slice(0, 4) === b.slice(0, 4) || (a.slice(5) === '12' && Number(b.slice(0, 4)) === Number(a.slice(0, 4)) + 1), months = a.startsWith('--') ? `${a.slice(2)}..${b.slice(2)}` : a.length === 7 && b.length === 7 && same ? `${a.slice(5)}..${b.slice(5)}` : ''
  const season = seasons.find(([m]) => m === months)
  if (season) return a.startsWith('--') ? tr('searchSays.every-season', { x: season[1] }) : tr('searchSays.season-of', { x: season[1], year: a.slice(0, 4) })
  if (!a || !b) return a ? tr('searchSays.since', { x: pointText(a) }) : tr('searchSays.until', { x: pointText(b) })
  if (a.includes('T') && a.slice(0, 10) === b.slice(0, 10)) return tr('searchSays.between-times', { day: pointText(a.slice(0, 10)), from: clockOf(a), to: clockOf(b) })
  return tr('searchSays.from-to', { a: pointText(a), b: pointText(b) })
}
const clockOf = (v: string) => (v.slice(11).includes(':') ? v.slice(11) : `${v.slice(11)}:00`)
const UNITS: Record<string, string> = { min: tr('searchSays.minutes'), h: tr('searchSays.hours'), s: tr('searchSays.seconds'), km: 'km', m: 'm' }
const measure = (v: string) => {
  const [, sign, n, unit] = /^([<>])([\d.]+)(\w+)$/.exec(v)!
  return `${sign} ${number(Number(n))} ${UNITS[unit] ?? unit}`
}
const nameText = (v: string) => (v.includes('..') ? tr('searchSays.letters', { a: v.split('..')[0], b: v.split('..')[1] }) : v)

function leafText(doc: Y.Doc | undefined, { key, values }: Leaf): string {
  const or = (list: string[]) => list.join(` ${tr('searchSays.or')} `), name = () => or(values)
  const quote = (v: string) => (/^\p{Lu}/u.test(v) ? v : tr('common.quoted', { x: v }))
  const names = () => or(values.map(quote))
  const dates = () => or(values.map(dateText))
  switch (key) {
    case 'kind': return or(values.map((v) => KIND_NAMES[v as SearchKind] ?? v))
    case 'is': return or(values.map((v) => IS[v] ?? v))
    case 'format': return or(values.map((v) => v.toUpperCase()))
    case 'with': return tr('searchSays.with', { x: or(values.map((v) => (v.includes('=') ? tr('searchSays.with-as', { x: v.split('=')[0], as: v.split('=')[1] }) : quote(v)))) })
    case 'made': return tr('searchSays.made', { x: names() })
    case 'about': return tr('searchSays.about', { x: names() })
    case 'only': return values.map((v) => `@${v}`).join(` ${tr('searchSays.or')} `)
    case 'family': return tr('filter.family-of', { name: names() })
    case 'links': return tr('filter.connections-of', { name: names() })
    case 'rel': return or(values.map((v) => {
      const at = v.indexOf('='), says = v.slice(0, at)
      return `${doc ? wordText(doc, nameOfWord(doc, says)) : says} ${v.slice(at + 1)}`
    }))
    case 'name': return tr('searchSays.name', { x: or(values.map(nameText)) })
    case 'first': return tr('searchSays.first', { x: or(values.map(nameText)) })
    case 'last': return tr('searchSays.last', { x: or(values.map(nameText)) })
    case 'in': return tr('searchSays.in', { x: names() })
    case 'lives': return tr('searchSays.lives', { x: names() })
    case 'near': return or(values.map((v) => {
      const { place, sign, metres } = nearOf(v), far = metres < 1000 ? `${metres} m` : `${number(metres / 1000)} km`
      const x = place === 'me' ? tr('searchSays.me') : place
      return sign === '<' ? tr('searchSays.near', { far, x }) : tr('searchSays.far', { far, x })
    }))
    case 'date': return dates()
    case 'born': return tr('searchSays.born', { x: dates() })
    case 'died': return tr('searchSays.died', { x: dates() })
    case 'added': return tr('searchSays.added', { x: dates() })
    case 'changed': return tr('searchSays.changed', { x: dates() })
    case 'age': return or(values.map((v) => (v.includes('..') ? tr('searchSays.age-range', { a: v.split('..')[0], b: v.split('..')[1] }) : tr('searchSays.age', { x: v.replace(/^([<>])/, '$1 ') }))))
    case 'size': case 'length': return or(values.map(measure))
    case 'label': return values.map((v) => `#${v}`).join(` ${tr('searchSays.or')} `)
    case 'color': return name()
    case 'area': {
      const areas = values.map((v) => {
        const [id] = doc ? areasCalled(doc, v) : []
        return doc && id ? areaInfo(doc, id) : v
      })
      const names = doc && areas.length === 1 && typeof areas[0] !== 'string' && areaPeople(doc, areas[0])
      return names ? tr('searchSays.area-of', { names }) : tr('searchSays.area', { x: or(areas.map((a) => (doc && typeof a !== 'string' ? areaName(doc, a) : String(a)))) })
    }
    case 'sort': return SORTS[values[0]] ?? values[0]
  }
}
export function sayQuery(doc: Y.Doc | undefined, q: Query, inside = false): string {
  if (isWord(q)) return q.exact ? tr('common.quoted', { x: q.word }) : q.word
  if (isLeaf(q)) return leafText(doc, q)
  if ('not' in q) return tr('searchSays.not', { x: sayQuery(doc, q.not, true) })
  const s = 'and' in q ? q.and.map((x) => sayQuery(doc, x, true)).join(' ') : q.or.map((x) => sayQuery(doc, x, true)).join(` ${tr('searchSays.or')} `)
  return inside ? `(${s})` : s
}
/** A formal version in words; what is none stays as it is. */
export function describe(doc: Y.Doc | undefined, formal: string): string {
  const q = readFormal(formal)
  return q ? sayQuery(doc, q) : formal
}
