import type * as Y from 'yjs'
import { addressLines, hasParts, linesToText, partsOf } from './address'
import { clockText } from '../i18n/when'
import { dateInWords, type OwnDate } from './dates'
import { experienceGroups } from './experience'
import { addressTypeOf, adrPeriod, categoryOf, collator, dateVal, dateWithLabel, displayName, getThing, isDepartment, isLive, isPassing, kindOf, linkApprox, linkEnded, linkLabel, propEnded, propsOf, propValue, townOf, val, type AddressType, type Link } from './ops'
import { orgsAbove } from './orgTree'
import { comparePeriods, formatPeriod, localDay, parseApprox, parsePartialDate, periodSortKey, type PartialDate } from './period'
import { linkedPlace, labelKey, orgAddress, orgOf, personLabels } from './places'
import { KIND, type YProp, type YThing } from './schema'
import { wordText } from './words'

/*
 * What ties a person to places and organisations, put in order so that their page stays short:
 *
 * - their CV: where they lived, worked and were a member, from birth to death. The page only shows
 *   what holds now, where they were born and when they died; the rest opens on its own
 * - everything else by what it is to them ("Visited", "Want to go", a label of one's own): the page
 *   only names the towns. Where their device was (live.ts) is one of these, the latest first
 *
 * Each opens as a list next to the map, which then shows nothing else (lifeSpots in onMap.ts).
 */

export type LifeEntry = {
  /** of the address, the connection or the date */
  id: string
  kind: 'address' | 'org' | 'born' | 'died'
  /** what it is to them, as it is kept ("Lived"); '' for connections */
  label: string
  /** the address itself */
  adr?: YProp
  /** the organisation it is about, and how they are connected with it */
  org?: string
  link?: Link
  /** the birthday or the day of death */
  date?: YProp
  period: string
  /** how old they were */
  note?: string
  /** it holds now */
  now: boolean
}
/** The CV, or one of the other groups by the key of its label. */
export const CV = 'cv'
export type LifeGroup = { key: string; label: string; mark: string; entries: LifeEntry[]; /** those they were in most first */ towns: string[] }
export type Life = {
  /** where they live and work now, where they were born, when they died */
  home?: LifeEntry
  work: LifeEntry[]
  born?: LifeEntry
  died?: LifeEntry
  /** all of it, the newest first */
  cv: LifeEntry[]
  groups: LifeGroup[]
}

const str = (p: YProp | undefined, k: string) => String(p?.get(k) ?? '').trim()

// ---------------------------------------------------------------- towns

/** Where an address is, also one that only links to a place or an organisation. */
export function townAt(doc: Y.Doc, p: YProp) {
  if (hasParts(partsOf(p))) return townOf(p)
  const at = linkedPlace(doc, p), org = orgAddress(getThing(doc, p.get('org') as string | undefined))
  if (at) return townOf(p, at.parts)
  if (org) return townOf(org, hasParts(partsOf(org)) ? undefined : linkedPlace(doc, org)?.parts)
  const text = propValue(p).trim()
  return townOf(p) || (p.get('place') || p.get('org') || /\d/.test(text) ? '' : text)
}

const at = (d: PartialDate) => Date.UTC(d.y, (d.m ?? 1) - 1, d.d ?? 1)
/** How long somebody was there, in days; 0 when nobody knows. A visit without an end was one day. */
function days(p: YProp, type: AddressType) {
  const start = parsePartialDate(str(p, 'start')), end = parsePartialDate(str(p, 'end'))
  if (!start) return 0
  const last = end ? at(end) : isPassing(type) ? at(start) : Date.now()
  return Math.max(1, (last - at(start)) / 86_400_000)
}

/** The towns of these addresses once each, first where somebody was longest, then most often. */
export function townsOf(doc: Y.Doc, all: YProp[]): { name: string; at: YProp[] }[] {
  const towns = new Map<string, { name: string; days: number; at: YProp[] }>()
  for (const p of all) {
    const name = townAt(doc, p)
    if (!name) continue
    const t = towns.get(name.toLowerCase()) ?? { name, days: 0, at: [] }
    towns.set(name.toLowerCase(), t)
    t.days += days(p, addressTypeOf(doc, p.get('label')))
    t.at.push(p)
  }
  return [...towns.values()].sort((a, b) => b.days - a.days || b.at.length - a.at.length || collator.compare(a.name, b.name))
}

// ---------------------------------------------------------------- which address counts

const HOME = /^(privat|home|zu ?hause|wohnung)$/i
/** An address without a label, or with one of a phone's, is where they live. */
const isHome = (type: AddressType, label: string) => type === 'home' || (!type && (!label || HOME.test(label)))

