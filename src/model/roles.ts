import type * as Y from 'yjs'
import { collator, createThing, getThing, kindOf, liveLinks, liveThings, memoDoc, setVal, softDeleteThing, val, type Link } from './ops'
import { KIND } from './schema'

/*
 * Roles of people in organisations ("Vorsitz", "Presse"). On a connection the role is plain text,
 * so anything can be typed. What is known about a role as such, only whether it is a leading one
 * so far, is a thing of kind `role` (label, lead), matched by name without regard to case. Roles
 * that are merely used have none.
 */

export type RoleInfo = {
  /** the name in lower case, which tells roles apart */
  key: string
  label: string
  /** the thing, when something was set for this role */
  id?: string
  lead: boolean
  /** the connections with this role */
  links: string[]
}

export const roleKey = (s: string) => s.trim().toLowerCase()

/** What is set for roles, by name. */
const definedRoles = (doc: Y.Doc) =>
  memoDoc(doc, 'definedRoles', { keys: ['label', 'lead'] }, () => {
    const out = new Map<string, { id: string; label: string; lead: boolean }>()
    for (const [id, t] of liveThings(doc, KIND.role)) {
      const label = val(t, 'label').trim()
      if (label && !out.has(roleKey(label))) out.set(roleKey(label), { id, label, lead: val(t, 'lead') === '1' })
    }
    return out
  })

export const isLeadRole = (doc: Y.Doc, role: string) => !!definedRoles(doc).get(roleKey(role))?.lead

/** Between a person and an organisation, the only connections this list is about. */
const inOrg = (doc: Y.Doc, l: Link) => {
  const kinds = [l.from, l.to].map((id) => kindOf(getThing(doc, id)))
  return kinds.includes(KIND.person) && kinds.includes(KIND.org)
}

/** Every role people have in organisations, and those set up but not used yet. */
export const orgRoles = (doc: Y.Doc): RoleInfo[] =>
  memoDoc(doc, 'orgRoles', { links: true, keys: ['role', 'label', 'lead'] }, () => {
    const out = new Map<string, RoleInfo>()
    for (const [key, d] of definedRoles(doc)) out.set(key, { key, label: d.label, id: d.id, lead: d.lead, links: [] })
    for (const l of liveLinks(doc)) {
      const label = val(l.t, 'role').trim()
      if (!label || !inOrg(doc, l)) continue
      const known = out.get(roleKey(label))
      if (known) known.links.push(l.id)
      else out.set(roleKey(label), { key: roleKey(label), label, lead: false, links: [l.id] })
    }
    return [...out.values()].sort((a, b) => Number(b.lead) - Number(a.lead) || b.links.length - a.links.length || collator.compare(a.label, b.label))
  })

/** Say whether a role is a leading one; counts for everybody who has it. */
export function setRoleLead(doc: Y.Doc, user: string, label: string, lead: boolean) {
  const known = definedRoles(doc).get(roleKey(label))
  if (known) setVal(doc, user, getThing(doc, known.id)!, 'lead', lead ? '1' : '0')
  else if (label.trim() && lead) createRole(doc, user, label, true)
}

export const createRole = (doc: Y.Doc, user: string, label: string, lead = false) =>
  createThing(doc, user, KIND.role, [
    { key: 'label', value: label.trim() },
    { key: 'lead', value: lead ? '1' : '0' },
  ])

/** Rename a role everywhere. One that exists already takes it in and keeps what is set for it. */
export function renameRole(doc: Y.Doc, user: string, r: RoleInfo, to: string) {
  const label = to.trim()
  if (!label || label === r.label) return
  const other = roleKey(label) !== r.key ? orgRoles(doc).find((x) => x.key === roleKey(label)) : undefined
  doc.transact(() => {
    for (const id of r.links) setVal(doc, user, getThing(doc, id)!, 'role', other?.label ?? label)
    if (!r.id) return
    if (other?.id) softDeleteThing(doc, user, r.id)
    else setVal(doc, user, getThing(doc, r.id)!, 'label', other?.label ?? label)
  })
}

/** Remove a role from the list and from everybody who has it; the connections stay. */
export function deleteRole(doc: Y.Doc, user: string, r: RoleInfo) {
  doc.transact(() => {
    for (const id of r.links) setVal(doc, user, getThing(doc, id)!, 'role', '')
    if (r.id) softDeleteThing(doc, user, r.id)
  })
}
