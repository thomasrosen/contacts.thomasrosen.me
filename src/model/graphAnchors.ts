import type * as Y from 'yjs'
import { countryName, partsOf } from './address'
import { GENERATIONS, parseBirthday } from './dashboard'
import { kindOf, orgLinksOf, propsOf, propValue, val } from './ops'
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
export type GraphAnchor = { id: string; label: string; weight: number; members: string[]; between?: boolean }

export const ANCHOR_WEIGHT = { org: 1, street: 0.8, sublocality: 0.55, postalCode: 0.45, locality: 0.3, familyName: 0.15 }

/**
 * Coarse places (postcode area, county, region, country): too wide to hold a group together, but
 * they say which groups belong near each other (Bonn next to Köln, not next to Berlin). Only used
 * to arrange the groups, never as anchors inside a group.
 */
export const AREA_WEIGHT = { postalArea: 0.3, county: 0.25, postalZone: 0.15, region: 0.15, country: 0.05 }

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ').replace(/str(\.|asse)\b/g, 'straße')

/**
 * Traits for the grouping „Verbindungen + Merkmale“: every value becomes an invisible node all
 * people with it hang on (like SA-Cluster, Zhou/Cheng/Yu 2009). Weight per trait compared to a
 * connection (1); it is multiplied by how rare the value is (ln(N/n) / ln N), so a value nearly
 * everybody shares ("Deutschland") pulls only a little, a rare one strongly.
 */
export const TRAITS = [
  { key: 'org', label: 'Organisationen', weight: 1 },
  { key: 'pastOrg', label: 'Frühere Organisationen', weight: 0.5 },
  { key: 'street', label: 'Straße', weight: 0.8 },
  { key: 'sublocality', label: 'Kiez / Stadtteil', weight: 0.55 },
  { key: 'postalCode', label: 'Postleitzahl', weight: 0.45 },
  { key: 'locality', label: 'Stadt', weight: 0.4 },
  { key: 'county', label: 'Landkreis', weight: 0.3 },
  { key: 'region', label: 'Region / Bundesland', weight: 0.25 },
  { key: 'country', label: 'Land', weight: 0.15 },
  { key: 'pastPlace', label: 'Herkunft und frühere Orte', weight: 0.5 },
  { key: 'decade', label: 'Geburtsjahrzehnt', weight: 0.2 },
  { key: 'generation', label: 'Generation', weight: 0.1 },
  { key: 'familyName', label: 'Familienname', weight: 0.15 },
  { key: 'language', label: 'Sprachen', weight: 0.2 },
  { key: 'social', label: 'Social-Media-Plattformen', weight: 0.1 },
] as const
export type TraitKey = (typeof TRAITS)[number]['key']
export const ALL_TRAITS: TraitKey[] = TRAITS.map((t) => t.key)

/** Born / grew up: where someone comes from, not where they live */
const ORIGIN = /born|grew|geboren|aufgewachsen|kindheit/i

