import { tr } from '../i18n'
import type * as Y from 'yjs'
import { LEGAL_FORMS } from './legalForms'
import { categoryOf, collator, detailVal, displayName, getThing, isDepartment, kindOf, LINK_DETAIL_KEYS, linkEnded, linksOf, liveCategories, liveLinks, liveThings, propsOf, propValue, setVal, val, type CategoryInfo, type Link } from './ops'
import { orgOrder, orgStructure } from './orgTree'
import { googleCid } from './placeLinks'
import { KIND, type YThing } from './schema'

/*
 * What Settings → "Organisationen aufräumen" finds: connections between organisations that don't
 * say how they hang together, connections said twice, and organisations entered twice.
 */

const orgLinks = (doc: Y.Doc) => liveLinks(doc).filter((l) => kindOf(getThing(doc, l.from)) === KIND.org && kindOf(getThing(doc, l.to)) === KIND.org)

/** The categories to answer with: above/below (one that isn't just the reverse of the other), and loose. */
export function orgAnswerCategories(doc: Y.Doc): { structure?: CategoryInfo; loose?: CategoryInfo } {
  const all = liveCategories(doc)
  return {
    structure: all.find((c) => c.type === 'part-of') ?? all.find((c) => c.type === 'umbrella'),
    loose: all.find((c) => c.type === 'together'),
  }
}

/** Connections between organisations that leave open how they hang together ("kennt", "ist Mitglied von" …). */
export const vagueOrgLinks = (doc: Y.Doc): Link[] => orgLinks(doc).filter((l) => !orgOrder(doc, l) && categoryOf(doc, l.category).type !== 'together' && l.category !== 'founded')

/** Say that `child` belongs to the other end. */
export function makePartOf(doc: Y.Doc, user: string, l: Link, child: string, cat: CategoryInfo) {
  const parent = child === l.from ? l.to : l.from
  const start = cat.type === 'umbrella' ? parent : child
  doc.transact(() => {
    setVal(doc, user, l.t, 'category', cat.id)
    setVal(doc, user, l.t, 'dir', start === l.from ? 'ab' : 'ba')
  })
}

/** Abbreviations only ("GmbH", "e.V."): a "Stiftung" in the name does tell two apart. */
const forms = new Set([
  'co',
  ...LEGAL_FORMS.flatMap((g) => g.items.flatMap((f) => [f.short, f.nonprofitShort ?? '']))
    .filter((s) => /\.|\p{Lu}.*\p{Lu}/u.test(s))
    .map((s) => words(s).join('')),
])
function words(name: string) {
  return name
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\p{M}.]+/gu, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}
/** A name without what doesn't tell organisations apart: case, dots, accents, and the legal form at its end. */
export function orgNameKey(name: string) {
  const w = words(name.replace(/\be\.?\s+v\.?(?=\s|$)/gi, 'eV'))
  while (w.length > 1 && forms.has(w[w.length - 1])) w.pop()
  return w.join(' ')
}

/** A guess which one is below: "Siemens Energy" starts with "Siemens"; an existing direction counts as well ("Mitglied von"). */
export function guessChild(doc: Y.Doc, l: Link): string | null {
  const a = orgNameKey(displayName(getThing(doc, l.from))), b = orgNameKey(displayName(getThing(doc, l.to)))
  if (a !== b && a.startsWith(b + ' ')) return l.from
  if (a !== b && b.startsWith(a + ' ')) return l.to
  if (l.category === 'member-of' && l.dir !== 'both') return l.dir === 'ab' ? l.from : l.to
  return null
}

/** `via`: the organisations that already say it (empty: the same two are connected twice). */
export type RedundantOrgLink = { l: Link; via: string[] }

/** Connections without role, period or note that say what others already say. */
export function redundantOrgLinks(doc: Y.Doc): RedundantOrgLink[] {
  const out: RedundantOrgLink[] = []
  const { above } = orgStructure(doc)
  const gone = new Set<string>()
  const plain = (l: Link) => LINK_DETAIL_KEYS.every((k) => !detailVal(l.t, k).trim())
  const same = (x: Link, y: Link) => {
    const ox = orgOrder(doc, x), oy = orgOrder(doc, y)
    if (ox || oy) return ox?.child === oy?.child && ox?.parent === oy?.parent
    return x.category === y.category && ((x.from === y.from && (x.dir === y.dir || x.dir === 'both')) || (x.from === y.to && (x.dir === 'both' || (y.dir !== 'both' && x.dir !== y.dir))))
  }
  const links = orgLinks(doc)
  const between = new Map<string, Link[]>()
  for (const l of links) {
    const key = [l.from, l.to].sort().join('|')
    between.set(key, [...(between.get(key) ?? []), l])
  }
  for (const list of between.values())
    for (const l of list) {
      if (!plain(l) || !list.some((x) => x !== l && !gone.has(x.id) && !linkEnded(x) && same(l, x))) continue
      gone.add(l.id)
      out.push({ l, via: [] })
    }
  /** The way up from `id` to `top` that doesn't use the connection itself. */
  const wayUp = (id: string, top: string, seen: Set<string>): string[] | null => {
    for (const s of above.get(id) ?? []) {
      if (gone.has(s.l.id) || linkEnded(s.l) || seen.has(s.id)) continue
      if (s.id === top) return []
      seen.add(s.id)
      const rest = wayUp(s.id, top, seen)
      if (rest) return [s.id, ...rest]
    }
    return null
  }
  for (const l of links) {
    const o = orgOrder(doc, l)
    if (!o || gone.has(l.id) || !plain(l)) continue
    gone.add(l.id)
    const via = wayUp(o.child, o.parent, new Set([o.child]))
    if (via?.length) out.push({ l, via })
    else gone.delete(l.id)
  }
  return out
}

const mapPage = (t: YThing | undefined) => propsOf(t, 'url').map(([, p]) => googleCid(propValue(p))).find((c) => !!c)

/** Organisations with the same name (see orgNameKey), oldest first in each group. */
export function duplicateOrgs(doc: Y.Doc): string[][] {
  const byKey = new Map<string, string[]>()
  for (const [id, t] of liveThings(doc, KIND.org)) {
    const name = orgNameKey(val(t, 'name'))
    // departments of different organisations share names ("Finanzen")
    const key = name && isDepartment(t) ? `${name}|${(orgStructure(doc).above.get(id) ?? []).map((s) => s.id).sort().join()}` : name
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), id])
  }
  const age = (id: string) => (getThing(doc, id)?.get('createdAt') as number) ?? 0
  return [...byKey.values()]
    // branches that Google Maps knows as different places are no duplicates
    .filter((ids) => ids.length > 1 && !(ids.every((id) => mapPage(getThing(doc, id))) && new Set(ids.map((id) => mapPage(getThing(doc, id)))).size === ids.length))
    .map((ids) => ids.sort((a, b) => age(a) - age(b)))
    .sort((a, b) => collator.compare(displayName(getThing(doc, a[0])), displayName(getThing(doc, b[0]))))
}

/** "5 Verbindungen": how much hangs on an organisation, to tell two of the same name apart. */
export const linkCount = (doc: Y.Doc, id: string) => {
  const n = linksOf(doc, id).length
  return n === 1 ? '1 Verbindung' : tr('common.n-connections', { n })
}

