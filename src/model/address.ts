import { LOCALES, locale, tr } from '../i18n'
import type * as Y from 'yjs'
import { COUNTRY_CODES, RAW_FORMATS } from './addressFormatData'
import { formatPeriod, parseApprox } from './period'
import type { YProp } from './schema'

/*
 * Addresses (prop key `adr`). The prop's `value` is the address's name ("Gasthaus Nolden"); older
 * entries hold the whole address as text there, which is still shown when there are no parts.
 * Next to it, the same prop holds the parts of the address and when the person lived/worked
 * there, each as a plain string attribute:
 *
 *   street, houseNumber, extended, neighbourhood (Kiez/Veedel), sublocality (Stadtteil),
 *   cityDistrict (Stadtbezirk), postalCode, locality, county (Kreis), region, country (ISO code),
 *   start, end (ISO dates cut off after the known part, like on connections, see period.ts)
 *   geo ("latitude,longitude"): the exact spot, where no place keeps it (places.ts)
 *
 * Each of these can carry a comment in `<key>Comment` ("ungefähr", "nicht sicher" …).
 *
 * Which parts are offered, in which order and with which names, depends on the country
 * (formats from Google's libaddressinput, see addressFormatData.ts).
 */

export const ADR_PART_KEYS = [
  'street',
  'houseNumber',
  'extended',
  'neighbourhood',
  'sublocality',
  'cityDistrict',
  'postalCode',
  'locality',
  'county',
  'region',
  'country',
] as const
export type AdrPartKey = (typeof ADR_PART_KEYS)[number]
export type AddressParts = Partial<Record<AdrPartKey, string>>
/** Areas between street and town that are not part of a postal address (shown on their own line). */
export const AREA_KEYS: AdrPartKey[] = ['neighbourhood', 'sublocality', 'cityDistrict', 'county']
/** Fields of an address that can carry a comment. */
export const ADR_FIELD_KEYS = [...ADR_PART_KEYS, 'start', 'end'] as const
export type AdrFieldKey = (typeof ADR_FIELD_KEYS)[number]
export const commentKey = (k: AdrFieldKey) => `${k}Comment` as const
/** How approximate an address's start / end are: `startApprox` / `endApprox` on the address (years). */
export const approxKey = (k: 'start' | 'end') => `${k}Approx` as const
/** String attributes an address prop carries besides value/label/comment (kept in history, merge, restore). */
export const ADR_EXTRA_KEYS = [...ADR_FIELD_KEYS, ...ADR_FIELD_KEYS.map(commentKey), approxKey('start'), approxKey('end')] as const

export const DEFAULT_COUNTRY = 'DE'

export function partsOf(p: YProp | undefined): AddressParts {
  const out: AddressParts = {}
  if (!p) return out
  for (const k of ADR_PART_KEYS) {
    const v = p.get(k)
    if (typeof v === 'string' && v.trim()) out[k] = v
  }
  return out
}
export const hasParts = (parts: AddressParts) => ADR_PART_KEYS.some((k) => parts[k]?.trim())

// ---------------------------------------------------------------- countries

const regionNames = (() => {
  try {
    return new Intl.DisplayNames([locale], { type: 'region' })
  } catch {
    return null
  }
})()
export const countryName = (code: string | undefined) => {
  if (!code) return ''
  try {
    return regionNames?.of(code.toUpperCase()) ?? code
  } catch {
    return code
  }
}
/** All countries, alphabetical. */
export const COUNTRIES = COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort((a, b) => a.name.localeCompare(b.name, locale))

/** By name in every language of the app; that of the app itself counts first. */
let codes: Map<string, string> | undefined
/** A country typed as text ("Deutschland", "Germany", "DE") → ISO code, or ''. */
export function countryCodeOf(text: string) {
  const t = text.trim().toLowerCase()
  if (!t) return ''
  if (t.length === 2 && COUNTRY_CODES.includes(t.toUpperCase())) return t.toUpperCase()
  codes ??= new Map(
    [...new Set([locale, ...LOCALES, 'en'])].flatMap((l) => {
      try {
        const names = new Intl.DisplayNames([l], { type: 'region' })
        return COUNTRY_CODES.map((code): [string, string] => [names.of(code)?.toLowerCase() ?? '', code])
      } catch {
        return []
      }
    }).reverse(),
  )
  return codes.get(t) ?? ''
}

// ---------------------------------------------------------------- formats

/** Countries where the house number comes before the street ("221B Baker Street"). */
const NUMBER_FIRST = new Set(['US', 'CA', 'GB', 'IE', 'AU', 'NZ', 'FR', 'LU', 'MC', 'ZA', 'SG', 'MY', 'PH', 'IN', 'HK', 'IL', 'TH', 'LK', 'NG', 'KE', 'GH', 'JM', 'TT', 'PK', 'BD'])
/** Countries whose postal format has no region, but where people still like to note it. */
const EXTRA_REGION: Record<string, string> = { DE: tr('address.land'), AT: tr('address.land'), CH: tr('address.canton') }

