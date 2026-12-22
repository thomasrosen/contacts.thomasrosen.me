import type * as Y from 'yjs'
import { addLink, categoryOf, displayName, getThing, kindOf, linkEnded, linksBetween, liveCategories, liveLinks, memoDoc, propsOf, setProp, setVal, sortByPeriod, val, collator, type Link } from './ops'
import { KIND } from './schema'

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

/**
 * The organisations above one a person is connected to, with the connection they already have
 * there. Offered when someone joins a sub-organisation, never connected silently.
 */
export const parentMemberships = (doc: Y.Doc, person: string, org: string) => orgsAbove(doc, org).map((id) => ({ id, l: sortByPeriod(linksBetween(doc, person, id))[0] as Link | undefined }))

/** The same connection (kind and period, without the role) with another organisation. */
export function copyMembership(doc: Y.Doc, user: string, l: Link, person: string, org: string) {
  doc.transact(() => {
    const away = l.dir === 'both' ? 'both' : (l.from === person) === (l.dir === 'ab') ? 'ab' : 'ba'
    const t = getThing(doc, addLink(doc, user, person, org, l.category, away))!
    for (const key of ['start', 'end']) {
      const p = propsOf(l.t, key)[0]?.[1]
      const approx = p?.get('approx') as string | undefined
      if (!val(l.t, key)) continue
      setVal(doc, user, t, key, val(l.t, key))
      if (approx) setProp(doc, user, t, propsOf(t, key)[0][0], 'approx', approx)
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
  if (ends.length === 2) groups.push(group('Schon benutzt', where((u) => u.orgs.length === 2)), group('Vorschläge', ORG_ROLES))
  else {
    const [org] = ends
    if (org) {
      groups.push(group(displayName(getThing(doc, org)), inOrgs(new Set([org]))))
      groups.push(group('Darüber und darunter', inOrgs(new Set([...orgsAbove(doc, org, true), ...orgsBelow(doc, org, true)]))))
    } else groups.push(group('Zwischen Personen', where((u) => !u.orgs.length)))
    groups.push(group(org ? 'Andere Organisationen' : 'In Organisationen', [...where((u) => u.orgs.length === 1), ...(org ? ['Gründungsmitglied'] : [])]))
    if (org) groups.push(group('Zwischen Personen', where((u) => !u.orgs.length)))
  }
  return groups.filter((g) => g.items.length)
}
