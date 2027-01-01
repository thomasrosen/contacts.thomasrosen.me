import * as Y from 'yjs'
import { tr } from '../../i18n'
import { hasParts, partsOf, approxKey, addressPeriod, countryName } from '../address'
import { isId } from '../ids'
import { orgLinksOf, memoDoc, type Link } from './links'
import { handleOf } from './profiles'
import { parsePartialDate, knownParts, formatApproxDate, parseApprox, periodSortKey, comparePeriods } from '../period'
import { KIND, getRoots, type YThing, type YProp } from '../schema'
import { propsOf, propValue, getThing, propById, addProp, setProp, displayName, val, dateVal, liveThings, kindOf, isShell, sameEntry } from './things'

// ---------------------------------------------------------------- nicknames somebody goes by

export type Nick = { id: string; name: string; label: string }
export const nicknamesOf = (t: YThing | undefined): Nick[] =>
  propsOf(t, 'nickname').flatMap(([id, p]) => (propValue(p).trim() ? { id, name: propValue(p).trim(), label: ((p.get('label') as string) ?? '').trim() } : []))
export const sameNick = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * The nickname somebody goes by somewhere (on a photo, at an event, in a connection), where the id
 * of its entry is kept as `as`. After a merge, or when it was removed and added again, that is the
 * entry with the same name; one that is gone counts as none. `who`: the person as it is written there.
 */
export function nickOf(doc: Y.Doc, who: string, as: string | undefined): Nick | undefined {
  if (!as) return
  const there = getThing(doc, resolveWho(doc, who)), all = nicknamesOf(there), own = all.find((n) => sameEntry(there, n.id, as))
  if (own) return own
  const from = getThing(doc, who), old = from && propById(from, as)
  const name = old ? propValue(old).trim() : isId(as) ? '' : as
  // for a short time any word could be written there
  return all.find((n) => sameNick(n.name, name)) ?? (old || !name ? undefined : { id: as, name, label: '' })
}

/** Finds the nickname, or adds it to the person. */
export function nickNamed(doc: Y.Doc, user: string, who: string, name: string): string {
  const t = getThing(doc, who), has = nicknamesOf(t).find((n) => sameNick(n.name, name))
  if (has || !t) return has?.id ?? ''
  const empty = propsOf(t, 'nickname').find(([, p]) => !propValue(p).trim())
  if (!empty) return addProp(doc, user, t, 'nickname', { value: name.trim() })
  setProp(doc, user, t, empty[0], 'value', name.trim())
  return empty[0]
}

