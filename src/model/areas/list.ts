import type * as Y from 'yjs'
import { ORDER } from '../../i18n'
import { bestOf, FIRST_LOCALE } from '../../i18n/locale'
import { uid } from '../ids'
import { areaIds, areaMap, givenIn, rightIn, viewerOf } from './rights'
import { atLeast, isAreaId, isRight, MAIN, MEMBER, OF, ownAreaId, ownerOf, type Right } from './scope'

/*
 * The areas somebody is in, and changing them: what an area is called, its colour, who is in it with which
 * right. All of that stands in the root `area/<id>`, which only goes to the people of the area and which
 * only who moderates may write (the server checks, src/server/scopes.ts).
 */

export type Member = { person: string; right: Right }
export type AreaInfo = {
  id: string
  /** '' if nobody gave it one: the app names it after who is in it (areaNames.ts) */
  name: string
  /** the name in every language it has one in, by code; the one of `name` comes first */
  names: Record<string, string>
  color: string
  /** when it was made */
  at: number
  members: Member[]
  /** whose own area it is: the one made for them, or the first one where all from before there were areas was moved into it for them */
  owner?: string
  /** what whoever looks may do in it */
  right?: Right
}

/** The colours an area can have; the first one new areas get is the one least used. */
export const AREA_COLORS = ['#2563eb', '#16a34a', '#d97706', '#db2777', '#7c3aed', '#0891b2', '#dc2626', '#ca8a04', '#0d9488', '#64748b']

/** The colour an area of one's own has at first: grey, close to the background. */
export const GROUND_COLOR = AREA_COLORS[AREA_COLORS.length - 1]

export { ownAreaId, ownerOf }

/**
 * The area that is the ground in pictures like the graph: one that only this person is in, and moderates.
 * It gets no frame of its own; everything else stands on it. Their own area first, else the oldest such one.
 */
export function groundArea(areas: AreaInfo[], user: string): AreaInfo | undefined {
  const alone = areas.filter((a) => a.members.length === 1 && a.members[0].person === user && a.members[0].right === 'moderate')
  return alone.find((a) => a.id === ownAreaId(user)) ?? alone.sort((a, b) => a.at - b.at)[0]
}

export function areaInfo(doc: Y.Doc, id: string): AreaInfo {
  const m = areaMap(doc, id), members: Member[] = []
  for (const [key, right] of m) if (key.startsWith(MEMBER) && isRight(right)) members.push({ person: key.slice(MEMBER.length), right })
  const order = (x: Member) => -['read', 'write', 'moderate'].indexOf(x.right)
  members.sort((a, b) => order(a) - order(b) || a.person.localeCompare(b.person))
  const kept = m.get('name'), name = typeof kept === 'string' ? kept : '', color = m.get('color'), at = m.get('at'), lang = m.get('lang'), more = m.get('names')
  const names = name ? { [typeof lang === 'string' && lang ? lang : FIRST_LOCALE]: name, ...(more && typeof more === 'object' ? Object.fromEntries(Object.entries(more as Record<string, unknown>).filter(([l, t]) => typeof t === 'string' && t.trim() && l !== lang)) as Record<string, string> : {}) } : {}
  const of = id === MAIN ? m.get(OF) : undefined, owner = ownerOf(id) ?? (typeof of === 'string' && of ? of : undefined)
  return { id, name, names, color: isColor(color) ? color : AREA_COLORS[AREA_COLORS.length - 1], at: typeof at === 'number' ? at : 0, members, ...(owner ? { owner } : {}), right: rightIn(doc, id) }
}

/** A colour as it is kept: "#2563eb". */
export const isColor = (x: unknown): x is string => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x)

/** The name of an area in the language of the app, else in the one closest to it. '' if it has none of its own. */
export const nameIn = (a: Pick<AreaInfo, 'name'> & Partial<Pick<AreaInfo, 'names'>>): string => (a.names && a.names[bestOf(ORDER, Object.keys(a.names)) ?? '']) || a.name

/** What is kept of a name in several languages: the one that stands for it (that of `main`, if it has one), its language, the others. */
function kept(texts: Record<string, string>, main?: string) {
  const langs = Object.keys(texts).filter((l) => texts[l].trim())
  const lang = main && langs.includes(main) ? main : (bestOf([FIRST_LOCALE, ...ORDER], langs) ?? langs[0])
  return lang ? { name: texts[lang].trim().slice(0, 60), lang, more: Object.fromEntries(langs.filter((l) => l !== lang).map((l) => [l, texts[l].trim().slice(0, 60)])) } : { name: '', lang: '', more: {} }
}

