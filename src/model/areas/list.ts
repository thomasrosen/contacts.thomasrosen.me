import type * as Y from 'yjs'
import { uid } from '../ids'
import { areaIds, areaMap, givenIn, rightIn, viewerOf } from './rights'
import { atLeast, isAreaId, isRight, MAIN, MEMBER, ownAreaId, ownerOf, type Right } from './scope'

/*
 * The areas somebody is in, and changing them: what an area is called, its colour, who is in it with which
 * right. All of that stands in the root `area/<id>`, which only goes to the people of the area and which
 * only who moderates may write (the server checks, src/server/scopes.ts).
 */

export type Member = { person: string; right: Right }
export type AreaInfo = {
  id: string
  /** '' for the first area and for one's own: the app has words for those */
  name: string
  color: string
  /** when it was made */
  at: number
  members: Member[]
  /** what whoever looks may do in it */
  right?: Right
}

/** The colours an area can have; the first one new areas get is the one least used. */
export const AREA_COLORS = ['#2563eb', '#16a34a', '#d97706', '#db2777', '#7c3aed', '#0891b2', '#dc2626', '#ca8a04', '#0d9488', '#64748b']

export { ownAreaId, ownerOf }

export function areaInfo(doc: Y.Doc, id: string): AreaInfo {
  const m = areaMap(doc, id), members: Member[] = []
  for (const [key, right] of m) if (key.startsWith(MEMBER) && isRight(right)) members.push({ person: key.slice(MEMBER.length), right })
  const order = (x: Member) => -['read', 'write', 'moderate'].indexOf(x.right)
  members.sort((a, b) => order(a) - order(b) || a.person.localeCompare(b.person))
  const name = m.get('name'), color = m.get('color'), at = m.get('at')
  return { id, name: typeof name === 'string' ? name : '', color: typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : AREA_COLORS[AREA_COLORS.length - 1], at: typeof at === 'number' ? at : 0, members, right: rightIn(doc, id) }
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

export type AreaSettings = { name: string; color: string }
/** A new area. Whoever makes it moderates it. */
export function createArea(doc: Y.Doc, user: string, s: Partial<AreaSettings> = {}, id: string = uid((x) => areaIds(doc).includes(x))): string {
  if (!isAreaId(id)) throw new Error('Not an id of an area')
  const m = areaMap(doc, id)
  if (m.size) return id
  const used = areasIn(doc).map((a) => a.color), color = s.color ?? [...AREA_COLORS].sort((a, b) => used.filter((c) => c === a).length - used.filter((c) => c === b).length)[0]
  doc.transact(() => {
    // who is in it first: only then the rest is taken (the server lets in whoever writes into an area nobody is in)
    m.set(MEMBER + user, 'moderate')
    m.set('at', Date.now())
    m.set('name', (s.name ?? '').trim())
    m.set('color', color)
  })
  return id
}

export function changeArea(doc: Y.Doc, id: string, s: Partial<AreaSettings>) {
  const m = moderated(doc, id)
  doc.transact(() => {
    if (s.name !== undefined && s.name.trim() !== m.get('name')) m.set('name', s.name.trim())
    if (s.color !== undefined && s.color !== m.get('color')) m.set('color', s.color)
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
