import type * as Y from 'yjs'
import { datingName, isFamily, parentIn } from './kinship'
import { categoryOf, collator, dateVal, displayName, getThing, kindOf, linkEnded, linksBetween, linksOf, sortByPeriod, val, type CategoryInfo, type Link } from './ops'
import { periodSortKey } from './period'
import { KIND } from './schema'

/*
 * Whom a person's page names first. Its connections to people are two lists: the family, of which the
 * family tree shows everybody, and friends with everybody else. Each begins with the few that matter
 * most, the rest is one tap away.
 */

/** Everything that connects a person with one other, newest first. */
export type Tie = { other: string; links: Link[]; name: string }
export type Kin = 'partner' | 'parent' | 'child' | 'sibling' | 'relative'
/** Why somebody stands among the first: it is you, they are a couple, best friends, met last, known longest. */
export type Why = 'me' | 'partner' | 'best' | 'newest' | 'oldest'

/** So many of the family stand on the page, the others are in the family tree. */
export const FAMILY_FIRST = 3
/** So many of everybody else, until all are asked for. */
export const OTHERS_FIRST = 6

/** What a category of the family tree is, by its type (see CategoryType). */
const FAMILY_TYPES = ['couple', 'parent', 'child', 'sibling', 'relative']
export const isFamilyCategory = (c: CategoryInfo) => !!c.type && FAMILY_TYPES.includes(c.type)

// categories are named by whoever keeps the address book: these words say friendship in the languages of the app
const FRIEND = /freund|friend|kumpel|amig|amic|\bamie?s?\b|p[rř][aá]tel|p[rř][ií]tel|kamar[aá]d|\bbff\b/i
const BEST = /\b(beste?[rnm]?|bff|engste[rnm]?|closest)\b|\b(meilleur|mejor|miglior|nejlep)/i
const says = (doc: Y.Doc, l: Link) => {
  const c = categoryOf(doc, l.category)
  return [c.name, c.namePast, c.label, c.labelPast, val(l.t, 'role')].join(' ')
}
const isFriend = (doc: Y.Doc, l: Link) => FRIEND.test(says(doc, l))
const isBest = (doc: Y.Doc, l: Link) => BEST.test(says(doc, l)) && isFriend(doc, l)
const isCouple = (doc: Y.Doc, l: Link) => categoryOf(doc, l.category).type === 'couple'

/** What the other end of a connection is to `id` within the family; a couple only while it lasts, and no dates (as in the family tree). */
function kinIn(doc: Y.Doc, l: Link, id: string): Kin | undefined {
  const c = categoryOf(doc, l.category)
  if (c.type === 'couple') return !linkEnded(l) && !datingName(c.name) && !datingName(c.namePast) ? 'partner' : undefined
  if (c.type === 'parent' || c.type === 'child') {
    const parent = parentIn(doc, l)
    return parent === null ? 'relative' : parent === id ? 'child' : 'parent'
  }
  return c.type === 'sibling' || c.type === 'relative' ? c.type : undefined
}

/**
 * How close two are, from 0 to about 1.3: what connects them, and what they share (together.ts). Family is one of several
 * reasons and not the strongest: brothers and sisters count like parents, an uncle hardly more than somebody one knows.
 */
export function tieOf(doc: Y.Doc, id: string, other: string, shared?: { orgs: string[]; photos: number; events: number }): number {
  const people = [id, other].every((x) => kindOf(getThing(doc, x)) === KIND.person)
  // asked for many others of the same one, who has far more connections than each of them
  const says = linksBetween(doc, other, id).map((l) => {
    const c = categoryOf(doc, l.category), n = c.type === 'couple' ? (datingName(c.name) ? 0.8 : 1) : isBest(doc, l) ? 1 : isFriend(doc, l) ? 0.6 : c.type === 'parent' || c.type === 'child' || c.type === 'sibling' ? 0.5 : c.type === 'relative' ? 0.2 : 0.3
    return linkEnded(l) ? n * 0.35 : n
  })
  const tie = Math.max(0, ...says) || (people && isFamily(doc, id, other) ? 0.15 : 0), n = shared ? shared.orgs.length + shared.photos + shared.events : 0
  return tie + 0.3 * (n / (n + 10))
}

const KIN_ORDER: Kin[] = ['partner', 'parent', 'child', 'sibling', 'relative']

