import type * as Y from 'yjs'
import { tr } from '../i18n'
import { locale } from '../i18n/locale'
import { areasIn, nameIn, type AreaInfo, type Member } from './areas/list'
import { viewerOf } from './areas/rights'
import { atLeast, MAIN, type Right } from './areas/scope'
import { displayName, getThing, shortName } from './ops'
import { fold } from './text'

/*
 * What areas are called, for whoever looks. One without a name of its own is named after those who moderate
 * or edit it, by their first names and nothing else, so that a narrow list shows whose it is: worked out each time
 * and never kept, so it follows who is in it.
 */

type Named = Pick<AreaInfo, 'id' | 'name' | 'members'> & Partial<Pick<AreaInfo, 'names' | 'owner'>>

const list = new Intl.ListFormat(locale, { type: 'conjunction' })

/** Those who moderate or edit an area: whose own it is, who moderates, who edits. Only whose name whoever looks can see. */
function peopleOf(doc: Y.Doc, a: Named): { full: string; short: string }[] {
  const rank = (m: Member) => (m.person === a.owner ? 0 : m.right === 'moderate' ? 1 : 2)
  return a.members
    .filter((m) => atLeast(m.right, 'write') && getThing(doc, m.person))
    .map((m) => ({ rank: rank(m), full: displayName(getThing(doc, m.person)), short: shortName(doc, m.person) }))
    .filter((x) => x.full !== tr('common.no-name'))
    .sort((x, y) => x.rank - y.rank || x.full.localeCompare(y.full, locale))
}

/** "Anna und Max", for an area that is named after its people; '' for any other. The whole name only where two in it have the same first name. */
export function areaPeople(doc: Y.Doc, a: Named): string {
  const people = a.name ? [] : peopleOf(doc, a)
  return list.format(people.map((x) => (people.some((y) => y !== x && fold(y.short) === fold(x.short)) ? x.full : x.short)))
}

export function areaName(doc: Y.Doc, a: Named, me: string = viewerOf(doc)?.user ?? ''): string {
  if (a.name) return nameIn(a)
  const names = areaPeople(doc, a)
  if (names) return names
  // somebody new may not see their own name yet
  if (me && a.members.some((m) => m.person === me && m.right === 'moderate')) return tr('areas.own')
  return a.id === MAIN ? tr('areas.first') : tr('areas.unnamed')
}

const ROLES = [['moderate', 'areas.role-moderate'], ['write', 'areas.role-write'], ['read', 'areas.role-read']] as const satisfies [Right, string][]

/** Everybody in an area whose name whoever looks can see, a line for each role: "Moderieren: Anna Becker". Above it the name, if it has one of its own. */
export function areaWho(doc: Y.Doc, a: Named): string {
  const lines = ROLES.flatMap(([right, role]) => {
    const names = a.members.filter((m) => m.right === right && getThing(doc, m.person)).map((m) => displayName(getThing(doc, m.person))).filter((n) => n !== tr('common.no-name'))
    return names.length ? [tr('areas.who', { role: tr(role), names: names.sort((x, y) => x.localeCompare(y, locale)).join(', ') })] : []
  })
  return [...(a.name ? [nameIn(a)] : []), ...lines].join('\n')
}

/** Everything an area is found by, folded: its names in every language, what the app calls it, its id. Without a name also its people, with first and with whole names, "area of" them, and "my area" for one's own. */
export function areaWords(doc: Y.Doc, a: Named): string[] {
  const me = viewerOf(doc)?.user, short = areaPeople(doc, a), whole = a.name ? '' : list.format(peopleOf(doc, a).map((x) => x.full))
  return [...new Set([...Object.values(a.names ?? {}), a.name, areaName(doc, a), short, whole, ...[short, whole].filter(Boolean).map((names) => tr('areas.of', { names })), !a.name && me && a.owner === me ? tr('areas.own') : '', a.id].filter(Boolean).map(fold))]
}

/** The ids of the areas that are called so, or whose id it is; none is called so: those that begin like it. */
export function areasCalled(doc: Y.Doc, said: string): string[] {
  const q = fold(said.trim()), all = areasIn(doc).map((a) => ({ id: a.id, words: areaWords(doc, a) }))
  if (!q) return []
  const exact = all.filter((a) => a.words.includes(q))
  return (exact.length ? exact : all.filter((a) => a.words.some((w) => w.startsWith(q)))).map((a) => a.id)
}