const REGION_TYPES: Record<string, string> = {
  state: tr('address.state'),
  province: tr('address.province'),
  island: tr('address.island'),
  department: tr('address.departement'),
  parish: tr('address.parish'),
  county: tr('address.county'),
  oblast: tr('address.oblast'),
  emirate: tr('address.emirate'),
  area: tr('address.area'),
  prefecture: tr('address.prefecture'),
  do_si: tr('address.do-si'),
  district: tr('address.district'),
}
const ZIP_TYPES: Record<string, string> = { postal: tr('address.postcode-short'), zip: tr('address.zip-code'), pin: tr('address.pin-code'), eircode: tr('address.eircode') }
const LOCALITY_TYPES: Record<string, string> = { city: tr('common.place'), district: tr('address.city-district'), post_town: tr('address.post-town'), suburb: tr('address.suburb') }
const SUBLOCALITY_TYPES: Record<string, string> = { suburb: tr('common.suburb'), neighborhood: tr('address.quarter'), district: tr('address.city-district'), townland: tr('address.townland'), village_township: tr('address.village') }

export type FormatToken = { field: AdrPartKey } | { sep: string }
export type AddressFormat = {
  country: string
  /** display/edit lines (without the country line) */
  lines: FormatToken[][]
  labels: Record<AdrPartKey, string>
  placeholders: Partial<Record<AdrPartKey, string>>
}

/** Fine to coarse: what a value of one field says about the fields after it. */
export const HIERARCHY: AdrPartKey[] = ['houseNumber', 'street', 'neighbourhood', 'sublocality', 'cityDistrict', 'postalCode', 'locality', 'county', 'region', 'country']

const LETTER: Record<string, AdrPartKey> = { C: 'locality', S: 'region', Z: 'postalCode', D: 'sublocality' }

export function addressFormat(country: string | undefined): AddressFormat {
  const code = (country || DEFAULT_COUNTRY).toUpperCase()
  const [fmt, types = {}, zipExample] = RAW_FORMATS[code] ?? ['A~C']
  const numberFirst = NUMBER_FIRST.has(code)
  const lines: FormatToken[][] = []
  for (const raw of fmt.split('~')) {
    if (raw === 'A') {
      // the street line, then an optional second line (c/o, apartment …)
      lines.push(numberFirst ? [{ field: 'houseNumber' }, { sep: ' ' }, { field: 'street' }] : [{ field: 'street' }, { sep: ' ' }, { field: 'houseNumber' }])
      lines.push([{ field: 'extended' }])
      continue
    }
    const line: FormatToken[] = []
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i]
      if (ch === '|') {
        let sep = ''
        while (i + 1 < raw.length && !(raw[i + 1] in LETTER) && raw[i + 1] !== 'A') sep += raw[++i]
        line.push({ sep })
      } else if (ch === 'A') {
        // street address inside a line (e.g. Japan "A, S"): street and number in one go
        line.push({ field: 'street' }, { sep: ' ' }, { field: 'houseNumber' })
      } else if (LETTER[ch]) line.push({ field: LETTER[ch] })
    }
    if (line.length) lines.push(line)
  }
  const usesRegion = lines.some((l) => l.some((t) => 'field' in t && t.field === 'region'))
  if (!usesRegion && EXTRA_REGION[code]) lines.push([{ field: 'region' }])
  return {
    country: code,
    lines,
    labels: {
      street: tr('common.street'),
      houseNumber: tr('common.house-number'),
      extended: tr('common.address-extra'),
      neighbourhood: tr('common.neighbourhood'),
      sublocality: SUBLOCALITY_TYPES[types.d ?? 'suburb'] ?? tr('common.suburb'),
      cityDistrict: tr('common.district'),
      county: tr('common.county'),
      postalCode: ZIP_TYPES[types.z ?? 'postal'] ?? tr('address.postcode-short'),
      locality: LOCALITY_TYPES[types.l ?? 'city'] ?? tr('common.place'),
      region: EXTRA_REGION[code] ?? REGION_TYPES[types.s ?? 'province'] ?? tr('address.region'),
      country: tr('common.country'),
    },
    placeholders: { postalCode: zipExample, extended: tr('address.extra-example') },
  }
}

export type FilledToken = { field: AdrPartKey; value: string } | { sep: string }

