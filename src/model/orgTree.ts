import { tr } from '../i18n'
import type * as Y from 'yjs'
import { categoriesOf } from './places'
import { ORG_DATE_LABELS } from './fields'
import { orgKindInfo } from './legalForms'
import { addLink, categoryOf, collator, copyLinkDetails, dateWithLabel, defaultDir, displayName, fittingCategories, getThing, isDepartment, kindOf, linkEnded, linksBetween, linksOf, liveCategories, liveLinks, memoDoc, propValue, setProp, sortByPeriod, val, type Link, dateOf, dateVal, setDate } from './ops'
import { isLeadRole, orgRoles } from './roles'
import { KIND, type YProp, type YThing } from './schema'

/*
 * How organisations hang together, read from the categories' types (see CategoryType): "part-of"
 * ("gehört zu", the start is below the end) and its reverse "umbrella". One connection per pair,
 * shown on both sides. What the lower one is ("Landesverband", "Tochterfirma") is the
 * connection's role.
 */

/** Suggested for what an organisation is towards the one above it. */
export const ORG_ROLES = ['Landesverband', 'Kreisverband', 'Ortsgruppe', 'Tochterfirma', 'Niederlassung', 'Arbeitsgruppe']

/** A step in the structure: the other organisation and the connection that says so. */
export type OrgStep = { id: string; l: Link }
type OrgStructure = { above: Map<string, OrgStep[]>; below: Map<string, OrgStep[]> }

/** For a connection that puts one organisation below another: which is which, else null. */
export function orgOrder(doc: Y.Doc, l: Link): { child: string; parent: string } | null {
  const type = categoryOf(doc, l.category).type
  if ((type !== 'part-of' && type !== 'umbrella') || l.dir === 'both') return null
  if (kindOf(getThing(doc, l.from)) !== KIND.org || kindOf(getThing(doc, l.to)) !== KIND.org) return null
  const [start, end] = l.dir === 'ab' ? [l.from, l.to] : [l.to, l.from]
  return type === 'part-of' ? { child: start, parent: end } : { child: end, parent: start }
}

/** Every step up and down, former ones included. */
export function orgStructure(doc: Y.Doc): OrgStructure {
  return memoDoc(doc, 'orgStructure', { links: true, keys: ['categoryType', 'directed', 'fromKinds', 'toKinds'] }, () => {
    const above = new Map<string, OrgStep[]>(), below = new Map<string, OrgStep[]>()
    const push = (m: Map<string, OrgStep[]>, key: string, step: OrgStep) => {
      const list = m.get(key)
      if (list) list.push(step)
      else m.set(key, [step])
    }
    for (const l of liveLinks(doc)) {
      const o = orgOrder(doc, l)
      if (!o || o.child === o.parent) continue
      push(above, o.child, { id: o.parent, l })
      push(below, o.parent, { id: o.child, l })
    }
    return { above, below }
  })
}

/** All organisations above (or below) one, nearest first; only through steps that still hold. */
function walk(steps: Map<string, OrgStep[]>, id: string, former = false) {
  const seen = new Set([id])
  const out: string[] = []
  let level = [id]
  while (level.length) {
    const next: string[] = []
    for (const x of level)
      for (const s of steps.get(x) ?? []) {
        if (seen.has(s.id) || (!former && linkEnded(s.l))) continue
        seen.add(s.id)
        next.push(s.id)
      }
    out.push(...next)
    level = next
  }
  return out
}
export const orgsAbove = (doc: Y.Doc, id: string, former = false) => walk(orgStructure(doc).above, id, former)
export const orgsBelow = (doc: Y.Doc, id: string, former = false) => walk(orgStructure(doc).below, id, former)

/** Put one organisation below another. Returns the connection, or null when there is no category for it (all deleted). */
export function addPartOf(doc: Y.Doc, user: string, child: string, parent: string) {
  const cats = liveCategories(doc).filter((c) => c.type === 'part-of' || c.type === 'umbrella')
  const cat = cats.find((c) => c.type === 'part-of') ?? cats[0]
  if (!cat) return null
  const existing = linksBetween(doc, child, parent).find((l) => orgOrder(doc, l)?.child === child && !linkEnded(l))
  if (existing) return existing.id
  return cat.type === 'part-of' ? addLink(doc, user, child, parent, cat.id, 'ab') : addLink(doc, user, parent, child, cat.id, 'ab')
}

/** The line under an organisation's name: a department says of which organisation, one without a legal form its categories (unless they stand next to it anyway). */
export function orgSubInfo(doc: Y.Doc, id: string, t: YThing | undefined, categories = true) {
  const info = orgKindInfo(t)
  if (categories && info === tr('legalForm.org')) return categoriesOf(doc, t).filter((c) => !c.past).map((c) => c.label).join(', ') || info
  const parent = isDepartment(t) && (orgStructure(doc).above.get(id) ?? []).find((s) => !linkEnded(s.l))
  return parent ? info.replace(tr('legalForm.department'), tr('roles.department-of', { id: displayName(getThing(doc, parent.id)) })) : info
}

// ---------------------------------------------------------------- people in an organisation

const personIn = (doc: Y.Doc, l: Link) => [l.from, l.to].find((id) => kindOf(getThing(doc, id)) === KIND.person)
/** Whether the role on a connection is a leading one (see roles.ts). */
export const isLead = (doc: Y.Doc, l: Link) => isLeadRole(doc, val(l.t, 'role'))

/** Who leads an organisation now. */
export const leadsOf = (doc: Y.Doc, org: string) => [...new Set(linksOf(doc, org).filter((l) => isLead(doc, l) && !linkEnded(l)).flatMap((l) => personIn(doc, l) ?? []))]