/** Those that hold now, the latest first. */
function holding(doc: Y.Doc, all: YProp[]) {
  const today = new Date().toISOString().slice(0, 10)
  return all
    .map((p, i) => ({ p, i, type: addressTypeOf(doc, p.get('label')), start: str(p, 'start').replace(/-XX.*$/, '') }))
    .filter((x) => !propEnded(x.p) && !(x.start > today.slice(0, x.start.length)))
    .sort((a, b) => (a.start === b.start ? b.i - a.i : a.start < b.start ? 1 : -1))
}
/** Of a person's addresses the one where they live and the one where they work now; the latest when there are several. */
export function homeAndWork(doc: Y.Doc, all: YProp[]): { home?: YProp; work?: YProp } {
  const now = holding(doc, all)
  const home = now.find((x) => isHome(x.type, str(x.p, 'label'))) ?? now.find((x) => !x.type)
  return { home: home?.p, work: now.find((x) => x.type === 'work')?.p }
}
/** Every address where a person lives or works now; none once they have died. */
export function currentAddresses(doc: Y.Doc, person: YThing | undefined): Set<YProp> {
  const died = dateWithLabel(person, 'Todestag')?.[1], all = propsOf(person, 'adr').map(([, p]) => p)
  if (died && propValue(died).trim()) return new Set()
  const { home } = homeAndWork(doc, all)
  return new Set([...holding(doc, all).filter((x) => x.type === 'work' || isHome(x.type, str(x.p, 'label'))).map((x) => x.p), ...(home ? [home] : [])])
}

// ---------------------------------------------------------------- all of it

const BORN = /born|geboren|geburt/i, DIED = /died|gestorben|tod/i
const JOBS = ['works-at', 'worked-at'], JOB = /arbeit|work/i
const isJob = (doc: Y.Doc, l: Link) => JOBS.includes(l.category) || JOB.test(categoryOf(doc, l.category).name)
const isOver = (l: Link) => l.category === 'worked-at' || linkEnded(l)

/** Birth or death: the day somebody noted, and the address that says where. */
function dayOf(doc: Y.Doc, person: string, kind: 'born' | 'died', address: [string, YProp] | undefined): LifeEntry | undefined {
  const t = getThing(doc, person)
  const own = (label: string): OwnDate | undefined => {
    const [id, p] = dateWithLabel(t, label) ?? []
    return p && propValue(p).trim() ? { id: id!, label, value: propValue(p), approx: parseApprox(str(p, 'approx'), label === 'Todestag' ? -1 : 1) } : undefined
  }
  const birth = own('Geburtstag'), death = own('Todestag'), day = kind === 'born' ? birth : death
  if (!day && !address) return undefined
  const words = day && dateInWords(day, [birth, death].filter((d) => !!d))
  return {
    id: address?.[0] ?? day!.id,
    kind,
    label: str(address?.[1], 'label'),
    adr: address?.[1],
    org: address && orgOf(doc, address[1]),
    date: day && dateWithLabel(t, day.label)![1],
    period: words?.date || (address ? formatPeriod(str(address[1], 'start'), str(address[1], 'end')).split(' – ')[0] : ''),
    note: kind === 'died' ? words?.note : undefined,
    now: false,
  }
}

const periodOf = (e: LifeEntry): [string, string] => (e.link ? [dateVal(e.link.t, 'start'), dateVal(e.link.t, 'end')] : [str(e.adr, 'start'), str(e.adr, 'end')])
const newestFirst = (a: LifeEntry, b: LifeEntry) => comparePeriods(periodSortKey(...periodOf(a)), periodSortKey(...periodOf(b)))

/** Day and time the app wrote down a live location; only the day where somebody changed it since. */
function seenAt(doc: Y.Doc, p: YProp) {
  const at = Number(p.get('createdAt')) || 0
  return at && localDay(at) === str(p, 'start') ? `${adrPeriod(doc, p)}, ${clockText(at)}` : adrPeriod(doc, p)
}
const madeAt = (e: LifeEntry) => Number(e.adr?.get('createdAt')) || 0

