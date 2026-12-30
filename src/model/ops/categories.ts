import * as Y from 'yjs'
import { tr } from '../../i18n'
import { mutedOf } from '../colors'
import { liveLinks, dirFor, type Link } from './links'
import { parseApprox, type PeriodApprox } from '../period'
import { DEFAULT_CATEGORIES, KIND, PALETTE, getRoots, type YThing, type Direction, type YProp } from '../schema'
import { wordText } from '../words'
import { val, getThing, isDeleted, kindOf, liveThings, createThing, setVal, dateVal, dateOf } from './things'

// ---------------------------------------------------------------- categories

/** What may stand on one side of a connection. */
export type EndKind = 'person' | 'org'
export const END_KINDS: EndKind[] = ['person', 'org']

/** The part of a category another one shows when it refers to it (its reverse). */
export type CategoryRef = { id: string; label: string; labelPast: string; color: string; vcard?: string }

/**
 * Type of a category (stored as `categoryType`): fixed values that code can rely on instead of a
 * category's id or name. Several categories may share one.
 * About family, between persons:
 * - couple: a pair ("ist zusammen mit", "ist verheiratet mit")
 * - relative: related, without saying how ("ist verwandt mit")
 * - sibling: siblings
 * - parent / child: directed only, the start is the parent / the child of the end
 * About structure, between organisations (see orgTree.ts):
 * - part-of / umbrella: directed only, the start is below / above the end
 * - together: they have to do with each other, neither is above the other
 */
export type CategoryType = 'couple' | 'relative' | 'sibling' | 'parent' | 'child' | 'part-of' | 'umbrella' | 'together'
export const CATEGORY_TYPES: CategoryType[] = ['couple', 'relative', 'sibling', 'parent', 'child', 'part-of', 'umbrella', 'together']
/** Shown in the app (stored are the English keys). */
export const CATEGORY_TYPE_LABELS: Record<CategoryType, string> = { couple: tr('thing.type-couple'), relative: tr('thing.type-relative'), sibling: tr('thing.type-sibling'), parent: tr('thing.type-parent'), child: tr('thing.type-child'), 'part-of': tr('thing.type-part-of'), umbrella: tr('thing.type-umbrella'), together: tr('thing.type-together') }
const DIRECTED_TYPES: CategoryType[] = ['parent', 'child', 'part-of', 'umbrella']
const OPPOSITE_TYPE: Partial<Record<CategoryType, CategoryType>> = { parent: 'child', child: 'parent', 'part-of': 'umbrella', umbrella: 'part-of' }
/** What a type connects, start and end: organisations for the structure ones, else persons. */
const typeEnds = (k: CategoryType): EndKind[] => (k === 'part-of' || k === 'umbrella' || k === 'together' ? ['org', 'org'] : ['person', 'person'])
/** Whether a category may have this type; with its start and end (empty = anything), also whether they allow it. */
export const categoryTypeFits = (k: CategoryType, directed: boolean, ...sides: EndKind[][]) =>
  (directed || !DIRECTED_TYPES.includes(k)) && sides.every((s, i) => !s.length || s.includes(typeEnds(k)[i]))

/**
 * A kind of connection.
 * - color = the chosen (vivid) colour, used when highlighted; muted = generated quiet variant
 * - label: while it lasts ("datet", "ist zusammen mit"); labelPast: once it has ended ("hat gedatet", "ist Ex von")
 * - directed: "A ist Elternteil von B" is not the same as "B ist Elternteil von A". Undirected ones
 *   ("ist verwandt mit") read the same from both sides, their links are always stored as 'both'.
 * - reverse: for a directed one, the category it is when read from the other end ("ist Kind von"
 *   for "ist Elternteil von"). A category of its own, with its own names and colour; the two point
 *   at each other.
 * - fromKinds / toKinds: what may stand at the start and at the end; empty = anything (undirected:
 *   both sides = fromKinds)
 * - type: see CategoryType
 */
export type CategoryInfo = {
  id: string
  label: string
  labelPast: string
  color: string
  muted: string
  /** a symbol (model/symbolNames.ts), shown in its colour; most have none */
  icon: string
  vcard?: string
  /** what `label` and `labelPast` are kept as; everything that compares goes by it */
  name: string
  namePast: string
  directed: boolean
  reverse?: CategoryRef
  /** its type, if any (see CategoryType) */
  type?: CategoryType
  fromKinds: EndKind[]
  toKinds: EndKind[]
  deleted: boolean
}

const kindsOf = (s: string): EndKind[] => END_KINDS.filter((k) => s.split(',').map((x) => x.trim()).includes(k))