/** The people a person is connected with: their family, closest kind first, and everybody else. */
export function tiesOf(doc: Y.Doc, id: string): { family: (Tie & { kin: Kin })[]; others: Tie[] } {
  const byOther = new Map<string, Link[]>()
  for (const l of linksOf(doc, id, true)) {
    const other = l.from === id ? l.to : l.from
    if (other === id || kindOf(getThing(doc, other)) !== KIND.person) continue
    byOther.set(other, [...(byOther.get(other) ?? []), l])
  }
  const family: (Tie & { kin: Kin })[] = [], others: Tie[] = []
  for (const [other, links] of byOther) {
    const tie = { other, links: sortByPeriod(links), name: displayName(getThing(doc, other)) }
    const kin = KIN_ORDER.find((k) => links.some((l) => kinIn(doc, l, id) === k))
    if (kin) family.push({ ...tie, kin })
    else others.push(tie)
  }
  return { family, others }
}

/** `closer`: whom of two they have more to do with (byTogether in together.ts), below 0 for the first. */
type Closer = (a: string, b: string) => number

/** The family in the order it is named: you, then partner, parents, children, brothers and sisters, other relatives. */
export function familyOrder<T extends Tie & { kin: Kin }>(family: T[], me: string, closer: Closer): T[] {
  const rank = (t: T) => (t.other === me ? -1 : KIN_ORDER.indexOf(t.kin))
  return [...family].sort((a, b) => rank(a) - rank(b) || closer(a.other, b.other) || collator.compare(a.name, b.name))
}

/** Of a list only its beginning, unless that leaves a single one out. */
export const firstOf = <T>(list: T[], n: number): T[] => (list.length <= n + 1 ? list : list.slice(0, n))

const startOf = (l: Link) => periodSortKey(dateVal(l.t, 'start'), '')[1]

/**
 * Whom of everybody else a page names: you, who they are dating, best friends, those they have most to do with,
 * and the friends they met last and have known longest, by the date the connection began and not by when
 * it was entered. `others`: in the order of the whole list, which fills what is left.
 */
export function firstOthers<T extends Tie>(doc: Y.Doc, others: T[], me: string, n = OTHERS_FIRST): { tie: T; why?: Why }[] {
  if (others.length <= n + 1) return others.map((tie) => ({ tie, why: whyOf(doc, tie, me) }))
  const now = (t: Tie) => t.links.filter((l) => !linkEnded(l))
  const picked = new Map<T, Why | undefined>()
  const take = (list: T[], why: Why | undefined, most: number) => {
    for (const t of list) {
      if (picked.size >= n || most <= 0) return
      if (picked.has(t)) continue
      picked.set(t, why)
      most--
    }
  }
  take(others.filter((t) => t.other === me), 'me', 1)
  take(others.filter((t) => now(t).some((l) => isCouple(doc, l))), 'partner', 2)
  take(others.filter((t) => now(t).some((l) => isBest(doc, l))), 'best', 2)
  // friendships that began on a known day; an address book without any word for friends: every connection
  const friendly = others.some((t) => now(t).some((l) => isFriend(doc, l))) ? isFriend : (_: Y.Doc, l: Link) => !isCouple(doc, l)
  const dated = others
    .map((tie) => ({ tie, start: Math.max(...now(tie).filter((l) => friendly(doc, l)).map(startOf), -Infinity) }))
    .filter((x) => Number.isFinite(x.start))
    .sort((a, b) => b.start - a.start)
  const newest = dated.slice(0, 2).map((x) => x.tie)
  // only somebody who is not also among the newest has been known longest
  const oldest = dated.length > 3 ? [dated.at(-1)!.tie] : []
  const special = new Set([...newest, ...oldest])
  // room for those of the dates stays free while the rest fills up
  const left = () => [...special].filter((t) => !picked.has(t)).length
  for (const t of others) {
    if (picked.size + left() >= n) break
    if (!picked.has(t) && !special.has(t)) picked.set(t, undefined)
  }
  take(newest, 'newest', 2)
  take(oldest, 'oldest', 1)
  take(others, undefined, n)
  return [...picked].map(([tie, why]) => ({ tie, why }))
}

/** What is said of somebody also when everybody is listed. */
export function whyOf(doc: Y.Doc, t: Tie, me: string): Why | undefined {
  if (t.other === me) return 'me'
  return t.links.some((l) => !linkEnded(l) && isBest(doc, l)) ? 'best' : undefined
}