export function traitAnchors(doc: Y.Doc, visible: Set<string>, enabled: Iterable<TraitKey>): GraphAnchor[] {
  const on = new Set(enabled)
  const weight = Object.fromEntries(TRAITS.map((t) => [t.key, t.weight])) as Record<TraitKey, number>
  const { things } = getRoots(doc)
  const map = new Map<string, { label: string; weight: number; members: Set<string> }>()
  const add = (trait: TraitKey, key: string, label: string, id: string, factor = 1) => {
    if (!on.has(trait)) return
    const k = trait + ':' + key
    const a = map.get(k)
    if (a) {
      a.members.add(id)
      a.weight = Math.max(a.weight, weight[trait] * factor)
    } else map.set(k, { label, weight: weight[trait] * factor, members: new Set([id]) })
  }
  let people = 0
  for (const id of visible) {
    const t = things.get(id)
    if (kindOf(t) !== KIND.person) continue
    people++
    for (const x of orgLinksOf(doc, id)) {
      const ended = !!val(x.l.t, 'end').trim()
      if (ended) add('pastOrg', norm(x.name), x.name + ' (früher)', id)
      else if (!visible.has(x.orgId)) add('org', norm(x.name), x.name, id)
    }
    const orgText = val(t, 'org').trim()
    if (orgText) add('org', norm(orgText), orgText, id)
    for (const [, p] of propsOf(t, 'adr')) {
      const a = partsOf(p)
      const past = !!String(p.get('end') ?? '').trim() || ORIGIN.test(String(p.get('label') ?? ''))
      const cc = (a.country ?? '').toUpperCase()
      const town = a.locality?.trim() ?? ''
      const pc = a.postalCode?.trim() ?? ''
      // where someone lived or comes from: the same places, as traits of their own with less weight
      const place = (trait: Exclude<TraitKey, 'pastPlace'>, key: string, label: string) =>
        past ? add('pastPlace', trait + ':' + key, label, id, weight[trait]) : add(trait, key, label, id)
      if (a.street && (town || pc)) place('street', `${cc}|${norm(town || pc)}|${norm(a.street)}`, `${a.street.trim()}, ${town || pc}`)
      if (a.sublocality && town) place('sublocality', `${cc}|${norm(town)}|${norm(a.sublocality)}`, a.sublocality.trim())
      if (pc) place('postalCode', `${cc}|${norm(pc)}`, `${pc} ${town}`.trim())
      if (town) place('locality', `${cc}|${norm(town)}`, town)
      if (a.county?.trim()) place('county', `${cc}|${norm(a.county)}`, a.county.trim())
      if (a.region?.trim()) place('region', `${cc}|${norm(a.region)}`, a.region.trim())
      if (cc) place('country', cc, countryName(cc) || cc)
    }
    const family = val(t, 'familyName').trim()
    if (family) add('familyName', norm(family), 'Familie ' + family, id)
    const bday = propsOf(t, 'date').find(([, p]) => String(p.get('label') ?? '').toLowerCase() === 'geburtstag' && propValue(p).trim())
    const year = bday ? (parseBirthday(propValue(bday[1]).trim())?.y ?? Number(propValue(bday[1]).trim().match(/^(\d{4})/)?.[1] ?? 0)) : 0
    if (year > 1800) {
      const decade = Math.floor(year / 10) * 10
      add('decade', String(decade), `${decade}er`, id)
      const gen = GENERATIONS.find((g) => year >= g.from && year <= g.to)
      if (gen) add('generation', gen.key, gen.label, id)
    }
    for (const [, p] of propsOf(t, 'lang')) {
      const code = propValue(p).trim()
      if (code) add('language', code.toLowerCase(), languageName(code), id)
    }
    for (const [, p] of propsOf(t, 'social')) {
      const platform = String(p.get('label') ?? '').trim()
      if (platform && propValue(p).trim()) add('social', norm(platform), platform, id)
    }
  }
  // rarer values count more; a value everybody has says nothing
  const N = Math.max(2, people)
  return [...map.entries()]
    .map(([id, a]) => ({ id, label: a.label, weight: (a.weight * Math.log(N / a.members.size)) / Math.log(N), members: [...a.members].sort() }))
    .filter((a) => a.members.length >= 2 && a.weight >= 0.005)
    .sort((x, y) => (x.id < y.id ? -1 : 1))
}

const languageNames = (() => {
  try {
    return new Intl.DisplayNames(['de'], { type: 'language' })
  } catch {
    return null
  }
})()
/** A language tag ("de", "ksh", "de-AT") → its German name ("Deutsch", "Kölsch", "Österreichisches Deutsch"). */
export function languageName(code: string) {
  try {
    return languageNames?.of(code) ?? code
  } catch {
    return code
  }
}

export function graphAnchors(doc: Y.Doc, visible: Set<string>): GraphAnchor[] {
  const { things } = getRoots(doc)
  const map = new Map<string, { label: string; weight: number; members: Set<string>; between?: boolean }>()
  const add = (key: string, label: string, weight: number, id: string, between?: boolean) => {
    const a = map.get(key)
    if (a) a.members.add(id)
    else map.set(key, { label, weight, members: new Set([id]), ...(between ? { between } : {}) })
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
      // the wider area: postcodes that start alike are close (DE: 53… Bonn, 50… Köln, 5… the region)
      const digits = /^\d{4,}$/.test(pc) ? pc : ''
      if (digits) add(`parea:${cc}|${digits.slice(0, 2)}`, digits.slice(0, 2) + '…', AREA_WEIGHT.postalArea, id, true)
      if (digits) add(`pzone:${cc}|${digits[0]}`, digits[0] + '…', AREA_WEIGHT.postalZone, id, true)
      if (a.county?.trim()) add(`county:${cc}|${norm(a.county)}`, a.county.trim(), AREA_WEIGHT.county, id, true)
      if (a.region?.trim()) add(`region:${cc}|${norm(a.region)}`, a.region.trim(), AREA_WEIGHT.region, id, true)
      if (cc) add(`country:${cc}`, cc, AREA_WEIGHT.country, id, true)
    }
    const family = val(t, 'familyName').trim()
    if (family) add('family:' + norm(family), 'Familie ' + family, ANCHOR_WEIGHT.familyName, id)
  }
  // a trait shared by nearly everybody says nothing about groups
  const max = Math.max(20, visible.size * 0.5)
  return [...map.entries()]
    .filter(([, a]) => a.members.size >= 2 && (a.between || a.members.size <= max))
    .map(([id, a]) => ({ id, label: a.label, weight: a.weight, members: [...a.members].sort(), ...(a.between ? { between: true } : {}) }))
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