const GREY = '#94a3b8'
/** Those every address book has, as they are stored. */
const STANDARD = new Map(DEFAULT_CATEGORIES.map((c, i) => [c.id, { label: c.label, color: c.color, order: String(100 + i), vcard: c.vcard, directed: c.directed ? '1' : '0', fromKinds: c.from.join(','), toKinds: (c.to ?? c.from).join(','), labelPast: c.labelPast, reverse: c.reverse, categoryType: c.type } as Record<string, string | undefined>]))
/**
 * What a category says. It lies in areas like everything else, so whoever looks may have only its empty shell:
 * one every address book has then says what the code knows of it, of any other nothing is known (`hidden`).
 */
function readCat(id: string, t: YThing | undefined) {
  const own = (key: string) => val(t, key), empty = !!t && !own('label') && !own('colorProminent') && !own('color')
  const code = t && (empty || !own('directed')) ? STANDARD.get(id) : undefined
  const of = (key: string) => own(key) || code?.[key] || ''
  return { of, color: of('colorProminent') || of('color') || GREY, hidden: empty && !code, gone: !t || !!t.get('deletedAt') }
}

/**
 * Stands in a connection's `category` as long as nobody said what kind it is: it only says that
 * two people have to do with each other, so it counts for nothing (family tree, relations …).
 */
export const UNSET_CATEGORY = 'unset'
/** One nothing is known of: only that there is a connection. */
const unknown = (id: string): CategoryInfo => ({ id, label: tr('thing.connected'), labelPast: tr('thing.connected-past'), name: '', namePast: '', color: GREY, muted: mutedOf(GREY), icon: '', directed: false, fromKinds: [], toKinds: [], deleted: false })

export function categoryOf(doc: Y.Doc, id: string): CategoryInfo {
  if (id === UNSET_CATEGORY) return unknown(id)
  const t = getThing(doc, id)
  const { of, color, hidden, gone } = readCat(id, t)
  if (!t) return { id, label: id, labelPast: '', name: id, namePast: '', color, muted: mutedOf(color), icon: '', directed: false, fromKinds: [], toKinds: [], deleted: true }
  if (hidden) return { ...unknown(id), deleted: gone }
  // older categories got these fields written once (src/model/categoryFields.ts)
  const directed = of('directed') === '1'
  const fromKinds = kindsOf(of('fromKinds'))
  const toKinds = kindsOf(of('toKinds'))
  const rid = of('reverse')
  const r = rid && rid !== id ? readCat(rid, getThing(doc, rid)) : undefined
  const reverse = directed && r && !r.gone && !r.hidden ? { id: rid, label: wordText(doc, r.of('label')) || rid, labelPast: wordText(doc, r.of('labelPast').trim()), color: r.color, vcard: r.of('vcard') || undefined } : undefined
  const name = of('label'), namePast = of('labelPast').trim()
  const typeRaw = of('categoryType').trim() as CategoryType
  const type = typeRaw && CATEGORY_TYPES.includes(typeRaw) && categoryTypeFits(typeRaw, directed, fromKinds, directed ? toKinds : fromKinds) ? typeRaw : undefined
  return {
    id,
    label: wordText(doc, name) || id,
    labelPast: wordText(doc, namePast),
    name,
    namePast,
    color,
    muted: mutedOf(color),
    icon: of('icon').trim().replace('none', ''),
    vcard: of('vcard') || undefined,
    directed,
    reverse,
    type,
    fromKinds,
    toKinds: directed ? toKinds : fromKinds,
    deleted: gone,
  }
}

const allows = (kinds: EndKind[], k: EndKind) => !kinds.length || kinds.includes(k)

/** Whether a category may connect a thing of kind `a` to one of kind `b`, in which order(s). */
export function categoryFits(c: CategoryInfo, a: EndKind, b: EndKind): { ab: boolean; ba: boolean } {
  if (!c.directed) {
    const ok = allows(c.fromKinds, a) && allows(c.fromKinds, b)
    return { ab: ok, ba: ok }
  }
  return { ab: allows(c.fromKinds, a) && allows(c.toKinds, b), ba: allows(c.fromKinds, b) && allows(c.toKinds, a) }
}

export const endKindOf = (t: YThing | undefined): EndKind => (kindOf(t) === KIND.org ? 'org' : 'person')