/** The category for someone new in it: like they are connected to the organisation above a department, else the usual one. */
function belongsCategory(doc: Y.Doc, person: string, org: string) {
  const fits = fittingCategories(doc, 'person', 'org')
  if (!isDepartment(getThing(doc, org))) return fits[0]
  const above = orgsAbove(doc, org).flatMap((id) => sortByPeriod(linksBetween(doc, person, id))).find((l) => !linkEnded(l))
  return fits.find((c) => c.id === above?.category) ?? fits.find((c) => c.id === 'member-of') ?? fits[0]
}

/** A new connection of a person to an organisation. */
export function addToOrg(doc: Y.Doc, user: string, person: string, org: string) {
  const c = belongsCategory(doc, person, org) ?? categoryOf(doc, 'knows')
  return addLink(doc, user, person, org, c.id, defaultDir(c, 'person', 'org'))
}

/** The connection to go by when offering the organisations above: the newest one. */
export const membershipIn = (doc: Y.Doc, person: string, org: string): Link | undefined => sortByPeriod(linksBetween(doc, person, org))[0]

/**
 * The organisations above one a person is connected to, with the connection they already have
 * there. Offered when someone joins a sub-organisation, never connected silently.
 */
export const parentMemberships = (doc: Y.Doc, person: string, org: string) => orgsAbove(doc, org).map((id) => ({ id, l: membershipIn(doc, person, id) }))

/** Connect a person to an organisation above, the same way and with the same period. */
export function copyMembership(doc: Y.Doc, user: string, l: Link, person: string, org: string) {
  doc.transact(() => {
    const id = addLink(doc, user, person, org, l.category, defaultDir(categoryOf(doc, l.category), 'person', 'org'))
    copyLinkDetails(doc, user, l.t, getThing(doc, id)!, ['start', 'end'])
  })
}

/** After an organisation was dissolved: the day, and who is still connected to it as if it went on. */
export function openAfterDissolved(doc: Y.Doc, org: string): { date: YProp; links: { l: Link; person: string }[] } | null {
  const date = dateWithLabel(getThing(doc, org), ORG_DATE_LABELS.dissolved)?.[1]
  const day = date && propValue(date).trim()
  if (!date || !day || !/^\d{4}/.test(day)) return null
  const links = linksOf(doc, org).flatMap((l) => {
    const person = personIn(doc, l)
    const start = dateVal(l.t, 'start').trim()
    // what somebody founded stays founded
    return person && !dateVal(l.t, 'end').trim() && l.category !== 'founded' && !(start && start.slice(0, day.length) > day) ? [{ l, person }] : []
  })
  return links.length ? { date, links } : null
}

/** End connections on the day the organisation was dissolved. */
export function endOnDissolved(doc: Y.Doc, user: string, date: YProp, links: Link[]) {
  doc.transact(() => {
    for (const l of links) {
      setDate(doc, user, l.t, 'end', propValue(date).trim())
      const approx = String(date.get('approx') ?? '')
      if (approx) setProp(doc, user, l.t, dateOf(l.t, 'end')![0], 'approx', approx)
    }
  })
}

// ---------------------------------------------------------------- suggested roles

export type RoleGroup = { label: string; items: string[] }

type UsedRole = { link: string; role: string; orgs: string[] }
/** Every role in use, with the organisations at its ends (none: between persons, two: between organisations). */
const usedRoles = (doc: Y.Doc) =>
  memoDoc(doc, 'usedRoles', { links: true, keys: ['role'] }, () =>
    liveLinks(doc).flatMap((l): UsedRole[] => {
      const role = val(l.t, 'role').trim()
      return role ? [{ link: l.id, role, orgs: [l.from, l.to].filter((id) => kindOf(getThing(doc, id)) === KIND.org) }] : []
    }),
  )

/**
 * Suggestions for the role of a connection, closest first: used in this organisation, in those
 * above and below it, then everywhere else. Between two organisations: what one is to the other.
 * What only this connection says is left out: it is what is being typed.
 */
export function roleSuggestions(doc: Y.Doc, l: Link): RoleGroup[] {
  const used = usedRoles(doc).filter((u) => u.link !== l.id)
  const ends = [l.from, l.to].filter((id) => kindOf(getThing(doc, id)) === KIND.org)
  const seen = new Set<string>()
  const group = (label: string, roles: string[]): RoleGroup => {
    const items = [...new Set(roles)].filter((r) => !seen.has(r)).sort(collator.compare)
    items.forEach((r) => seen.add(r))
    return { label, items }
  }
  const where = (fits: (u: UsedRole) => boolean) => used.filter(fits).map((u) => u.role)
  const inOrgs = (ids: Set<string>) => where((u) => u.orgs.length === 1 && ids.has(u.orgs[0]))
  const groups: RoleGroup[] = []
  if (ends.length === 2) groups.push(group(tr('roles.used'), where((u) => u.orgs.length === 2)), group(tr('common.suggestions'), ORG_ROLES))
  else {
    const [org] = ends
    if (org) {
      groups.push(group(displayName(getThing(doc, org)), inOrgs(new Set([org]))))
      groups.push(group(tr('roles.above-below'), inOrgs(new Set([...orgsAbove(doc, org, true), ...orgsBelow(doc, org, true)]))))
    } else groups.push(group(tr('roles.between-persons'), where((u) => !u.orgs.length)))
    groups.push(group(org ? tr('roles.other-orgs') : tr('roles.in-orgs'), [...where((u) => u.orgs.length === 1), ...(org ? ['Gründungsmitglied', ...orgRoles(doc).filter((r) => r.id).map((r) => r.label)] : [])]))
    if (org) groups.push(group(tr('roles.between-persons'), where((u) => !u.orgs.length)))
  }
  return groups.filter((g) => g.items.length)
}
