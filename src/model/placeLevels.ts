import { addressLines, countryName, DEFAULT_COUNTRY, linesToText, norm, type AddressParts, type AdrFacet, type AdrPartKey } from './address'
import { targetOf } from './geoData'

/*
 * Every part of an address is a place of its own: the house, its street, the postcode, the town,
 * the state, the country, and what somebody wrote down in between (a quarter, a district).
 *
 *   Hauptstraße 5a, 50667 Köln, Nordrhein-Westfalen, Deutschland
 *   → Hauptstraße 5a · Hauptstraße · 50667 Köln · Köln · Nordrhein-Westfalen · Deutschland
 *
 * Each lies in the next: that is the chain of an address (chainOf). A place is the address cut off
 * before it (cutTo), and two spellings are the same place when their keys are (partKey): case,
 * spaces and "Straße/Str." do not matter, everything else does. So a place never changes its name
 * because somebody edits an address: the address then simply lies in another place.
 *
 * Nothing of this is kept anywhere: the places come from the addresses that are there. Only what
 * somebody sets about one (a category, a position, a note) is kept, see placeParts.ts.
 */

/** Fine to coarse. */
export const LEVELS: AdrFacet[] = ['streetAddress', 'street', 'neighbourhood', 'sublocality', 'cityDistrict', 'postalCode', 'locality', 'county', 'region', 'country']

const ABOVE_TOWN: AdrPartKey[] = ['locality', 'county', 'region', 'country']
/** What a place of each level keeps of an address: itself and what it lies in. A quarter has no postcode: it can have many. */
const KEEPS: Record<AdrFacet, AdrPartKey[]> = {
  streetAddress: ['street', 'houseNumber', 'neighbourhood', 'sublocality', 'cityDistrict', 'postalCode', ...ABOVE_TOWN],
  street: ['street', 'neighbourhood', 'sublocality', 'cityDistrict', 'postalCode', ...ABOVE_TOWN],
  neighbourhood: ['neighbourhood', 'sublocality', 'cityDistrict', ...ABOVE_TOWN],
  sublocality: ['sublocality', 'cityDistrict', ...ABOVE_TOWN],
  cityDistrict: ['cityDistrict', ...ABOVE_TOWN],
  postalCode: ['postalCode', ...ABOVE_TOWN],
  locality: ABOVE_TOWN,
  county: ['county', 'region', 'country'],
  region: ['region', 'country'],
  country: ['country'],
}
/** The parts that are its name; the others say where it lies. */
export const NAMED_BY: Record<AdrFacet, AdrPartKey[]> = {
  streetAddress: ['street', 'houseNumber'],
  street: ['street'],
  neighbourhood: ['neighbourhood'],
  sublocality: ['sublocality'],
  cityDistrict: ['cityDistrict'],
  postalCode: ['postalCode', 'locality'],
  locality: ['locality'],
  county: ['county'],
  region: ['region'],
  country: ['country'],
}

/** One place of the chain: what it is, the address cut off before it, and what makes it the same place in another spelling. */
export type Part = { facet: AdrFacet; parts: AddressParts; key: string }

export const isLevel = (x: string): x is AdrFacet => (LEVELS as string[]).includes(x)

/** An address cut off before a level: only the place itself and what it lies in. */
export function cutTo(facet: AdrFacet, parts: AddressParts): AddressParts {
  const out: AddressParts = {}
  for (const k of KEEPS[facet]) if (parts[k]?.trim()) out[k] = parts[k]!.trim()
  return out
}

/** The same for every spelling of the same place; undefined when the address does not say this level. */
export function partKey(facet: AdrFacet, parts: AddressParts): string | undefined {
  if (facet !== 'postalCode') return targetOf(facet, parts)?.key
  const code = norm(parts.postalCode).replace(/[\s|]/g, '')
  return code ? `postal:${(parts.country || DEFAULT_COUNTRY).toLowerCase()}|${code}` : undefined
}

export function partAt(facet: AdrFacet, parts: AddressParts): Part | undefined {
  const key = partKey(facet, parts)
  return key ? { facet, parts: cutTo(facet, parts), key } : undefined
}

/** Every place an address lies in, the most exact first. A country nobody named is not guessed. */
export const chainOf = (parts: AddressParts): Part[] => LEVELS.flatMap((f) => (f === 'country' && !parts.country?.trim() ? [] : (partAt(f, parts) ?? [])))

/** What a place lies in, the nearest first. */
export const above = (p: Part): Part[] => chainOf(p.parts).slice(1)

/** What a place is called: "Hauptstraße 5a", "Hauptstraße", "50667 Köln", "Köln", "Deutschland". */
export function partTitle({ facet, parts }: Pick<Part, 'facet' | 'parts'>): string {
  if (facet === 'country') return countryName(parts.country || DEFAULT_COUNTRY)
  if (facet === 'streetAddress' || facet === 'postalCode') {
    // as the country writes it: the number before or after the street, the postcode before or after the town
    const own: AddressParts = { country: parts.country }
    for (const k of NAMED_BY[facet]) own[k] = parts[k]
    const line = addressLines(own).find((l) => l.some((t) => 'field' in t && t.field === (facet === 'postalCode' ? 'postalCode' : 'street')))
    if (line) return linesToText([line])
  }
  return parts[NAMED_BY[facet][0]]?.trim() ?? ''
}

/** Where it lies, in one line: "50667 Köln, Nordrhein-Westfalen, Deutschland". */
export function partSub({ facet, parts }: Pick<Part, 'facet' | 'parts'>): string {
  const rest: AddressParts = { ...cutTo(facet, parts) }
  for (const k of NAMED_BY[facet]) delete rest[k]
  // the country stands in the name of a postcode's line only as the way to write it
  if (facet === 'country') return ''
  return linesToText(addressLines(rest))
}

/** Whether an address lies in a place: its chain has it. */
export const liesIn = (parts: AddressParts, p: Pick<Part, 'facet' | 'key'>) => partKey(p.facet, parts) === p.key
