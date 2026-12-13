import type * as Y from 'yjs'
import { partsOf } from './address'
import { kindOf, orgLinksOf, propsOf, val } from './ops'
import { getRoots, KIND } from './schema'

/**
 * Shared traits that pull people together in the graph layout, without being drawn ("anchors"):
 * people of the same organisation, street, part of town, postcode, town or family name.
 * Weights say how much a shared trait counts, compared to a connection (1): organisation first,
 * then places from fine to coarse, family name last (people with the same family name are often
 * not related). Only current things count (no end date). Organisations that are shown in the graph
 * are nodes of their own and pull through their connections instead. Core members are listed too
 * (they don't pull, but their traits help to place them next to the group they fit best).
 */
export type GraphAnchor = { id: string; label: string; weight: number; members: string[] }

export const ANCHOR_WEIGHT = { org: 1, street: 0.8, sublocality: 0.55, postalCode: 0.45, locality: 0.3, familyName: 0.15 }

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ').replace(/str(\.|asse)\b/g, 'straße')

export function graphAnchors(doc: Y.Doc, visible: Set<string>): GraphAnchor[] {
  const { things } = getRoots(doc)
  const map = new Map<string, { label: string; weight: number; members: Set<string> }>()
  const add = (key: string, label: string, weight: number, id: string) => {
    const a = map.get(key)
    if (a) a.members.add(id)
    else map.set(key, { label, weight, members: new Set([id]) })
  }
  for (const id of visible) {
    const t = things.get(id)
    if (kindOf(t) !== KIND.person) continue
    for (const x of orgLinksOf(doc, id)) if (!val(x.l.t, 'end').trim() && !visible.has(x.orgId)) add('org:' + norm(x.name), x.name, ANCHOR_WEIGHT.org, id)
    const orgText = val(t, 'org').trim()
    if (orgText) add('org:' + norm(orgText), orgText, ANCHOR_WEIGHT.org, id)
    for (const [, p] of propsOf(t, 'adr')) {
      if (String(p.get('end') ?? '').trim()) continue
      const a = partsOf(p)
      const cc = (a.country ?? '').toUpperCase()
      const town = a.locality?.trim() ?? ''
      const pc = a.postalCode?.trim() ?? ''
      if (a.street && (town || pc)) add(`street:${cc}|${norm(town || pc)}|${norm(a.street)}`, `${a.street.trim()}, ${town || pc}`, ANCHOR_WEIGHT.street, id)
      if (a.sublocality && town) add(`sub:${cc}|${norm(town)}|${norm(a.sublocality)}`, a.sublocality.trim(), ANCHOR_WEIGHT.sublocality, id)
      if (pc) add(`pc:${cc}|${norm(pc)}`, `${pc} ${town}`.trim(), ANCHOR_WEIGHT.postalCode, id)
      if (town) add(`town:${cc}|${norm(town)}`, town, ANCHOR_WEIGHT.locality, id)
    }
    const family = val(t, 'familyName').trim()
    if (family) add('family:' + norm(family), 'Familie ' + family, ANCHOR_WEIGHT.familyName, id)
  }
  // a trait shared by nearly everybody says nothing about groups
  const max = Math.max(20, visible.size * 0.5)
  return [...map.entries()]
    .filter(([, a]) => a.members.size >= 2 && a.members.size <= max)
    .map(([id, a]) => ({ id, label: a.label, weight: a.weight, members: [...a.members].sort() }))
    .sort((x, y) => (x.id < y.id ? -1 : 1))
}

/** How strongly a connection of this category ties two people together in the layout. */
export function categoryWeight(category: string) {
  switch (category) {
    case 'sibling':
      return 2.5
    case 'works-at':
    case 'volunteers-at':
    case 'member-of':
    case 'founded':
      return 1.5
    default:
      return 1
  }
}