/** All areas this document has: the first one, then one's own, then the others as they were made. */
export function areasIn(doc: Y.Doc): AreaInfo[] {
  const me = viewerOf(doc)?.user, rank = (a: AreaInfo) => (a.id === MAIN ? 0 : me && ownerOf(a.id) === me ? 1 : 2)
  return areaIds(doc).map((id) => areaInfo(doc, id)).sort((a, b) => rank(a) - rank(b) || a.at - b.at || a.id.localeCompare(b.id))
}

const moderated = (doc: Y.Doc, id: string) => {
  if (!atLeast(rightIn(doc, id), 'moderate')) throw new Error('Only who moderates an area can change it')
  return areaMap(doc, id)
}

export type AreaSettings = {
  name: string
  color: string
  /** the name in several languages, by code: instead of `name` */
  names: Record<string, string>
  /** the language `name` is in, or the one of `names` that stands for it */
  lang: string
}
/** Writes what an area is called. Only what differs. */
function setName(m: Y.Map<unknown>, s: Partial<AreaSettings>) {
  if (s.names === undefined && s.name === undefined) return
  // a new name alone is in the language that is told or the one before; the other languages said the old one and go
  const k = s.names ? kept(s.names, s.lang) : { name: s.name!.trim(), lang: s.name!.trim() ? (s.lang ?? (typeof m.get('lang') === 'string' ? String(m.get('lang')) : '')) : '', more: {} }
  if (k.name !== (m.get('name') ?? '')) m.set('name', k.name)
  if (k.lang !== (m.get('lang') ?? '')) k.lang ? m.set('lang', k.lang) : m.delete('lang')
  if (JSON.stringify(k.more) !== JSON.stringify(m.get('names') ?? {})) Object.keys(k.more).length ? m.set('names', k.more) : m.delete('names')
}
/** A new area. Whoever makes it moderates it. */
export function createArea(doc: Y.Doc, user: string, s: Partial<AreaSettings> = {}, id: string = uid((x) => areaIds(doc).includes(x))): string {
  if (!isAreaId(id)) throw new Error('Not an id of an area')
  const m = areaMap(doc, id)
  if (m.size) return id
  // one's own area is grey at first: it is the ground everything else stands on, so it does not stand out
  const used = areasIn(doc).map((a) => a.color), color = s.color ?? (id === ownAreaId(user) ? GROUND_COLOR : undefined) ?? [...AREA_COLORS].sort((a, b) => used.filter((c) => c === a).length - used.filter((c) => c === b).length)[0]
  doc.transact(() => {
    // who is in it first: only then the rest is taken (the server lets in whoever writes into an area nobody is in)
    m.set(MEMBER + user, 'moderate')
    m.set('at', Date.now())
    m.set('name', '')
    setName(m, s)
    m.set('color', isColor(color) ? color.toLowerCase() : AREA_COLORS[0])
  })
  return id
}

export function changeArea(doc: Y.Doc, id: string, s: Partial<AreaSettings>) {
  const m = moderated(doc, id)
  doc.transact(() => {
    setName(m, s)
    if (s.color !== undefined && isColor(s.color) && s.color.toLowerCase() !== m.get('color')) m.set('color', s.color.toLowerCase())
  })
}

/** Gives somebody a right in an area, or takes them out of it (`right` undefined). They need not say yes. */
export function setMember(doc: Y.Doc, id: string, person: string, right: Right | undefined) {
  const m = moderated(doc, id)
  if (right === givenIn(doc, id, person)) return
  // somebody has to be left who can let the others in
  if (right !== 'moderate' && givenIn(doc, id, person) === 'moderate' && !areaInfo(doc, id).members.some((x) => x.right === 'moderate' && x.person !== person)) throw new Error('An area needs somebody who moderates it')
  if (right) m.set(MEMBER + person, right)
  else m.delete(MEMBER + person)
}

/** Whoever moderates no area gets one of their own. Only once the document is here: before, nobody knows. */
export function ensureOwnArea(doc: Y.Doc, user: string): string | undefined {
  if (!user || areaIds(doc).some((a) => givenIn(doc, a, user) === 'moderate')) return undefined
  return createArea(doc, user, {}, ownAreaId(user))
}
