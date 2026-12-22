import type * as Y from 'yjs'
import { newProp, newThing, setProps } from './migrate'
import { addProp, categoryFits, detailVal, getThing, isDeleted, kindOf, LINK_DETAIL_KEYS, linkEnded, linkOf, liveCategories, liveThings, propsOf, propValue, removeProp, setVal, softDeleteThing, val, type Link } from './ops'
import { isLeadRole } from './roles'
import { getRoots, KIND, type YThing } from './schema'

/*
 * Two changes to how organisations are connected (2026-12-22), written once:
 * - Leading is a role, no longer a kind of connection: "leitet" (categories of the type `leads`)
 *   becomes an ordinary membership with a role that is marked as a leading one ("Leitung" when
 *   there was none), and the category is deleted.
 * - The category "gehört zusammen mit" gets its type `together`; it was known by its id before.
 * Also creates the role "Leitung", once: a deleted one stays deleted.
 */

const USER = 'system'
export const LEAD_ROLE = { id: 'role-leitung', label: 'Leitung' }

const typeOf = (t: YThing | undefined) => (t ? val(t, 'categoryType').trim() : '')
/** Deleted ones too: an older version of the app may still connect with them. */
const leadCategories = (doc: Y.Doc) => [...getRoots(doc).things].filter(([, t]) => kindOf(t) === KIND.category && typeOf(t) === 'leads')
function leadLinks(doc: Y.Doc): Link[] {
  const cats = new Set(leadCategories(doc).map(([id]) => id))
  if (!cats.size) return []
  return [...getRoots(doc).things].filter(([, t]) => kindOf(t) === KIND.link && !isDeleted(t) && cats.has(val(t, 'category'))).map(([id, t]) => linkOf(id, t))
}
/** "gehört zusammen mit" as it was created: nobody chose a type for it. */
function untyped(doc: Y.Doc) {
  const t = getThing(doc, 'together-with')
  const p = t && !isDeleted(t) && propsOf(t, 'categoryType')[0]?.[1]
  return p && propValue(p) === 'none' && p.get('updatedBy') === USER ? t : undefined
}

export const needsLeadRoles = (doc: Y.Doc) => !getRoots(doc).things.has(LEAD_ROLE.id) || !!untyped(doc) || leadCategories(doc).some(([, t]) => !isDeleted(t)) || leadLinks(doc).length > 0

export function convertLeadRoles(doc: Y.Doc) {
  const { things } = getRoots(doc)
  const now = Date.now()
  doc.transact(() => {
    const loose = untyped(doc)
    if (loose) setVal(doc, USER, loose, 'categoryType', 'together')

    const role = (id: string, label: string) => {
      const s = { at: now, by: USER }
      const t = newThing(KIND.role, undefined, now)
      setProps(t, [newProp('label', label, 0, s), newProp('roleType', 'lead', 1, s)])
      things.set(id, t)
    }
    if (!things.has(LEAD_ROLE.id)) role(LEAD_ROLE.id, LEAD_ROLE.label)
    const mark = (label: string) => {
      const known = liveThings(doc, KIND.role).find(([, t]) => val(t, 'label').trim().toLowerCase() === label.toLowerCase())
      if (!known) role(`role-lead-${label.toLowerCase()}`, label)
      else if (!isLeadRole(doc, label)) setVal(doc, USER, known[1], 'roleType', 'lead')
    }

    const links = leadLinks(doc)
    const fits = liveCategories(doc).filter((c) => typeOf(getThing(doc, c.id)) !== 'leads' && c.directed && categoryFits(c, 'person', 'org').ab)
    // the same people are also there in one of these ways: the role goes on that connection
    const ongoing = fits.filter((c) => c.id !== 'founded' && c.id !== 'worked-at')
    const member = fits.find((c) => c.id === 'member-of') ?? fits[0]
    if (!member) {
      // nothing to turn them into: they stay an ordinary category
      for (const [, t] of leadCategories(doc)) setVal(doc, USER, t, 'categoryType', 'none')
      return
    }
    const all = [...things].filter(([, t]) => kindOf(t) === KIND.link && !isDeleted(t)).map(([id, t]) => linkOf(id, t))
    const gone = new Set(links.map((l) => l.id))
    for (const l of links) {
      const label = val(l.t, 'role').trim() || LEAD_ROLE.label
      mark(label)
      // "ist Mitglied von" and "leitet" side by side, the second one saying nothing more: one connection
      const plain = LINK_DETAIL_KEYS.every((k) => k === 'role' || !detailVal(l.t, k).trim())
      const other = plain && all.find((x) => !gone.has(x.id) && x.from === l.from && x.to === l.to && x.dir === l.dir && !val(x.t, 'role').trim() && !linkEnded(x) && ongoing.some((c) => c.id === x.category))
      if (other) {
        if (propsOf(other.t, 'role').length) setVal(doc, USER, other.t, 'role', label)
        else addProp(doc, USER, other.t, 'role', { value: label })
        softDeleteThing(doc, USER, l.id)
      } else {
        setVal(doc, USER, l.t, 'category', member.id)
        setVal(doc, USER, l.t, 'role', label)
      }
    }
    for (const [id, t] of leadCategories(doc)) if (!isDeleted(t)) softDeleteThing(doc, USER, id)
  }, 'migration')
  return true
}

/*
 * For a few hours a role only said whether it leads (`lead`: 1 or 0). Now it has a type, of which
 * leading is one (see ROLE_TYPE_GROUPS in roles.ts).
 */
const oldRoles = (doc: Y.Doc) => [...getRoots(doc).things].filter(([, t]) => kindOf(t) === KIND.role && propsOf(t, 'lead').length > 0)
export const needsRoleTypes = (doc: Y.Doc) => oldRoles(doc).length > 0
export function convertRoleTypes(doc: Y.Doc) {
  doc.transact(() => {
    for (const [, t] of oldRoles(doc)) {
      if (!propsOf(t, 'roleType').length) setVal(doc, USER, t, 'roleType', val(t, 'lead') === '1' ? 'lead' : 'none')
      for (const [id] of propsOf(t, 'lead')) removeProp(doc, USER, t, id)
    }
  }, 'migration')
}