/** Live categories; with the kinds of both ends, those that fit them come first. */
export function liveCategories(doc: Y.Doc, ends?: [EndKind, EndKind]): CategoryInfo[] {
  const seen = liveThings(doc, KIND.category)
  // those of every address book are there for everybody, in whatever area their entries lie
  const inCode = DEFAULT_CATEGORIES.flatMap(({ id }): [string, YThing][] => ((t) => (t && !t.get('deletedAt') && isDeleted(t) ? [[id, t]] : []))(getThing(doc, id)))
  const all = [...seen, ...inCode]
    .map(([id, t]) => ({ info: categoryOf(doc, id), sort: Number(readCat(id, t).of('order')) || ((t.get('createdAt') as number) ?? 0) }))
    .sort((a, b) => a.sort - b.sort)
    .map((x) => x.info)
  if (!ends) return all
  const fits = (c: CategoryInfo) => {
    const f = categoryFits(c, ends[0], ends[1])
    return f.ab || f.ba
  }
  return [...all.filter(fits), ...all.filter((c) => !fits(c))]
}

/** The categories that fit two ends; the first one is a good default for a new connection. */
export const fittingCategories = (doc: Y.Doc, a: EndKind, b: EndKind) => {
  const all = liveCategories(doc, [a, b]).filter((c) => {
    const f = categoryFits(c, a, b)
    return f.ab || f.ba
  })
  // between organisations those made for them come before the ones that fit anything ("hat gegründet")
  const own = (c: CategoryInfo) => c.fromKinds.length > 0
  return a === 'org' && b === 'org' ? [...all.filter(own), ...all.filter((c) => !own(c))] : all
}

/** Direction for a new connection a–b of a category: undirected 'both', otherwise the way that fits. */
export function defaultDir(c: CategoryInfo, a: EndKind, b: EndKind): Direction {
  if (!c.directed) return 'both'
  const f = categoryFits(c, a, b)
  return f.ab || !f.ba ? 'ab' : 'ba'
}

export type NewCategory = { label: string; color?: string; icon?: string; labelPast?: string; directed?: boolean; reverse?: string; type?: CategoryType; fromKinds?: EndKind[]; toKinds?: EndKind[] }

export function createCategory(doc: Y.Doc, user: string, c: NewCategory) {
  const props = [
    { key: 'label', value: c.label },
    { key: 'color', value: c.color ?? PALETTE[Math.floor(Math.random() * PALETTE.length)] },
    { key: 'directed', value: c.directed ? '1' : '0' },
    { key: 'fromKinds', value: (c.fromKinds ?? []).join(',') },
    { key: 'toKinds', value: (c.directed ? (c.toKinds ?? []) : (c.fromKinds ?? [])).join(',') },
  ]
  if (c.icon) props.push({ key: 'icon', value: c.icon })
  if (c.labelPast?.trim()) props.push({ key: 'labelPast', value: c.labelPast.trim() })
  props.push({ key: 'categoryType', value: c.type && categoryTypeFits(c.type, !!c.directed) ? c.type : 'none' })
  let id = ''
  doc.transact(() => {
    id = createThing(doc, user, KIND.category, props)
    if (c.directed && c.reverse) setCategoryReverse(doc, user, id, c.reverse)
  })
  return id
}

/**
 * Make two directed categories each other's reverse ("ist Elternteil von" ↔ "ist Kind von"), or
 * with '' remove the pairing. Former partners of either are let go.
 */
export function setCategoryReverse(doc: Y.Doc, user: string, id: string, reverse: string) {
  const t = getThing(doc, id)
  if (!t) return
  doc.transact(() => {
    const unpair = (x: string) => {
      const xt = getThing(doc, x)
      const old = xt && val(xt, 'reverse')
      if (!old) return
      const ot = getThing(doc, old)
      if (ot && val(ot, 'reverse') === x) setVal(doc, user, ot, 'reverse', '')
      setVal(doc, user, xt, 'reverse', '')
    }
    unpair(id)
    if (!reverse || reverse === id) return
    unpair(reverse)
    const rt = getThing(doc, reverse)
    if (!rt) return
    setVal(doc, user, t, 'reverse', reverse)
    setVal(doc, user, rt, 'reverse', id)
    if (val(rt, 'directed') !== '1') setCategoryDirected(doc, user, reverse, true)
  })
}

/**
 * Save a category's type ('' = none). Parent and child (part-of and umbrella) are each other's
 * reverse, so a paired category gets the other one.
 */
export function setCategoryType(doc: Y.Doc, user: string, id: string, type: CategoryType | '') {
  const t = getThing(doc, id)
  if (!t) return
  const opposite = type ? OPPOSITE_TYPE[type] : undefined
  const rt = opposite && getThing(doc, val(t, 'reverse'))
  doc.transact(() => {
    setVal(doc, user, t, 'categoryType', type || 'none')
    if (rt && opposite) setVal(doc, user, rt, 'categoryType', opposite)
  })
}

