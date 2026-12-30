import { locale } from '../i18n'
import type * as Y from 'yjs'
import { dateVal, displayName, getThing, kindOf, linksOf, type Link } from './ops'
import { orgsAbove } from './orgTree'
import { parsePartialDate } from './period'
import { KIND } from './schema'

/** A connection of the person to an organisation. */
export type ExperienceEntry = { org: string; l: Link }
/** Entries shown together under one organisation: its own and those of what is below it. */
export type ExperienceGroup = { org: string; entries: ExperienceEntry[] }

/** Start (to the day), then end (ongoing = later than any). Only the end known: it began before that, so it counts by it. No year at all: last. */
function startKey(l: Link): [number, number] {
  const day = (iso: string) => {
    const p = parsePartialDate(iso)
    return p ? p.y * 10000 + (p.m ?? 1) * 100 + (p.d ?? 1) : null
  }
  const start = day(dateVal(l.t, 'start')), end = day(dateVal(l.t, 'end'))
  return [start ?? end ?? -Infinity, end ?? Infinity]
}

/** What began last comes first. */
const byStart = (a: Link, b: Link) => {
  const [as, ae] = startKey(a), [bs, be] = startKey(b)
  return as === bs ? (ae === be ? 0 : be - ae) : bs - as
}

/**
 * A person's organisations, what began last first. Sub-organisations and departments are gathered
 * under the organisation above them: the one that holds most of them, of several the nearest. The
 * person need not be in that one themselves (Stadtchor Nord and Stadtchor Süd → Stadtchor). One
 * without another next to it stays on its own. A group stands where its newest entry does.
 */
export function experienceGroups(doc: Y.Doc, person: string): ExperienceGroup[] {
  const entries = linksOf(doc, person, true).flatMap((l): ExperienceEntry[] => {
    const org = l.from === person ? l.to : l.from
    return kindOf(getThing(doc, org)) === KIND.org ? [{ org, l }] : []
  })
  const name = (id: string) => displayName(getThing(doc, id))
  const byName = (a: string, b: string) => name(a).localeCompare(name(b), locale) || (a < b ? -1 : 1)

  const left = new Set(entries.map((e) => e.org))
  /** every organisation that could lead a group → those of the person it would hold */
  const holds = new Map<string, string[]>()
  for (const org of left) for (const top of [org, ...orgsAbove(doc, org)]) holds.set(top, [...(holds.get(top) ?? []), org])
  const depth = new Map([...holds.keys()].map((id) => [id, orgsAbove(doc, id).length]))

  const groups: ExperienceGroup[] = []
  while (left.size) {
    const [org, members] = [...holds]
      .map(([id, orgs]) => [id, orgs.filter((o) => left.has(o))] as const)
      .filter(([id, orgs]) => orgs.length > 1 || orgs[0] === id)
      .sort(([a, x], [b, y]) => y.length - x.length || depth.get(b)! - depth.get(a)! || byName(a, b))[0]
    members.forEach((o) => left.delete(o))
    groups.push({ org, entries: entries.filter((e) => members.includes(e.org)).sort((a, b) => byStart(a.l, b.l) || byName(a.org, b.org)) })
  }
  return groups.sort((a, b) => byStart(a.entries[0].l, b.entries[0].l) || byName(a.org, b.org))
}
