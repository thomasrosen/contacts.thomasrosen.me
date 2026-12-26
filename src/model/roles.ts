import { tr } from '../i18n'
import type * as Y from 'yjs'
import { collator, createThing, getThing, kindOf, liveLinks, liveThings, memoDoc, setVal, softDeleteThing, val, type Link } from './ops'
import { KIND } from './schema'

/*
 * Roles of people in organisations ("Vorsitz", "Presse"). On a connection the role is plain text,
 * so anything can be typed. What is known about a role as such, its type, is on a thing of kind
 * `role` (label, roleType), matched by name without regard to case. Roles that are merely used
 * have none.
 */

/**
 * Types of roles (stored as `roleType`, like a category's type): fixed values that say the same
 * across organisations, whatever the role is called there. `leads`: whoever has it leads.
 */
const type = <K extends string>(key: K, label: string, leads = false) => ({ key, label, leads })
export const ROLE_TYPE_GROUPS = [
  { label: tr('roles.type-lead'), items: [type('lead', tr('roles.type-lead'), true), type('deputy', tr('roles.type-deputy'), true), type('board', tr('roles.type-board'), true), type('management', tr('roles.type-management'), true)] },
  { label: tr('roles.types-contact'), items: [type('contact', tr('roles.type-contact')), type('press', tr('roles.type-press')), type('trust', tr('roles.type-trust'))] },
  {
    label: tr('roles.types-tasks'),
    items: [
      type('finance', tr('roles.type-finance')),
      type('administration', tr('roles.type-administration')),
      type('staff', tr('roles.type-staff')),
      type('legal', tr('roles.type-legal')),
      type('it', tr('roles.type-it')),
      type('marketing', tr('roles.type-marketing')),
      type('events', tr('roles.type-events')),
      type('membership', tr('roles.type-membership')),
      type('youth', tr('roles.type-youth')),
      type('sales', tr('roles.type-sales')),
      type('support', tr('roles.type-support')),
    ],
  },
  {
    label: tr('roles.types-officers'),
    items: [
      type('privacy', tr('roles.type-privacy')),
      type('safety', tr('roles.type-safety')),
      type('equality', tr('roles.type-equality')),
      type('environment', tr('roles.type-environment')),
      type('protection', tr('roles.type-child-safety')),
    ],
  },
  { label: tr('roles.types-bodies'), items: [type('secretary', tr('roles.type-secretary')), type('audit', tr('roles.type-audit')), type('supervisory', tr('roles.type-supervisory')), type('council', tr('roles.type-works-council'))] },
]
export type RoleType = (typeof ROLE_TYPE_GROUPS)[number]['items'][number]
const TYPES = new Map<string, RoleType>(ROLE_TYPE_GROUPS.flatMap((g) => g.items.map((t) => [t.key, t] as [string, RoleType])))

export type RoleInfo = {
  /** the name in lower case, which tells roles apart */
  key: string
  label: string
  /** the thing, when something was set for this role */
  id?: string
  type?: RoleType
  /** the connections with this role */
  links: string[]
}

export const roleKey = (s: string) => s.trim().toLowerCase()

/** What is set for roles, by name. */
const definedRoles = (doc: Y.Doc) =>
  memoDoc(doc, 'definedRoles', { keys: ['label', 'roleType'] }, () => {
    const out = new Map<string, { id: string; label: string; type?: RoleType }>()
    for (const [id, t] of liveThings(doc, KIND.role)) {
      const label = val(t, 'label').trim()
      if (label && !out.has(roleKey(label))) out.set(roleKey(label), { id, label, type: TYPES.get(val(t, 'roleType')) })
    }
    return out
  })

export const roleTypeOf = (doc: Y.Doc, role: string) => definedRoles(doc).get(roleKey(role))?.type
export const isLeadRole = (doc: Y.Doc, role: string) => !!roleTypeOf(doc, role)?.leads

/** Between a person and an organisation, the only connections this list is about. */
const inOrg = (doc: Y.Doc, l: Link) => {
  const kinds = [l.from, l.to].map((id) => kindOf(getThing(doc, id)))
  return kinds.includes(KIND.person) && kinds.includes(KIND.org)
}

/** Every role people have in organisations, and those set up but not used yet. */
export const orgRoles = (doc: Y.Doc): RoleInfo[] =>
  memoDoc(doc, 'orgRoles', { links: true, keys: ['role', 'label', 'roleType'] }, () => {
    const out = new Map<string, RoleInfo>()
    for (const [key, d] of definedRoles(doc)) out.set(key, { key, label: d.label, id: d.id, type: d.type, links: [] })
    for (const l of liveLinks(doc)) {
      const label = val(l.t, 'role').trim()
      if (!label || !inOrg(doc, l)) continue
      const known = out.get(roleKey(label))
      if (known) known.links.push(l.id)
      else out.set(roleKey(label), { key: roleKey(label), label, links: [l.id] })
    }
    return [...out.values()].sort((a, b) => Number(!!b.type?.leads) - Number(!!a.type?.leads) || b.links.length - a.links.length || collator.compare(a.label, b.label))
  })

/** Say what type a role is ('' = none); counts for everybody who has it. */
export function setRoleType(doc: Y.Doc, user: string, label: string, type: string) {
  const known = definedRoles(doc).get(roleKey(label))
  if (known) setVal(doc, user, getThing(doc, known.id)!, 'roleType', type || 'none')
  else if (label.trim() && type) createRole(doc, user, label, type)
}

export const createRole = (doc: Y.Doc, user: string, label: string, type = '') =>
  createThing(doc, user, KIND.role, [
    { key: 'label', value: label.trim() },
    { key: 'roleType', value: type || 'none' },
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