/** Street before house number, postcode before town – the order the inputs are shown in. */
export function editOrder(country: string | undefined) {
  const fmt = addressFormat(country)
  const flat = fmt.lines.flat().filter((t): t is { field: AdrPartKey } => 'field' in t).map((t) => t.field)
  const zi = flat.indexOf('postalCode'), ci = flat.indexOf('locality')
  return { numberFirst: flat.indexOf('houseNumber') < flat.indexOf('street'), zipFirst: zi >= 0 && ci >= 0 ? zi < ci : false }
}

/** The parts laid out for display: lines of filled fields and the separators between them. */
export function addressLines(parts: AddressParts): FilledToken[][] {
  const fmt = addressFormat(parts.country)
  const out: FilledToken[][] = []
  const placed = new Set<AdrPartKey>()
  for (const line of fmt.lines) {
    const filled: FilledToken[] = []
    for (const t of line) {
      if ('sep' in t) {
        if (filled.length && !('sep' in filled[filled.length - 1])) filled.push(t)
        continue
      }
      placed.add(t.field)
      const v = parts[t.field]?.trim()
      if (v) filled.push({ field: t.field, value: v })
    }
    while (filled.length && 'sep' in filled[filled.length - 1]) filled.pop()
    if (filled.length) out.push(filled)
  }
  // parts this country's format has no place for (entered under another country) are not lost
  for (const k of ADR_PART_KEYS) if (k !== 'country' && !AREA_KEYS.includes(k) && !placed.has(k) && parts[k]?.trim()) out.push([{ field: k, value: parts[k]!.trim() }])
  if (parts.country) out.push([{ field: 'country', value: countryName(parts.country) }])
  return out
}

/** Kiez, Stadtteil, Stadtbezirk, Kreis – unless the country's postal format already shows them. */
export function areaParts(parts: AddressParts): { field: AdrPartKey; value: string }[] {
  const placed = new Set(addressFormat(parts.country).lines.flat().map((t) => ('field' in t ? t.field : '')))
  return AREA_KEYS.filter((k) => !placed.has(k) && parts[k]?.trim()).map((k) => ({ field: k, value: parts[k]!.trim() }))
}

export const linesToText = (lines: FilledToken[][]) => lines.map((l) => l.map((t) => ('sep' in t ? t.sep : t.value)).join('')).join(', ')

/** The address as one line of text: the free text if there is one, otherwise built from the parts. */
export function addressText(text: string, parts: AddressParts) {
  return text.trim() || linesToText(addressLines(parts))
}

// ---------------------------------------------------------------- free text → parts

/** "Hauptstraße 12a" → street + number (number after or before the street, depending on the country). */
export function splitStreet(s: string, country?: string): { street: string; houseNumber: string } {
  const t = s.trim()
  const num = String.raw`\d+\s?[a-zA-Z]?(?:\s?[-/]\s?\d+\s?[a-zA-Z]?)?`
  const after = new RegExp(String.raw`^(.*?\D)[\s,]+(${num})$`).exec(t)
  const before = new RegExp(String.raw`^(${num})[\s,]+(\D.*)$`).exec(t)
  if (NUMBER_FIRST.has((country || DEFAULT_COUNTRY).toUpperCase())) {
    if (before) return { street: before[2].trim(), houseNumber: before[1].trim() }
    if (after) return { street: after[1].trim(), houseNumber: after[2].trim() }
  } else {
    if (after) return { street: after[1].trim(), houseNumber: after[2].trim() }
    if (before) return { street: before[2].trim(), houseNumber: before[1].trim() }
  }
  return { street: t, houseNumber: '' }
}

// ---------------------------------------------------------------- who else has this part

/** A clickable part of an address; `streetAddress` is street + house number. */
export type AdrFacet = 'street' | 'streetAddress' | 'postalCode' | 'locality' | 'neighbourhood' | 'sublocality' | 'cityDistrict' | 'county' | 'region' | 'country'
/** Which parts have to be equal for an address to share a facet (country: only if both have one). */
const FACET_KEYS: Record<AdrFacet, AdrPartKey[]> = {
  street: ['street', 'locality', 'country'],
  streetAddress: ['street', 'houseNumber', 'locality', 'country'],
  postalCode: ['postalCode', 'country'],
  locality: ['locality', 'country'],
  neighbourhood: ['neighbourhood', 'locality', 'country'],
  sublocality: ['sublocality', 'locality', 'country'],
  cityDistrict: ['cityDistrict', 'locality', 'country'],
  county: ['county', 'country'],
  region: ['region', 'country'],
  country: ['country'],
}
/** The part that names the facet (the others only narrow it down). */
const FACET_MAIN: Record<AdrFacet, AdrPartKey[]> = {
  street: ['street'],
  streetAddress: ['street', 'houseNumber'],
  postalCode: ['postalCode'],
  locality: ['locality'],
  neighbourhood: ['neighbourhood'],
  sublocality: ['sublocality'],
  cityDistrict: ['cityDistrict'],
  county: ['county'],
  region: ['region'],
  country: ['country'],
}
export const FACET_TITLE: Record<AdrFacet, string> = {
  street: tr('common.street'),
  streetAddress: tr('common.address'),
  postalCode: tr('common.postcode'),
  locality: tr('common.place'),
  neighbourhood: tr('common.neighbourhood'),
  sublocality: tr('common.suburb'),
  cityDistrict: tr('common.district'),
  county: tr('common.county'),
  region: tr('address.region'),
  country: tr('common.country'),
}