/** Save what may stand on the sides (undirected: the same for both). */
export function setCategoryKinds(doc: Y.Doc, user: string, id: string, from: EndKind[], to: EndKind[]) {
  const t = getThing(doc, id)
  if (!t) return
  doc.transact(() => {
    setVal(doc, user, t, 'fromKinds', from.join(','))
    setVal(doc, user, t, 'toKinds', to.join(','))
  })
}

/**
 * Save whether a category is directed, and turn its connections to match: undirected ones are
 * always 'both'; directed ones that were 'both' get the direction their ends allow ('ab' otherwise).
 */
export function setCategoryDirected(doc: Y.Doc, user: string, id: string, directed: boolean) {
  const t = getThing(doc, id)
  if (!t) return
  const before = categoryOf(doc, id)
  const links = liveLinks(doc, true).filter((l) => l.category === id)
  doc.transact(() => {
    setVal(doc, user, t, 'directed', directed ? '1' : '0')
    setVal(doc, user, t, 'fromKinds', before.fromKinds.join(','))
    setVal(doc, user, t, 'toKinds', (directed ? before.toKinds : before.fromKinds).join(','))
    if (!directed && val(t, 'reverse')) setCategoryReverse(doc, user, id, '')
    const c = { ...before, directed }
    const { things } = getRoots(doc)
    for (const l of links) {
      if (!directed && l.dir !== 'both') setVal(doc, user, l.t, 'dir', 'both')
      if (directed && l.dir === 'both') setVal(doc, user, l.t, 'dir', defaultDir(c, endKindOf(things.get(l.from)), endKindOf(things.get(l.to))))
    }
  })
}

/** Has this connection ended (an end date that is not in the future)? */
export const linkEnded = (l: Link) => endedBy(dateVal(l.t, 'end'))

/** How approximate a connection's start and end are, in years (stored as `approx` on the date). */
export const linkApprox = (l: Link): PeriodApprox => ({
  start: parseApprox(dateOf(l.t, 'start')?.[1].get('approx') as string),
  end: parseApprox(dateOf(l.t, 'end')?.[1].get('approx') as string, -1),
})

/** Is an end date ("2023", "2023-10" …) reached? One without a year is: it was noted because it ended. */
export function endedBy(endIso: string | undefined) {
  // "2023-XX-04": only its year says something
  const end = (endIso ?? '').trim().replace(/-XX.*$/, '')
  if (!end) return false
  const today = new Date().toISOString().slice(0, 10)
  return end <= today.slice(0, end.length)
}

/** Is an entry with a period (a phone number, an address …) out of date? */
export const propEnded = (p: YProp) => endedBy(p.get('end') as string | undefined)

/**
 * How a connection reads, as a verb phrase whose subject is `viewer` (or, without one, its start):
 * past form once it has ended; read from the end of a directed one, its reverse category's words.
 * `arrow` says whether the phrase still needs an arrow to be understood (it points from viewer);
 * `color` is the colour of the category that is read.
 */
export function linkLabel(c: CategoryInfo, l: Link, viewer?: string): { text: string; arrow: 'out' | 'in' | 'both' | null; color: string } {
  const past = linkEnded(l)
  const fwd = (past && c.labelPast) || c.label
  if (!c.directed) return { text: fwd, arrow: null, color: c.color }
  const d = viewer ? dirFor(l, viewer) : l.dir === 'both' ? 'both' : 'out'
  if (d === 'in') {
    if (c.reverse) return { text: (past && c.reverse.labelPast) || c.reverse.label, arrow: null, color: c.reverse.color }
    return { text: fwd, arrow: 'in', color: c.color }
  }
  return { text: fwd, arrow: d === 'both' ? 'both' : null, color: c.color }
}

/** Direction that fits a category after switching to it (undirected: 'both'; otherwise keep what fits). */
export function fitDir(cat: CategoryInfo, d: Direction, allowed: { ab: boolean; ba: boolean }): Direction {
  if (!cat.directed) return 'both'
  if ((d === 'ab' && allowed.ab) || (d === 'ba' && allowed.ba)) return d
  return allowed.ab || !allowed.ba ? 'ab' : 'ba'
}

/** Both names of a category, e.g. "ist zusammen mit / ist Ex von". */
export const categoryTitle = (c: { label: string; labelPast: string }) => [c.label, c.labelPast].filter((x, i, all) => x && all.indexOf(x) === i).join(' / ')