export function lifeOf(doc: Y.Doc, person: string): Life {
  const all = propsOf(getThing(doc, person), 'adr').filter(([, p]) => propValue(p).trim() || hasParts(partsOf(p)) || p.get('place') || p.get('org'))
  const { home, work } = homeAndWork(doc, all.map(([, p]) => p))
  const birthplace = all.find(([, p]) => addressTypeOf(doc, p.get('label')) === 'origin' && BORN.test(str(p, 'label')))
  const deathplace = all.find(([, p]) => addressTypeOf(doc, p.get('label')) === 'origin' && DIED.test(str(p, 'label')))
  const born = dayOf(doc, person, 'born', birthplace), died = dayOf(doc, person, 'died', deathplace)
  const alive = !died

  const cv: LifeEntry[] = [], others = new Map<string, LifeEntry[]>()
  // their work address says where a job is that is known as a connection too
  const orgs = experienceGroups(doc, person).flatMap((g) => g.entries), workplaces = new Map<string, [string, YProp]>()
  for (const [id, p] of all) {
    if (id === birthplace?.[0] || id === deathplace?.[0]) continue
    const label = str(p, 'label'), type = addressTypeOf(doc, label), org = orgOf(doc, p)
    const e: LifeEntry = { id, kind: 'address', label, adr: p, org, period: type === 'live' ? seenAt(doc, p) : adrPeriod(doc, p), now: alive && (p === home || p === work) }
    if (type === 'work' && org && !workplaces.has(org) && orgs.some((x) => x.org === org)) workplaces.set(org, [id, p])
    else if (p === home || type === 'work' || type === 'origin' || isHome(type, label)) cv.push(e)
    else others.set(labelKey(label), [...(others.get(labelKey(label)) ?? []), e])
  }
  for (const { org, l } of orgs)
    cv.push({ id: l.id, kind: 'org', label: '', adr: workplaces.get(org)?.[1], org, link: l, period: formatPeriod(dateVal(l.t, 'start'), dateVal(l.t, 'end'), linkApprox(l)), now: alive && !isOver(l) })
  // what holds now first, then what has a time, then the rest
  const rank = (e: LifeEntry) => (e.now ? 0 : periodOf(e).some(Boolean) ? 1 : 2)
  cv.sort((a, b) => rank(a) - rank(b) || newestFirst(a, b))

  const labels = personLabels(doc), order = (key: string) => labels.findIndex((l) => l.key === key)
  const groups = [...others].sort(([a], [b]) => order(a) - order(b)).map(([key, entries]): LifeGroup => {
    const { label, mark } = labels[order(key)] ?? { label: entries[0].label, mark: '' }
    if (addressTypeOf(doc, label) === 'live') {
      entries.sort((a, b) => str(b.adr, 'start').localeCompare(str(a.adr, 'start')) || madeAt(b) - madeAt(a))
      return { key, label, mark, entries, towns: [...new Set(entries.map((e) => townAt(doc, e.adr!)).filter(Boolean))] }
    }
    const towns = townsOf(doc, entries.map((e) => e.adr!)), place = new Map(towns.flatMap((t, i) => t.at.map((p) => [p, i] as const)))
    // together what is in one town
    const by = (e: LifeEntry) => place.get(e.adr!) ?? Infinity
    return { key, label, mark, entries: entries.sort((a, b) => (by(a) === by(b) ? newestFirst(a, b) : by(a) - by(b))), towns: towns.map((t) => t.name) }
  })
  const jobs = alive ? cv.filter((e) => e.now && e.link && isJob(doc, e.link)) : []
  return {
    home: cv.find((e) => e.adr === home && e.kind === 'address' && e.now),
    work: [...jobs, ...cv.filter((e) => e.adr === work && e.kind === 'address' && e.now && work !== home)],
    born,
    died,
    cv: [...(died ? [died] : []), ...cv, ...(born ? [born] : [])],
    groups,
  }
}

/** What one list shows. */
export const entriesOfLife = (life: Life, of: string): LifeEntry[] => (of === CV ? life.cv : (life.groups.find((g) => g.key === of)?.entries ?? []))

/** The address that says where it is: their own, else the one of the organisation, or of the one it belongs to. */
export function whereOf(doc: Y.Doc, e: LifeEntry): YProp | undefined {
  if (e.adr && (hasParts(partsOf(e.adr)) || linkedPlace(doc, e.adr))) return e.adr
  if (!e.org) return e.adr
  for (const org of [e.org, ...orgsAbove(doc, e.org)]) {
    const adr = orgAddress(getThing(doc, org))
    if (adr) return adr
  }
  return e.adr
}

/** What stands in its line: a name, what it is, and where. */
export function lifeText(doc: Y.Doc, e: LifeEntry): { title: string; what: string; where: string } {
  const spot = whereOf(doc, e), town = spot ? townAt(doc, spot) : ''
  // a department says little without what it is part of
  const above = e.org && isDepartment(getThing(doc, e.org)) ? orgsAbove(doc, e.org).slice(0, 1) : []
  const org = e.org ? [e.org, ...above].map((x) => displayName(getThing(doc, x))).join(', ') : ''
  if (e.link) {
    const viewer = kindOf(getThing(doc, e.link.from)) === KIND.org ? e.link.to : e.link.from
    const role = wordText(doc, val(e.link.t, 'role').trim()), kind = linkLabel(categoryOf(doc, e.link.category), e.link, viewer).text
    return { title: role || org, what: role ? org : kind, where: town }
  }
  // where a device was has no name: the street says more than the town alone
  const street = e.adr && isLive(e.adr) ? linesToText(addressLines(partsOf(e.adr)).slice(0, 1)) : ''
  const name = org || (e.adr && (propValue(e.adr).trim() || street || linkedPlace(doc, e.adr)?.name)) || ''
  return { title: name || town, what: e.kind === 'address' ? wordText(doc, e.label) : '', where: name && name !== town ? town : '' }
}

/** The icon of what it is to them: of its label, for birth and death also without an address. */
export function lifeMark(doc: Y.Doc, e: LifeEntry): string {
  const labels = personLabels(doc), of = labels.find((l) => (e.label ? l.key === labelKey(e.label) : e.kind === l.id?.replace('address-label-', '')))
  return of?.mark ?? ''
}