export const facetOfField = (field: AdrPartKey): AdrFacet | null =>
  field === 'houseNumber' ? 'streetAddress' : field === 'extended' ? null : (field as AdrFacet)

/** Only the parts that matter for a facet, taken from a clicked address. */
export function facetParts(facet: AdrFacet, parts: AddressParts): AddressParts {
  const out: AddressParts = {}
  for (const k of FACET_KEYS[facet]) if (parts[k]?.trim()) out[k] = parts[k]!.trim()
  return out
}

/** "Hauptstraße 12, Berlin" – how the facet is named in the panel title. */
export function facetLabel(facet: AdrFacet, parts: AddressParts) {
  const main = FACET_MAIN[facet].map((k) => (k === 'country' ? countryName(parts[k]) : parts[k])).filter(Boolean)
  const fmt = addressFormat(parts.country)
  const ordered = facet === 'streetAddress' && fmt.lines[0]?.[0] && 'field' in fmt.lines[0][0] && fmt.lines[0][0].field === 'houseNumber' ? main.reverse() : main
  const context = FACET_KEYS[facet]
    .filter((k) => !FACET_MAIN[facet].includes(k) && parts[k])
    .map((k) => (k === 'country' ? countryName(parts[k]) : parts[k]))
  return [ordered.join(' '), ...context].filter(Boolean).join(', ')
}

/** Comparable form: case, spacing and "Straße/Strasse/Str." do not matter. */
export const norm = (s: string | undefined) =>
  (s ?? '')
    .toLowerCase()
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(/(stra(ß|ss)e|str\.?)(?=$|\s|-)/g, 'str')
    .trim()

export function matchesFacet(facet: AdrFacet, wanted: AddressParts, parts: AddressParts) {
  return FACET_KEYS[facet].every((k) => {
    const w = norm(wanted[k])
    if (!w) return true
    const v = norm(parts[k])
    // an address without a country is in the default country (as it is shown and put on the map);
    // for places inside a country it does not rule anything out
    if (k === 'country' && !v) return facet !== 'country' || w === norm(DEFAULT_COUNTRY)
    return v === w
  })
}

/** For addresses only stored as text: does the text mention the facet's main part? */
export function textMentions(facet: AdrFacet, wanted: AddressParts, text: string) {
  const t = norm(text)
  if (!t) return false
  return FACET_MAIN[facet].every((k) => {
    const w = norm(k === 'country' ? countryName(wanted[k]) : wanted[k])
    if (!w) return true
    const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}($|[^\\p{L}\\p{N}])`, 'u').test(t)
  })
}

export const addressPeriod = (p: YProp) =>
  formatPeriod((p.get('start') as string) ?? '', (p.get('end') as string) ?? '', { start: parseApprox(p.get(approxKey('start')) as string), end: parseApprox(p.get(approxKey('end')) as string, -1) })

/** Extra attributes of a prop worth copying (merge, restore, history). */
export function extraOf(p: Y.Map<unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of [...ADR_EXTRA_KEYS, 'approx', 'level', 'lang', 'place', 'org', 'geo', 'as', 'radius', 'day']) {
    const v = p.get(k)
    if (typeof v === 'string' && v) out[k] = v
  }
  return out
}

/** "Kornmarkt 5, 53111 Bonn, Deutschland" as parts, when OpenStreetMap does not know it. Other orders are not guessed. */
export function textParts(address: string): AddressParts | undefined {
  const lines = address.split(',').map((l) => l.trim()).filter(Boolean)
  const country = lines.length > 2 ? countryCodeOf(lines[lines.length - 1]) : undefined
  if (country) lines.pop()
  const [, postalCode, locality] = /^(?:[A-Z]{1,2}-)?(\d{4,5})\s+(\D+)$/.exec(lines[lines.length - 1] ?? '') ?? []
  if (lines.length !== 2 || !postalCode) return undefined
  const { street, houseNumber } = splitStreet(lines[0], country)
  return Object.fromEntries(Object.entries({ street, houseNumber, postalCode, locality, country }).filter(([, v]) => v))
}