export function initials(t: YThing | undefined) {
  if (isShell(t)) return ''
  const name = displayName(t).replace(/^@/, '')
  const parts = name.split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

/** A department of another organisation (prop `orgKind`), not one of its own. */
export const isDepartment = (t: YThing | undefined) => val(t, 'orgKind') === 'department'

/**
 * The organisation shown under a person: the oldest connection that is still ongoing (no end
 * date), i.e. where the person has been the longest. Undated connections count as ongoing and
 * come after the dated ones (bigger organisation first). Ended connections are never shown.
 * Falls back to the free-text `org` field.
 */
export function currentOrgName(doc: Y.Doc, id: string, t: YThing | undefined) {
  const startKey = (l: Link) => {
    const s = parsePartialDate(dateVal(l.t, 'start'))
    return s ? s.y * 12 + (s.m ?? 1) - 1 : Infinity
  }
  const best = orgLinksOf(doc, id)
    .filter((x) => !dateVal(x.l.t, 'end').trim())
    .map((x, i) => ({ ...x, i, start: startKey(x.l) }))
    // the organisation itself before one of its departments
    .sort((a, b) => Number(isDepartment(getThing(doc, a.orgId))) - Number(isDepartment(getThing(doc, b.orgId))) || (a.start === b.start ? a.i - b.i : a.start - b.start))[0]
  return best?.name ?? val(t, 'org').trim()
}

/**
 * What an address is to a person, whatever its label says: they live or work there, come from
 * there, visited it or would like to go, or their device was there (`live`, see live.ts). Set for each label (kind 'addressLabel', see places.ts);
 * labels nobody set up are guessed from the word, '' when that says nothing.
 */
export type AddressType = 'home' | 'work' | 'origin' | 'visit' | 'wish' | 'live' | ''
const GUESSED_TYPES: [AddressType, RegExp][] = [
  ['live', /^live[ -]location$/i],
  ['work', /work|arbeit|büro|office/i],
  ['origin', /born|grew|died|geboren|aufgewachsen|kindheit|gestorben/i],
  ['visit', /visit|went|besucht|urlaub/i],
  ['wish', /want|wunsch|möchte/i],
]
export function addressTypeOf(doc: Y.Doc | null | undefined, label: unknown): AddressType {
  const name = String(label ?? '').trim()
  if (!name) return ''
  const set =
    doc &&
    memoDoc(doc, 'addressTypes', { keys: ['label', 'addressType'] }, () => {
      const out = new Map<string, AddressType>()
      for (const [, t] of liveThings(doc, KIND.addressLabel)) if (val(t, 'addressType')) out.set(val(t, 'label').trim().toLowerCase(), val(t, 'addressType').replace('none', '') as AddressType)
      return out
    }).get(name.toLowerCase())
  return set ?? GUESSED_TYPES.find(([, r]) => r.test(name))?.[0] ?? ''
}
/** They are or were only there for a while, or not yet: says nothing about where they live. */
export const isPassing = (type: AddressType) => type === 'visit' || type === 'wish' || type === 'live'

/** An address the app wrote down by itself because somebody's device was there (live.ts). */
export const isLive = (p: YProp) => addressTypeOf(p.doc, p.get('label')) === 'live'
/**
 * The addresses somebody or something has, without live locations. Those are only a list on the person's own page:
 * nobody lives there, they make no place, and nothing is found or counted by them.
 */
export const fixedAddresses = (t: YThing | undefined) => propsOf(t, 'adr').filter(([, p]) => !isLive(p))

/**
 * Only a link to a place or an organisation they visited or would like to go to, without an address: hundreds of them
 * come with an import. Address books outside (iPhone, vCard) do not get them, a name says nothing there.
 */
export const isPlaceLink = (doc: Y.Doc | null | undefined, p: YProp) => !!(p.get('place') || p.get('org')) && !hasParts(partsOf(p)) && isPassing(addressTypeOf(doc, p.get('label')))

/** From when to when somebody had an address; a visit without an end is over, not still going on. */
export function adrPeriod(doc: Y.Doc, p: YProp) {
  const start = String(p.get('start') ?? ''), end = String(p.get('end') ?? '')
  const day = !end || end === start ? knownParts(start) : null
  if (day && ['visit', 'live'].includes(addressTypeOf(doc, p.get('label')))) return formatApproxDate(day, parseApprox(p.get(approxKey('start')) as string))
  return addressPeriod(p)
}

/** The town of an address, else Stadtteil, region or country; old text-only addresses use their last part without the postcode. */
export function townOf(p: YProp, a = partsOf(p)): string {
  const town = (a.locality || a.sublocality || a.cityDistrict || a.region || countryName(a.country) || '').trim()
  if (town) return town
  const text = propValue(p).trim()
  return text.includes(',') ? text.split(',').pop()!.replace(/\b\d{4,5}\b/g, '').trim() : ''
}

/**
 * The place shown under a person: the town of the most current address. Ongoing addresses (no
 * end date) come first, the one moved to last on top; then undated ones, then ended ones (most
 * recent first). Birth places and where someone grew up only when there is nothing else, places
 * they visited or would like to go to never.
 */
export const currentPlace = (t: YThing | undefined) => currentAddressOf(t)?.place ?? ''
/** The address itself. */
export const currentAddress = (t: YThing | undefined) => currentAddressOf(t)?.p
function currentAddressOf(t: YThing | undefined) {
  const typeOf = (p: YProp) => addressTypeOf(t?.doc, p.get('label'))
  const str = (p: YProp, k: string) => String(p.get(k) ?? '').trim()
  const tier = (p: YProp) => (typeOf(p) === 'origin' ? 3 : str(p, 'end') ? 2 : str(p, 'start') ? 0 : 1)
  return propsOf(t, 'adr')
    .filter(([, p]) => !isPassing(typeOf(p)))
    .map(([, p], i) => ({ p, i, tier: tier(p), key: periodSortKey(str(p, 'start'), str(p, 'end')), place: townOf(p) }))
    .filter((x) => x.place)
    .sort((a, b) => a.tier - b.tier || comparePeriods(a.key, b.key) || a.i - b.i)[0]
}

/**
 * The parts of a person's sub-info, in order: nickname, @instagram (or another profile),
 * current organisation (see currentOrgName), current place (see currentPlace). Empty parts,
 * repeated parts and parts equal to the name are left out.
 */
export function personSubInfoParts(doc: Y.Doc, id: string, t: YThing | undefined): string[] {
  if (!t || kindOf(t) !== KIND.person) return []
  const name = displayName(t)
  const nick = val(t, 'nickname').trim()
  const parts = [nick, handleOf(t), currentOrgName(doc, id, t), currentPlace(t)].filter((x) => x && x !== name)
  return [...new Set(parts)]
}

/**
 * Sub-info under a person, the same everywhere. `full` (lists, detail view): all parts joined
 * with " • ". `short` (graph): only the first part that has content.
 */
export function personSubInfo(doc: Y.Doc, id: string, t: YThing | undefined, variant: 'full' | 'short' = 'full') {
  const parts = personSubInfoParts(doc, id, t)
  return variant === 'short' ? (parts[0] ?? '') : parts.join(' • ')
}

// ---------------------------------------------------------------- who changed something

/**
 * Stamps (createdBy, updatedBy, history `by` …) hold a person id; older entries hold a free-text
 * name, mapped to a person in meta.users. Merged people resolve to the person they were merged into.
 */
export function resolveWho(doc: Y.Doc, by: unknown): string {
  if (typeof by !== 'string' || !by) return ''
  const { things, meta } = getRoots(doc)
  let id = things.has(by) ? by : ((meta.get('users') as Y.Map<string> | undefined)?.get(by) ?? '')
  if (!id) return by
  for (let i = 0; i < 10; i++) {
    const next = things.get(id)?.get('mergedInto') as string | undefined
    if (!next || !things.has(next)) break
    id = next
  }
  return id
}

/** Whoever was merged into another one, and who that is now. */
export const mergedIds = (doc: Y.Doc): [string, string][] => memoDoc(doc, 'mergedIds', { keys: [] }, () => [...getRoots(doc).things].flatMap(([x, t]): [string, string][] => (t.get('mergedInto') ? [[x, resolveWho(doc, x)]] : [])))

/** All ids that mean this one now: its own, those merged into it, and the names of users. */
export function idsOf(doc: Y.Doc, id: string): string[] {
  const by = memoDoc(doc, 'idsOf', { keys: [] }, () => {
    const { things, meta } = getRoots(doc), map = new Map<string, string[]>()
    const old = [...things].flatMap(([x, t]) => (t.get('mergedInto') ? [x] : []))
    for (const x of [...old, ...((meta.get('users') as Y.Map<string> | undefined)?.keys() ?? [])]) {
      const now = resolveWho(doc, x)
      if (now !== x) map.set(now, [...(map.get(now) ?? []), x])
    }
    return map
  })
  return [id, ...(by.get(id) ?? [])]
}

/** Display name for a stamp value. */
export function whoName(doc: Y.Doc, by: unknown): string {
  if (by === 'system') return tr('thing.system')
  const id = resolveWho(doc, by)
  if (!id) return '?'
  const t = getRoots(doc).things.get(id)
  return t ? displayName(t) : id
}

// ---------------------------------------------------------------- core members

export function setCore(doc: Y.Doc, id: string, on: boolean) {
  const { core } = getRoots(doc)
  if (on) core.set(id, true)
  else core.delete(id)
}
