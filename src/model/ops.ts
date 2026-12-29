import { wordText } from './words'
import { locale, tr } from '../i18n'
import * as Y from 'yjs'
import { isId, uid } from './ids'
import { addressLines, addressPeriod, approxKey, countryName, extraOf, hasParts, linesToText, partsOf } from './address'
import { mutedOf } from './colors'
import { comparePeriods, formatApproxDate, knownParts, parseApprox, parsePartialDate, periodSortKey, type PeriodApprox } from './period'
import { looksLikeUrl, parseTemplate, readProfile, readUrl } from './profileTemplate'
import { getRoots, KIND, PALETTE, type Direction, type HistoryItem, type YProp, type YThing } from './schema'
import { copySources } from './sources'

/*
 * All writes go through these functions so that stamps (who/when) and per-field history are
 * kept consistently. UI components never touch the Y types directly.
 */

export { uid }
/** Sorting names (German rules); much faster than localeCompare for long lists. */
export const collator = new Intl.Collator(locale)
let orderSeq = 0
/** Time based order value, so concurrent appends from two devices interleave sensibly. */
const order = () => Date.now() + (orderSeq++ % 1000) / 1000

/** Edits by the same person within this window are one history step. */
const HISTORY_WINDOW = 10 * 60 * 1000

// ---------------------------------------------------------------- things

export const getThing = (doc: Y.Doc, id: string | undefined) => (id ? getRoots(doc).things.get(id) : undefined)
/** The id of a thing: its key in the document. */
export const thingIdOf = (t: YThing | undefined) => t?._item?.parentSub ?? undefined
export const kindOf = (t: YThing | undefined) => (t?.get('kind') as string) ?? ''
export const isDeleted = (t: YThing | undefined) => !t || !!t.get('deletedAt')

/**
 * Edits by the same person within this window keep the first stamp: every overwritten value stays
 * in the document as a tombstone, so re-stamping on each change made it grow fast.
 */
const STAMP_WINDOW = 60 * 1000

function stamp(t: Y.Map<unknown>, user: string) {
  const at = t.get('updatedAt') as number | undefined
  const by = t.get('updatedBy')
  if (by === user && at && Date.now() - at < STAMP_WINDOW) return
  t.set('updatedAt', Date.now())
  if (by !== user) t.set('updatedBy', user)
}
export const touch = (doc: Y.Doc, user: string, t: YThing) => doc.transact(() => stamp(t, user))

function propsMap(t: YThing) {
  let m = t.get('props') as Y.Map<YProp> | undefined
  if (!m) {
    m = new Y.Map<YProp>()
    t.set('props', m)
  }
  return m
}

/** extra: further plain string attributes (an address's parts and period, see address.ts) */
type PropInit = { value?: string; label?: string; comment?: string; text?: boolean; extra?: Record<string, string> }

export function createThing(doc: Y.Doc, user: string, kind: string, props: ({ key: string } & PropInit)[] = [], id: string = uid((x) => getRoots(doc).things.has(x))) {
  doc.transact(() => {
    const t = new Y.Map<unknown>()
    getRoots(doc).things.set(id, t)
    t.set('kind', kind)
    t.set('createdAt', Date.now())
    t.set('createdBy', user)
    stamp(t, user)
    for (const p of props) addPropRaw(t, user, p.key, p)
  })
  return id
}

export function liveThings(doc: Y.Doc, kind?: string): [string, YThing][] {
  const { things } = getRoots(doc)
  const ids = kind ? docIndex(doc)?.byKind.get(kind) : undefined
  if (ids) {
    const out: [string, YThing][] = []
    for (const id of ids) {
      const t = things.get(id)
      if (t && !isDeleted(t)) out.push([id, t])
    }
    return out
  }
  return [...things.entries()].filter(([, t]) => !isDeleted(t) && (!kind || kindOf(t) === kind))
}

export function softDeleteThing(doc: Y.Doc, user: string, id: string, deleted = true) {
  const t = getThing(doc, id)
  if (!t) return
  doc.transact(() => {
    if (deleted) {
      t.set('deletedAt', Date.now())
      t.set('deletedBy', user)
    } else {
      t.delete('deletedAt')
      t.delete('deletedBy')
      t.delete('mergedInto')
    }
    stamp(t, user)
  })
}

/** About how many IDs an address book has. */
export function idsIn(doc: Y.Doc) {
  let n = 0
  for (const t of getRoots(doc).things.values()) n += 1 + ((t.get('props') as Y.Map<YProp> | undefined)?.size ?? 0)
  return n
}

// ---------------------------------------------------------------- props

export const propValue = (p: YProp) => {
  const v = p.get('value')
  return v instanceof Y.Text ? v.toString() : String(v ?? '')
}

/** Live props, optionally of one key, in display order. */
export function propsOf(t: YThing | undefined, key?: string): [string, YProp][] {
  const m = t?.get('props') as Y.Map<YProp> | undefined
  if (!m) return []
  return [...m.entries()]
    .filter(([, p]) => !p.get('deletedAt') && (!key || p.get('key') === key))
    .sort((a, b) => ((a[1].get('order') as number) ?? 0) - ((b[1].get('order') as number) ?? 0))
}

/**
 * First non-empty value of a key ("single-valued" props). Same result as
 * propsOf(t, key).find(non-empty), without building and sorting a list (called very often).
 */
export const val = (t: YThing | undefined, key: string) => {
  const m = t?.get('props') as Y.Map<YProp> | undefined
  if (!m) return ''
  let best = '', bestOrder = Infinity
  for (const p of m.values()) {
    if (p.get('key') !== key || p.get('deletedAt')) continue
    const o = (p.get('order') as number) ?? 0
    if (o >= bestOrder) continue
    const v = propValue(p)
    if (!v.trim()) continue
    best = v
    bestOrder = o
  }
  return best
}

function addPropRaw(t: YThing, user: string, key: string, init: PropInit = {}) {
  const props = propsMap(t), id = uid((x) => props.has(x)), p = new Y.Map<unknown>()
  props.set(id, p)
  p.set('key', key)
  p.set('value', init.text ? new Y.Text(init.value ?? '') : (init.value ?? ''))
  if (init.label) p.set('label', init.label)
  if (init.comment) p.set('comment', init.comment)
  for (const [k, v] of Object.entries(init.extra ?? {})) if (v) p.set(k, v)
  p.set('order', order())
  p.set('createdAt', Date.now())
  p.set('createdBy', user)
  stamp(p, user)
  return id
}

export function addProp(doc: Y.Doc, user: string, t: YThing, key: string, init: PropInit = {}) {
  let id = ''
  doc.transact(() => {
    id = addPropRaw(t, user, key, init)
    stamp(t, user)
  })
  return id
}

function snapshotIfNeeded(p: YProp, user: string, prevValue?: string, force = false) {
  const at = p.get('updatedAt') as number | undefined
  const by = p.get('updatedBy') as string | undefined
  const value = prevValue ?? propValue(p)
  const label = p.get('label') as string | undefined
  const comment = p.get('comment') as string | undefined
  const extra = extraOf(p)
  const hasExtra = Object.keys(extra).length > 0
  if (!value.trim() && !label && !comment && !hasExtra) return
  if (!force && by === user && at && Date.now() - at < HISTORY_WINDOW) return
  let h = p.get('history') as Y.Array<HistoryItem> | undefined
  if (!h) {
    h = new Y.Array<HistoryItem>()
    p.set('history', h)
  }
  const last = h.length ? h.get(h.length - 1) : undefined
  if (last && last.value === value && last.label === label && last.comment === comment && JSON.stringify(last.extra ?? {}) === JSON.stringify(extra)) return
  h.push([{ value, label, comment, at, by, ...(hasExtra ? { extra } : {}) }])
}

const propById = (t: YThing, id: string) => (t.get('props') as Y.Map<YProp> | undefined)?.get(id)

/**
 * Change value, label, comment or another plain string attribute (e.g. an address part) of a
 * prop; keeps who/when and a coalesced history.
 */
export function setProp(doc: Y.Doc, user: string, t: YThing, propId: string, field: string, v: string) {
  const p = propById(t, propId)
  if (!p) return
  if ((field === 'value' ? propValue(p) : ((p.get(field) as string) ?? '')) === v) return
  doc.transact(() => {
    snapshotIfNeeded(p, user)
    if (field === 'value' && p.get('value') instanceof Y.Text) {
      const text = p.get('value') as Y.Text
      text.delete(0, text.length)
      text.insert(0, v)
    } else if (v || field === 'value') p.set(field, v)
    else p.delete(field)
    stamp(p, user)
    stamp(t, user)
  })
}

/** For Y.Text props edited in place: call before applying a local edit. */
export function beforeTextEdit(doc: Y.Doc, user: string, t: YThing, propId: string, prevText: string) {
  const p = propById(t, propId)
  if (!p) return
  doc.transact(() => {
    snapshotIfNeeded(p, user, prevText)
    stamp(p, user)
    stamp(t, user)
  })
}

/** Set a single-valued prop (first entry of that key, created if missing). */
export function setVal(doc: Y.Doc, user: string, t: YThing, key: string, v: string) {
  const first = propsOf(t, key)[0]
  if (first) setProp(doc, user, t, first[0], 'value', v)
  else addProp(doc, user, t, key, { value: v })
}

export function removeProp(doc: Y.Doc, user: string, t: YThing, propId: string) {
  const p = propById(t, propId)
  if (!p) return
  doc.transact(() => {
    snapshotIfNeeded(p, user, undefined, true)
    p.set('deletedAt', Date.now())
    p.set('deletedBy', user)
    stamp(t, user)
  })
}

export function historyOf(p: YProp): HistoryItem[] {
  const h = p.get('history') as Y.Array<HistoryItem> | undefined
  if (!h) return []
  // a dropped concurrent value may have been recorded by two devices at once: show it once
  const seen = new Set<string>()
  return h
    .toArray()
    .filter((e) => !e.conflict || (!seen.has(e.conflict) && !!seen.add(e.conflict)))
    .reverse()
}

/** Props of a key that were deleted (newest first), to show in a field's history. */
export function deletedPropsOf(t: YThing | undefined, key: string): [string, YProp][] {
  const m = t?.get('props') as Y.Map<YProp> | undefined
  return [...(m?.entries() ?? [])]
    .filter(([, p]) => p.get('deletedAt') && p.get('key') === key)
    .sort((a, b) => (b[1].get('deletedAt') as number) - (a[1].get('deletedAt') as number))
}

// ---------------------------------------------------------------- labels (address-book wide suggestions)

export function storedLabels(doc: Y.Doc, key: string) {
  return [...(getRoots(doc).labels.get(key)?.keys() ?? [])]
}
export function rememberLabel(doc: Y.Doc, key: string, label: string) {
  label = label.trim()
  if (!label) return
  const { labels } = getRoots(doc)
  doc.transact(() => {
    let m = labels.get(key)
    if (!m) {
      m = new Y.Map<number>()
      labels.set(key, m)
    }
    if (!m.has(label)) m.set(label, Date.now())
  })
}
export function forgetLabel(doc: Y.Doc, key: string, label: string) {
  getRoots(doc).labels.get(key)?.delete(label)
}

// ---------------------------------------------------------------- display

export function displayName(t: YThing | undefined): string {
  if (!t) return '?'
  const ix = t.doc ? docIndex(t.doc) : null
  if (!ix) return computeDisplayName(t)
  let name = ix.names.get(t)
  if (name === undefined) ix.names.set(t, (name = computeDisplayName(t)))
  return name
}

/**
 * The date with a certain label ("Geburtstag", "Gegründet"): dates of people and organisations
 * are all props `date`, the label says which one it is. A filled one comes before an empty one.
 */
export function dateWithLabel(t: YThing | undefined, label: string): [string, YProp] | undefined {
  const m = t?.get('props') as Y.Map<YProp> | undefined
  if (!m) return undefined
  // called very often (every connection), so without building and sorting a list
  const wanted = label.toLowerCase()
  let best: [string, YProp] | undefined, bestFilled = false, bestOrder = Infinity
  for (const [id, p] of m) {
    if (p.get('key') !== 'date' || p.get('deletedAt') || String(p.get('label') ?? '').trim().toLowerCase() !== wanted) continue
    const filled = !!propValue(p).trim(), o = (p.get('order') as number) ?? 0
    if (best && (filled === bestFilled ? o >= bestOrder : bestFilled)) continue
    best = [id, p]
    bestFilled = filled
    bestOrder = o
  }
  return best
}

/** Labels of the dates that say when a connection or an event begins and ends. */
export const DATE_LABELS = { start: 'Beginn', end: 'Ende' } as const
export type DateKey = keyof typeof DATE_LABELS
const isDateKey = (key: string): key is DateKey => key in DATE_LABELS

export const dateOf = (t: YThing | undefined, which: DateKey) => dateWithLabel(t, DATE_LABELS[which])
/** Its value ("2023-10"), '' without one. */
export const dateVal = (t: YThing | undefined, which: DateKey) => {
  const p = dateOf(t, which)?.[1]
  return p ? propValue(p) : ''
}
/** Change it; the entry is created when it is missing. */
export function setDate(doc: Y.Doc, user: string, t: YThing, which: DateKey, v: string) {
  const entry = dateOf(t, which)
  if (entry) setProp(doc, user, t, entry[0], 'value', v)
  else addProp(doc, user, t, 'date', { label: DATE_LABELS[which], value: v })
}

/** "2 Personen", "1 Organisation", "2 Personen, 1 Organisation" */
export function countByKind(doc: Y.Doc, ids: string[]): string {
  const orgs = ids.filter((id) => kindOf(getThing(doc, id)) === KIND.org).length
  const people = ids.length - orgs
  return [people && tr('common.n-persons-count', { n: people }), orgs && tr('common.n-orgs-count', { n: orgs })].filter(Boolean).join(', ')
}

function computeDisplayName(t: YThing): string {
  const kind = kindOf(t)
  const word = () => wordText(t.doc, val(t, 'label').trim())
  if (kind === KIND.org) return val(t, 'name') || tr('thing.org-unnamed')
  if (kind === KIND.category) return word() || tr('thing.category')
  if (kind === KIND.role) return word() || tr('common.role')
  if (kind === KIND.generation) return word() || tr('common.generation')
  if (kind === KIND.orgCategory || kind === KIND.addressLabel) return word() || tr('thing.category-unnamed')
  if (kind === KIND.place) {
    const adr = propsOf(t, 'adr')[0]?.[1]
    return (adr && propValue(adr).trim()) || linesToText(addressLines(partsOf(adr)).slice(0, 1)) || tr('common.place-no-name')
  }
  if (kind === KIND.event) return val(t, 'title').trim() || tr('thing.event-unnamed')
  if (kind === KIND.topic) return word() || tr('thing.thing-unnamed')
  if (kind === KIND.fact) return val(t, 'text') || tr('thing.fact-unnamed')
  if (kind === KIND.socialService) return val(t, 'label') || tr('common.online-profile')
  const full = [val(t, 'givenName'), val(t, 'additionalName'), val(t, 'familyName')].filter(Boolean).join(' ')
  if (full) return full
  const nick = val(t, 'nickname')
  if (nick) return nick
  const handle = handleOf(t)
  if (handle) return handle
  return val(t, 'org') || val(t, 'email') || val(t, 'tel') || tr('common.no-name')
}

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
  const all = nicknamesOf(getThing(doc, resolveWho(doc, who))), own = all.find((n) => n.id === as)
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
 * there, visited it or would like to go. Set for each label (kind 'addressLabel', see places.ts);
 * labels nobody set up are guessed from the word, '' when that says nothing.
 */
export type AddressType = 'home' | 'work' | 'origin' | 'visit' | 'wish' | ''
const GUESSED_TYPES: [AddressType, RegExp][] = [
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
export const isPassing = (type: AddressType) => type === 'visit' || type === 'wish'

/**
 * Only a link to a place or an organisation they visited or would like to go to, without an address: hundreds of them
 * come with an import. Address books outside (iPhone, vCard) do not get them, a name says nothing there.
 */
export const isPlaceLink = (doc: Y.Doc | null | undefined, p: YProp) => !!(p.get('place') || p.get('org')) && !hasParts(partsOf(p)) && isPassing(addressTypeOf(doc, p.get('label')))

/** From when to when somebody had an address; a visit without an end is over, not still going on. */
export function adrPeriod(doc: Y.Doc, p: YProp) {
  const start = String(p.get('start') ?? ''), end = String(p.get('end') ?? '')
  const day = !end || end === start ? knownParts(start) : null
  if (day && addressTypeOf(doc, p.get('label')) === 'visit') return formatApproxDate(day, parseApprox(p.get(approxKey('start')) as string))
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

// ---------------------------------------------------------------- photos

/** Where a photo came from when it was loaded from a social media profile (now in the library: MediaProps.source). */
export type PhotoSource = { service: string; user: string; propId: string }
/** `media`: the picture in the library it was cut out of (see profilePhoto.ts); missing until the server moved it there. */
export type PhotoInfo = { id: string; addedAt: number; addedBy: string; current: boolean; source?: PhotoSource; media?: string; /** the face it was cut around: "x,y,r" */ spot?: string; /** nobody chose it: a better one may take its place */ auto?: boolean }

const photosMap = (t: YThing) => {
  let m = t.get('photos') as Y.Map<Y.Map<unknown>> | undefined
  if (!m) {
    m = new Y.Map()
    t.set('photos', m)
  }
  return m
}

export function photosOf(t: YThing | undefined): PhotoInfo[] {
  const m = t?.get('photos') as Y.Map<Y.Map<unknown>> | undefined
  const current = currentPhoto(t)
  return [...(m?.entries() ?? [])]
    .filter(([, p]) => !p.get('deletedAt'))
    .map(([id, p]) => ({ id, addedAt: p.get('addedAt') as number, addedBy: p.get('addedBy') as string, current: id === current, source: p.get('source') as PhotoSource | undefined, media: p.get('media') as string | undefined, spot: p.get('spot') as string | undefined, auto: p.get('auto') === true }))
    .sort((a, b) => b.addedAt - a.addedAt)
}
export const currentPhoto = (t: YThing | undefined) => {
  const id = t?.get('photo') as string | undefined
  const m = (t?.get('photos') as Y.Map<Y.Map<unknown>> | undefined)?.get(id ?? '')
  return id && m && !m.get('deletedAt') ? id : undefined
}

/**
 * Adds a profile picture and makes it the current one. With `media` it was cut out of a picture of
 * the library: the ones before it are not needed any more then, they can be cut out again.
 * `auto`: it was not chosen by somebody. `quiet`: it does not count as a change to the person.
 */
export function addPhoto(doc: Y.Doc, user: string, t: YThing, photoId: string, opts: { media?: string; spot?: string; auto?: boolean; quiet?: boolean } = {}) {
  doc.transact(() => {
    const info = new Y.Map<unknown>()
    photosMap(t).set(photoId, info)
    info.set('addedAt', Date.now())
    info.set('addedBy', user)
    if (opts.media) {
      for (const [id, old] of photosMap(t)) {
        if (id === photoId || old.get('deletedAt') || !old.get('media')) continue
        old.set('deletedAt', Date.now())
        old.set('deletedBy', user)
      }
      info.set('media', opts.media)
      if (opts.spot) info.set('spot', opts.spot)
      if (opts.auto) info.set('auto', true)
    }
    t.set('photo', photoId)
    if (!opts.quiet) stamp(t, user)
  })
}

/** The profile picture cut out of the same picture once more, closer to the face: nobody changed anything. */
export function recutPhoto(doc: Y.Doc, t: YThing, photoId: string, spot: string) {
  const oldId = currentPhoto(t), old = photosMap(t).get(oldId ?? '')
  if (!old) return
  doc.transact(() => {
    const info = new Y.Map<unknown>()
    photosMap(t).set(photoId, info)
    for (const key of ['addedAt', 'addedBy', 'source', 'media', 'auto']) if (old.get(key) !== undefined) info.set(key, old.get(key))
    info.set('spot', spot)
    old.set('deletedAt', Date.now())
    old.set('deletedBy', old.get('addedBy') ?? '')
    t.set('photo', photoId)
  })
}

/** The profile picture is no longer a chosen one: from now on the best one is found by itself (profilePhoto.ts). */
export function unpinPhoto(doc: Y.Doc, t: YThing) {
  doc.transact(() => photosMap(t).get(currentPhoto(t) ?? '')?.set('auto', true))
}
/** The picture it was cut out of is gone, and there is no other. */
export function dropPhoto(doc: Y.Doc, t: YThing) {
  doc.transact(() => t.delete('photo'))
}
export function selectPhoto(doc: Y.Doc, user: string, t: YThing, photoId: string | null) {
  doc.transact(() => {
    if (photoId) t.set('photo', photoId)
    else t.delete('photo')
    stamp(t, user)
  })
}
// ---------------------------------------------------------------- categories

/** What may stand on one side of a connection. */
export type EndKind = 'person' | 'org'
export const END_KINDS: EndKind[] = ['person', 'org']

/** The part of a category another one shows when it refers to it (its reverse). */
export type CategoryRef = { id: string; label: string; labelPast: string; color: string; vcard?: string }

/**
 * Type of a category (stored as `categoryType`): fixed values that code can rely on instead of a
 * category's id or name. Several categories may share one.
 * About family, between persons:
 * - couple: a pair ("ist zusammen mit", "ist verheiratet mit")
 * - relative: related, without saying how ("ist verwandt mit")
 * - sibling: siblings
 * - parent / child: directed only, the start is the parent / the child of the end
 * About structure, between organisations (see orgTree.ts):
 * - part-of / umbrella: directed only, the start is below / above the end
 * - together: they have to do with each other, neither is above the other
 */
export type CategoryType = 'couple' | 'relative' | 'sibling' | 'parent' | 'child' | 'part-of' | 'umbrella' | 'together'
export const CATEGORY_TYPES: CategoryType[] = ['couple', 'relative', 'sibling', 'parent', 'child', 'part-of', 'umbrella', 'together']
/** Shown in the app (stored are the English keys). */
export const CATEGORY_TYPE_LABELS: Record<CategoryType, string> = { couple: tr('thing.type-couple'), relative: tr('thing.type-relative'), sibling: tr('thing.type-sibling'), parent: tr('thing.type-parent'), child: tr('thing.type-child'), 'part-of': tr('thing.type-part-of'), umbrella: tr('thing.type-umbrella'), together: tr('thing.type-together') }
const DIRECTED_TYPES: CategoryType[] = ['parent', 'child', 'part-of', 'umbrella']
const OPPOSITE_TYPE: Partial<Record<CategoryType, CategoryType>> = { parent: 'child', child: 'parent', 'part-of': 'umbrella', umbrella: 'part-of' }
/** What a type connects, start and end: organisations for the structure ones, else persons. */
const typeEnds = (k: CategoryType): EndKind[] => (k === 'part-of' || k === 'umbrella' || k === 'together' ? ['org', 'org'] : ['person', 'person'])
/** Whether a category may have this type; with its start and end (empty = anything), also whether they allow it. */
export const categoryTypeFits = (k: CategoryType, directed: boolean, ...sides: EndKind[][]) =>
  (directed || !DIRECTED_TYPES.includes(k)) && sides.every((s, i) => !s.length || s.includes(typeEnds(k)[i]))

/**
 * A kind of connection.
 * - color = the chosen (vivid) colour, used when highlighted; muted = generated quiet variant
 * - label: while it lasts ("datet", "ist zusammen mit"); labelPast: once it has ended ("hat gedatet", "ist Ex von")
 * - directed: "A ist Elternteil von B" is not the same as "B ist Elternteil von A". Undirected ones
 *   ("ist verwandt mit") read the same from both sides, their links are always stored as 'both'.
 * - reverse: for a directed one, the category it is when read from the other end ("ist Kind von"
 *   for "ist Elternteil von"). A category of its own, with its own names and colour; the two point
 *   at each other.
 * - fromKinds / toKinds: what may stand at the start and at the end; empty = anything (undirected:
 *   both sides = fromKinds)
 * - type: see CategoryType
 */
export type CategoryInfo = {
  id: string
  label: string
  labelPast: string
  color: string
  muted: string
  vcard?: string
  /** what `label` and `labelPast` are kept as; everything that compares goes by it */
  name: string
  namePast: string
  directed: boolean
  reverse?: CategoryRef
  /** its type, if any (see CategoryType) */
  type?: CategoryType
  fromKinds: EndKind[]
  toKinds: EndKind[]
  deleted: boolean
}

const kindsOf = (s: string): EndKind[] => END_KINDS.filter((k) => s.split(',').map((x) => x.trim()).includes(k))

const colorOfCat = (t: YThing | undefined) => (t && (val(t, 'colorProminent') || val(t, 'color'))) || '#94a3b8'

/**
 * Stands in a connection's `category` as long as nobody said what kind it is: it only says that
 * two people have to do with each other, so it counts for nothing (family tree, relations …).
 */
export const UNSET_CATEGORY = 'unset'

export function categoryOf(doc: Y.Doc, id: string): CategoryInfo {
  if (id === UNSET_CATEGORY) return { id, label: tr('thing.connected'), labelPast: tr('thing.connected-past'), name: '', namePast: '', color: '#94a3b8', muted: mutedOf('#94a3b8'), directed: false, fromKinds: [], toKinds: [], deleted: false }
  const t = getThing(doc, id)
  const color = colorOfCat(t)
  if (!t) return { id, label: id, labelPast: '', name: id, namePast: '', color, muted: mutedOf(color), directed: false, fromKinds: [], toKinds: [], deleted: true }
  // older categories got these fields written once (src/model/categoryFields.ts)
  const directed = val(t, 'directed') === '1'
  const fromKinds = kindsOf(val(t, 'fromKinds'))
  const toKinds = kindsOf(val(t, 'toKinds'))
  const rid = val(t, 'reverse')
  const rt = rid && rid !== id ? getThing(doc, rid) : undefined
  const reverse = directed && rt && !isDeleted(rt) ? { id: rid, label: wordText(doc, val(rt, 'label')) || rid, labelPast: wordText(doc, val(rt, 'labelPast').trim()), color: colorOfCat(rt), vcard: val(rt, 'vcard') || undefined } : undefined
  const name = val(t, 'label'), namePast = val(t, 'labelPast').trim()
  const typeRaw = val(t, 'categoryType').trim() as CategoryType
  const type = typeRaw && CATEGORY_TYPES.includes(typeRaw) && categoryTypeFits(typeRaw, directed, fromKinds, directed ? toKinds : fromKinds) ? typeRaw : undefined
  return {
    id,
    label: wordText(doc, name) || id,
    labelPast: wordText(doc, namePast),
    name,
    namePast,
    color,
    muted: mutedOf(color),
    vcard: val(t, 'vcard') || undefined,
    directed,
    reverse,
    type,
    fromKinds,
    toKinds: directed ? toKinds : fromKinds,
    deleted: isDeleted(t),
  }
}

const allows = (kinds: EndKind[], k: EndKind) => !kinds.length || kinds.includes(k)

/** Whether a category may connect a thing of kind `a` to one of kind `b`, in which order(s). */
export function categoryFits(c: CategoryInfo, a: EndKind, b: EndKind): { ab: boolean; ba: boolean } {
  if (!c.directed) {
    const ok = allows(c.fromKinds, a) && allows(c.fromKinds, b)
    return { ab: ok, ba: ok }
  }
  return { ab: allows(c.fromKinds, a) && allows(c.toKinds, b), ba: allows(c.fromKinds, b) && allows(c.toKinds, a) }
}

export const endKindOf = (t: YThing | undefined): EndKind => (kindOf(t) === KIND.org ? 'org' : 'person')

/** Live categories; with the kinds of both ends, those that fit them come first. */
export function liveCategories(doc: Y.Doc, ends?: [EndKind, EndKind]): CategoryInfo[] {
  const all = liveThings(doc, KIND.category)
    .map(([id, t]) => ({ info: categoryOf(doc, id), sort: Number(val(t, 'order')) || ((t.get('createdAt') as number) ?? 0) }))
    .sort((a, b) => a.sort - b.sort)
    .map((x) => x.info)
  if (!ends) return all
  const fits = (c: CategoryInfo) => {
    const f = categoryFits(c, ends[0], ends[1])
    return f.ab || f.ba
  }
  return [...all.filter(fits), ...all.filter((c) => !fits(c))]
}

/** The categories that fit two ends; the first one is a good default for a new connection. */
export const fittingCategories = (doc: Y.Doc, a: EndKind, b: EndKind) => {
  const all = liveCategories(doc, [a, b]).filter((c) => {
    const f = categoryFits(c, a, b)
    return f.ab || f.ba
  })
  // between organisations those made for them come before the ones that fit anything ("hat gegründet")
  const own = (c: CategoryInfo) => c.fromKinds.length > 0
  return a === 'org' && b === 'org' ? [...all.filter(own), ...all.filter((c) => !own(c))] : all
}

/** Direction for a new connection a–b of a category: undirected 'both', otherwise the way that fits. */
export function defaultDir(c: CategoryInfo, a: EndKind, b: EndKind): Direction {
  if (!c.directed) return 'both'
  const f = categoryFits(c, a, b)
  return f.ab || !f.ba ? 'ab' : 'ba'
}

export type NewCategory = { label: string; color?: string; labelPast?: string; directed?: boolean; reverse?: string; type?: CategoryType; fromKinds?: EndKind[]; toKinds?: EndKind[] }

export function createCategory(doc: Y.Doc, user: string, c: NewCategory) {
  const props = [
    { key: 'label', value: c.label },
    { key: 'color', value: c.color ?? PALETTE[Math.floor(Math.random() * PALETTE.length)] },
    { key: 'directed', value: c.directed ? '1' : '0' },
    { key: 'fromKinds', value: (c.fromKinds ?? []).join(',') },
    { key: 'toKinds', value: (c.directed ? (c.toKinds ?? []) : (c.fromKinds ?? [])).join(',') },
  ]
  if (c.labelPast?.trim()) props.push({ key: 'labelPast', value: c.labelPast.trim() })
  props.push({ key: 'categoryType', value: c.type && categoryTypeFits(c.type, !!c.directed) ? c.type : 'none' })
  let id = ''
  doc.transact(() => {
    id = createThing(doc, user, KIND.category, props)
    if (c.directed && c.reverse) setCategoryReverse(doc, user, id, c.reverse)
  })
  return id
}

/**
 * Make two directed categories each other's reverse ("ist Elternteil von" ↔ "ist Kind von"), or
 * with '' remove the pairing. Former partners of either are let go.
 */
export function setCategoryReverse(doc: Y.Doc, user: string, id: string, reverse: string) {
  const t = getThing(doc, id)
  if (!t) return
  doc.transact(() => {
    const unpair = (x: string) => {
      const xt = getThing(doc, x)
      const old = xt && val(xt, 'reverse')
      if (!old) return
      const ot = getThing(doc, old)
      if (ot && val(ot, 'reverse') === x) setVal(doc, user, ot, 'reverse', '')
      setVal(doc, user, xt, 'reverse', '')
    }
    unpair(id)
    if (!reverse || reverse === id) return
    unpair(reverse)
    const rt = getThing(doc, reverse)
    if (!rt) return
    setVal(doc, user, t, 'reverse', reverse)
    setVal(doc, user, rt, 'reverse', id)
    if (val(rt, 'directed') !== '1') setCategoryDirected(doc, user, reverse, true)
  })
}

/**
 * Save a category's type ('' = none). Parent and child (part-of and umbrella) are each other's
 * reverse, so a paired category gets the other one.
 */
export function setCategoryType(doc: Y.Doc, user: string, id: string, type: CategoryType | '') {
  const t = getThing(doc, id)
  if (!t) return
  const opposite = type ? OPPOSITE_TYPE[type] : undefined
  const rt = opposite && getThing(doc, val(t, 'reverse'))
  doc.transact(() => {
    setVal(doc, user, t, 'categoryType', type || 'none')
    if (rt && opposite) setVal(doc, user, rt, 'categoryType', opposite)
  })
}

/** Save what may stand on the sides (undirected: the same for both). */
export function setCategoryKinds(doc: Y.Doc, user: string, id: string, from: EndKind[], to: EndKind[]) {
  const t = getThing(doc, id)
  if (!t) return
  doc.transact(() => {
    setVal(doc, user, t, 'fromKinds', from.join(','))
    setVal(doc, user, t, 'toKinds', to.join(','))
  })
}

/**
 * Save whether a category is directed, and turn its connections to match: undirected ones are
 * always 'both'; directed ones that were 'both' get the direction their ends allow ('ab' otherwise).
 */
export function setCategoryDirected(doc: Y.Doc, user: string, id: string, directed: boolean) {
  const t = getThing(doc, id)
  if (!t) return
  const before = categoryOf(doc, id)
  const links = liveLinks(doc).filter((l) => l.category === id)
  doc.transact(() => {
    setVal(doc, user, t, 'directed', directed ? '1' : '0')
    setVal(doc, user, t, 'fromKinds', before.fromKinds.join(','))
    setVal(doc, user, t, 'toKinds', (directed ? before.toKinds : before.fromKinds).join(','))
    if (!directed && val(t, 'reverse')) setCategoryReverse(doc, user, id, '')
    const c = { ...before, directed }
    const { things } = getRoots(doc)
    for (const l of links) {
      if (!directed && l.dir !== 'both') setVal(doc, user, l.t, 'dir', 'both')
      if (directed && l.dir === 'both') setVal(doc, user, l.t, 'dir', defaultDir(c, endKindOf(things.get(l.from)), endKindOf(things.get(l.to))))
    }
  })
}

/** Has this connection ended (an end date that is not in the future)? */
export const linkEnded = (l: Link) => endedBy(dateVal(l.t, 'end'))

/** How approximate a connection's start and end are, in years (stored as `approx` on the date). */
export const linkApprox = (l: Link): PeriodApprox => ({
  start: parseApprox(dateOf(l.t, 'start')?.[1].get('approx') as string),
  end: parseApprox(dateOf(l.t, 'end')?.[1].get('approx') as string, -1),
})

/** Is an end date ("2023", "2023-10" …) reached? One without a year is: it was noted because it ended. */
export function endedBy(endIso: string | undefined) {
  // "2023-XX-04": only its year says something
  const end = (endIso ?? '').trim().replace(/-XX.*$/, '')
  if (!end) return false
  const today = new Date().toISOString().slice(0, 10)
  return end <= today.slice(0, end.length)
}

/** Is an entry with a period (a phone number, an address …) out of date? */
export const propEnded = (p: YProp) => endedBy(p.get('end') as string | undefined)

/**
 * How a connection reads, as a verb phrase whose subject is `viewer` (or, without one, its start):
 * past form once it has ended; read from the end of a directed one, its reverse category's words.
 * `arrow` says whether the phrase still needs an arrow to be understood (it points from viewer);
 * `color` is the colour of the category that is read.
 */
export function linkLabel(c: CategoryInfo, l: Link, viewer?: string): { text: string; arrow: 'out' | 'in' | 'both' | null; color: string } {
  const past = linkEnded(l)
  const fwd = (past && c.labelPast) || c.label
  if (!c.directed) return { text: fwd, arrow: null, color: c.color }
  const d = viewer ? dirFor(l, viewer) : l.dir === 'both' ? 'both' : 'out'
  if (d === 'in') {
    if (c.reverse) return { text: (past && c.reverse.labelPast) || c.reverse.label, arrow: null, color: c.reverse.color }
    return { text: fwd, arrow: 'in', color: c.color }
  }
  return { text: fwd, arrow: d === 'both' ? 'both' : null, color: c.color }
}

/** Direction that fits a category after switching to it (undirected: 'both'; otherwise keep what fits). */
export function fitDir(cat: CategoryInfo, d: Direction, allowed: { ab: boolean; ba: boolean }): Direction {
  if (!cat.directed) return 'both'
  if ((d === 'ab' && allowed.ab) || (d === 'ba' && allowed.ba)) return d
  return allowed.ab || !allowed.ba ? 'ab' : 'ba'
}

/** Both names of a category, e.g. "ist zusammen mit / ist Ex von". */
export const categoryTitle = (c: { label: string; labelPast: string }) => [c.label, c.labelPast].filter((x, i, all) => x && all.indexOf(x) === i).join(' / ')

// ---------------------------------------------------------------- online profiles and their templates

/**
 * A service with profiles the address book knows (Instagram, Wikipedia …): its name (the label of
 * a `social` entry) and a link template, see profileTemplate.ts. Shared by everyone, edited in the
 * settings like the categories; the label dropdown of the profiles offers exactly these.
 */
export type SocialService = { id: string; label: string; url: string }

export function liveSocialServices(doc: Y.Doc): SocialService[] {
  return liveThings(doc, KIND.socialService)
    .map(([id, t]) => ({ id, label: val(t, 'label'), url: val(t, 'url'), at: (t.get('createdAt') as number) ?? 0 }))
    .sort((a, b) => a.at - b.at)
    .map(({ id, label, url }) => ({ id, label, url }))
}

export function createSocialService(doc: Y.Doc, user: string, label: string, url: string) {
  return createThing(doc, user, KIND.socialService, [
    { key: 'label', value: label },
    { key: 'url', value: url },
  ].filter((p) => p.value))
}

const templateOf = (doc: Y.Doc, label: string) => {
  const l = label.trim().toLowerCase()
  return liveSocialServices(doc).find((s) => s.label.trim().toLowerCase() === l)?.url ?? ''
}
export const templateHasLang = (doc: Y.Doc, label: string) => parseTemplate(templateOf(doc, label)).hasLang

/** Username, language and link of a profile; its value is a username or a link. */
export const profileOf = (doc: Y.Doc, label: string, value: string, lang = '') => readProfile(templateOf(doc, label), value, lang)

/** The same for a stored entry (prop `social`; `lang` is only kept next to a username). */
export const profileOfProp = (doc: Y.Doc, p: YProp) => profileOf(doc, String(p.get('label') ?? ''), propValue(p), String(p.get('lang') ?? ''))

/** For comparing profiles: the same one entered as a name or as a link counts as equal. */
export const profileKey = (doc: Y.Doc, label: string, value: string) => (profileOf(doc, label, value).user ?? value).trim().toLowerCase().replace(/^@/, '')

/** The service a link belongs to, when it is not the one already chosen. */
export function serviceForUrl(doc: Y.Doc, label: string, value: string) {
  if (!looksLikeUrl(value) || profileOf(doc, label, value).user) return null
  const hit = liveSocialServices(doc).find((s) => /\.[a-z]{2,}/i.test(s.url) && readUrl(s.url, value))
  return hit ? hit.label : null
}

/** Not accounts of the person, so no "@name": what others wrote about them. */
const ABOUT_SERVICES = ['wikipedia', 'wikidata']
/** "@max" for lists and as a stand-in for a missing name; empty without a username. */
function handleOf(t: YThing) {
  const accounts = propsOf(t, 'social').filter(([, p]) => propValue(p).trim() && !ABOUT_SERVICES.includes(String(p.get('label') ?? '').trim().toLowerCase()))
  const best = accounts.find(([, p]) => String(p.get('label') ?? '').toLowerCase() === 'instagram') ?? accounts[0]
  const user = best && (t.doc ? profileOfProp(t.doc, best[1]).user : propValue(best[1]).trim().replace(/^@/, ''))
  return user ? `@${user}` : ''
}

export function categoryUsage(doc: Y.Doc, id: string) {
  return liveLinks(doc).filter((l) => l.category === id).length
}

// ---------------------------------------------------------------- links (connections)

export type Link = { id: string; t: YThing; from: string; to: string; category: string; dir: Direction }

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)

export function linkOf(id: string, t: YThing): Link {
  return { id, t, from: val(t, 'from'), to: val(t, 'to'), category: val(t, 'category') || 'knows', dir: (val(t, 'dir') || 'both') as Direction }
}

// ---------------------------------------------------------------- index (fast lookups)

/**
 * Lookups that would otherwise scan the whole address book: all (not deleted) links, the links of
 * each thing, and display names. Built once per document and then kept up to date from the
 * changes (observeDeep), so asking for one person's links costs as much as that person has links.
 *
 * Inside a transaction the observers haven't run yet, so the index may be behind; callers then
 * get null and fall back to scanning (writes are rare, reads are many).
 */
type DocIndex = {
  /** link id → link (link things not deleted themselves; whether their ends live is checked on read) */
  links: Map<string, Link>
  /** thing id → ids of links that have it as from or to */
  byThing: Map<string, Set<string>>
  /** kind → ids of things of that kind (deleted ones included) */
  byKind: Map<string, Set<string>>
  kindOf: Map<string, string>
  /** display names, dropped when the thing changes */
  names: WeakMap<YThing, string>
  /** bumped when things are added, deleted, restored or change kind */
  structure: number
  /** bumped when any link changes */
  linkVersion: number
  /** prop key → bumped when a prop with that key changes anywhere */
  keyVersion: Map<string, number>
  memo: Map<string, { stamp: string; value: unknown }>
}
const indexes = new WeakMap<Y.Doc, DocIndex>()

function docIndex(doc: Y.Doc): DocIndex | null {
  if ((doc as unknown as { _transaction: unknown })._transaction) return null
  let ix = indexes.get(doc)
  if (ix) return ix
  const { things } = getRoots(doc)
  const index: DocIndex = {
    links: new Map(),
    byThing: new Map(),
    byKind: new Map(),
    kindOf: new Map(),
    names: new WeakMap(),
    structure: 0,
    linkVersion: 0,
    keyVersion: new Map(),
    memo: new Map(),
  }
  const unlink = (id: string) => {
    const old = index.links.get(id)
    if (!old) return
    index.links.delete(id)
    index.byThing.get(old.from)?.delete(id)
    index.byThing.get(old.to)?.delete(id)
    index.linkVersion++
  }
  const refresh = (id: string) => {
    const before = index.links.get(id)
    unlink(id)
    const t = things.get(id)
    const kind = t ? kindOf(t) : undefined
    const oldKind = index.kindOf.get(id)
    if (oldKind !== kind) {
      if (oldKind !== undefined) index.byKind.get(oldKind)?.delete(id)
      if (kind !== undefined) {
        let set = index.byKind.get(kind)
        if (!set) index.byKind.set(kind, (set = new Set()))
        set.add(id)
        index.kindOf.set(id, kind)
      } else index.kindOf.delete(id)
      index.structure++
    }
    if (!t) return
    index.names.delete(t)
    if (kind !== KIND.link || t.get('deletedAt')) return
    const l = linkOf(id, t)
    index.links.set(id, l)
    // only a change of ends, category or direction counts (not e.g. typing a note)
    if (before && before.from === l.from && before.to === l.to && before.category === l.category && before.dir === l.dir) index.linkVersion--
    else index.linkVersion++
    for (const end of [l.from, l.to]) {
      let set = index.byThing.get(end)
      if (!set) index.byThing.set(end, (set = new Set()))
      set.add(id)
    }
  }
  const bumpKey = (key: unknown) => {
    if (typeof key === 'string') index.keyVersion.set(key, (index.keyVersion.get(key) ?? 0) + 1)
  }
  for (const id of things.keys()) refresh(id)
  things.observeDeep((events) => {
    const changed = new Set<string>()
    for (const e of events) {
      if (e.target === things) {
        for (const k of (e as Y.YMapEvent<YThing>).keysChanged) changed.add(k)
        index.structure++
        continue
      }
      const id = e.path[0] as string
      changed.add(id)
      if (e.path.length === 1) {
        // a thing's own fields: only deleting/restoring changes what is "live"
        const keys = (e as Y.YMapEvent<unknown>).keysChanged
        if (keys.has('deletedAt') || keys.has('kind') || keys.has('mergedInto')) index.structure++
        if (keys.has('photo')) bumpKey('@photo')
      } else if (e.path[1] === 'props') {
        const props = things.get(id)?.get('props') as Y.Map<YProp> | undefined
        if (e.path.length === 2) for (const k of (e as Y.YMapEvent<YProp>).keysChanged) bumpKey(props?.get(k)?.get('key'))
        else bumpKey(props?.get(e.path[2] as string)?.get('key'))
      }
    }
    for (const id of changed) refresh(id)
  })
  // a name in another language: every name may read differently now
  getRoots(doc).words.observe(() => {
    index.names = new WeakMap()
    index.structure++
  })
  getRoots(doc).core.observe(() => bumpKey('@core'))
  indexes.set(doc, (ix = index))
  return ix
}

/**
 * A value that changes exactly when something the deps cover changes (see memoDoc); null inside
 * a transaction. Lets a view skip recomputing when an edit doesn't concern it.
 */
export function docStamp(doc: Y.Doc, deps: { keys?: string[]; links?: boolean }): string | null {
  const ix = docIndex(doc)
  if (!ix) return null
  return `${ix.structure}|${deps.links ? ix.linkVersion : ''}|${(deps.keys ?? []).map((k) => ix.keyVersion.get(k) ?? 0).join(',')}`
}

/**
 * Everything a person's or organisation's row shows (list, graph): name (and its fallbacks),
 * sub-info (nickname, social, current organisation with its period), photo, core star, and the
 * categories' labels and colours. '@photo' / '@core': the chosen photo, core members.
 */
export const VISIBLE_KEYS = ['givenName', 'additionalName', 'familyName', 'nickname', 'social', 'org', 'email', 'tel', 'name', 'legalForm', 'nonprofit', 'orgKind', 'label', 'labelPast', 'directed', 'reverse', 'categoryType', 'color', 'colorProminent', 'date', 'orgCategory', 'emoji', '@photo', '@core']

/**
 * Cached result of `fn` that is computed again only when things are added or deleted, when links
 * change (links: true) or when a prop with one of the given keys changes anywhere. For
 * address-book wide lists that would otherwise be rebuilt on every typed letter (suggestions …).
 */
export function memoDoc<T>(doc: Y.Doc, name: string, deps: { keys?: string[]; links?: boolean }, fn: () => T): T {
  const ix = docIndex(doc)
  const stamp = docStamp(doc, deps)
  if (!ix || stamp === null) return fn()
  const hit = ix.memo.get(name)
  if (hit?.stamp === stamp) return hit.value as T
  const value = fn()
  ix.memo.set(name, { stamp, value })
  return value
}

/** Ends and category of a link are alive. */
const linkAlive = (things: Y.Map<YThing>, l: Link) => !isDeleted(things.get(l.from)) && !isDeleted(things.get(l.to)) && (l.category === UNSET_CATEGORY || !isDeleted(things.get(l.category)))

/** Links whose ends and category are alive. */
export function liveLinks(doc: Y.Doc): Link[] {
  const { things } = getRoots(doc)
  const ix = docIndex(doc)
  if (ix)
    return memoDoc(doc, 'liveLinks', { links: true }, () => {
      const out: Link[] = []
      for (const l of ix.links.values()) if (linkAlive(things, l)) out.push(l)
      return out
    })
  const out: Link[] = []
  for (const [id, t] of things) {
    if (kindOf(t) !== KIND.link || isDeleted(t)) continue
    const l = linkOf(id, t)
    if (linkAlive(things, l)) out.push(l)
  }
  return out
}

export const linksBetween = (doc: Y.Doc, a: string, b: string) => linksOf(doc, a).filter((l) => (l.from === a && l.to === b) || (l.from === b && l.to === a))

export function linksOf(doc: Y.Doc, id: string): Link[] {
  const ix = docIndex(doc)
  if (!ix) return liveLinks(doc).filter((l) => l.from === id || l.to === id)
  const { things } = getRoots(doc)
  const out: Link[] = []
  for (const lid of ix.byThing.get(id) ?? []) {
    const l = ix.links.get(lid)
    if (l && linkAlive(things, l)) out.push(l)
  }
  return out
}

/** Direction of a link as seen from one of its ends. */
export function dirFor(l: Link, viewer: string): 'out' | 'in' | 'both' {
  if (l.dir === 'both') return 'both'
  return (l.from === viewer) === (l.dir === 'ab') ? 'out' : 'in'
}

/** Direction relative to an ordered pair (a, b). */
export function dirRelative(l: Link, a: string): Direction {
  if (l.dir === 'both' || l.from === a) return l.dir
  return l.dir === 'ab' ? 'ba' : 'ab'
}

export function addLink(doc: Y.Doc, user: string, from: string, to: string, category: string, dir: Direction = 'both') {
  return createThing(doc, user, KIND.link, [
    { key: 'from', value: from },
    { key: 'to', value: to },
    { key: 'category', value: category },
    { key: 'dir', value: dir },
    { key: 'note', value: '', text: true },
  ])
}

/**
 * Details of a connection (all optional):
 * - role: what someone is in it – a job title towards an organisation ("Frontend Developer"),
 *   or e.g. "beste Freundin" between people
 * - start / end: its dates "Beginn" and "Ende" (see DATE_LABELS)
 * - note: free text
 */
export const LINK_DETAIL_KEYS = ['role', 'start', 'end', 'note'] as const
export type LinkDetailKey = (typeof LINK_DETAIL_KEYS)[number]

/** The entry a detail is stored in. */
export const detailOf = (t: YThing, key: LinkDetailKey): [string, YProp] | undefined => (isDateKey(key) ? dateOf(t, key) : propsOf(t, key)[0])
export const detailVal = (t: YThing, key: LinkDetailKey) => (isDateKey(key) ? dateVal(t, key) : val(t, key))
export const setDetail = (doc: Y.Doc, user: string, t: YThing, key: LinkDetailKey, v: string) => (isDateKey(key) ? setDate(doc, user, t, key, v) : setVal(doc, user, t, key, v))
/** The nickname one side of a connection goes by there. */
const nickKey = (l: Link, id: string) => (l.from === id ? 'asFrom' : 'asTo')
export const linkNick = (doc: Y.Doc, l: Link, id: string) => nickOf(doc, id, val(l.t, nickKey(l, id)))
export const setLinkNick = (doc: Y.Doc, user: string, l: Link, id: string, as: string) => setVal(doc, user, l.t, nickKey(l, id), as)
/** Add the entry of a detail, e.g. for a comment that comes before the value. */
export const addDetail = (doc: Y.Doc, user: string, t: YThing, key: LinkDetailKey, init: PropInit) =>
  isDateKey(key) ? addProp(doc, user, t, 'date', { ...init, label: DATE_LABELS[key] }) : addProp(doc, user, t, key, init)

/** Copy a connection's details to another one, with their ≈ and comments. */
export function copyLinkDetails(doc: Y.Doc, user: string, from: YThing, to: YThing, keys: readonly LinkDetailKey[] = LINK_DETAIL_KEYS) {
  for (const key of keys) {
    const p = detailOf(from, key)?.[1]
    if (!p || (!propValue(p) && !p.get('comment'))) continue
    setDetail(doc, user, to, key, propValue(p))
    copySources(p, detailOf(to, key)![1])
    for (const attr of ['approx', 'comment']) if (p.get(attr)) setProp(doc, user, to, detailOf(to, key)![0], attr, p.get(attr) as string)
  }
}

export const linkPeriodKey = (l: Link) => periodSortKey(dateVal(l.t, 'start'), dateVal(l.t, 'end'))
/** Newest first (ongoing on top), undated last. */
export const sortByPeriod = (links: Link[]) => [...links].sort((x, y) => comparePeriods(linkPeriodKey(x), linkPeriodKey(y)))

/** "Anna befreundet Ben – und umgekehrt": a connection as one line, seen from a. */
export function linkSentence(a: string, b: string, label: string, d: Direction) {
  if (d === 'ab') return `${a} ${label} ${b}`
  if (d === 'ba') return `${b} ${label} ${a}`
  return tr('thing.both-ways', { a, label, b })
}

/** A connection as one sentence from a's side, with its category's past form and reverse category. */
export function catSentence(c: CategoryInfo, past: boolean, a: string, b: string, d: Direction) {
  const fwd = (past && c.labelPast) || c.label
  if (!c.directed) return `${a} ${fwd} ${b}`
  if (d === 'ba') return c.reverse ? `${a} ${(past && c.reverse.labelPast) || c.reverse.label} ${b}` : `${b} ${fwd} ${a}`
  return linkSentence(a, b, fwd, d)
}

/** Set a link's direction relative to the ordered pair (a, b). */
export function setLinkDir(doc: Y.Doc, user: string, l: Link, a: string, d: Direction) {
  const stored: Direction = d === 'both' || l.from === a ? d : d === 'ab' ? 'ba' : 'ab'
  setVal(doc, user, l.t, 'dir', stored)
}

/**
 * A new connection a–b: between people without a kind yet (choosing one for them would e.g. move
 * them in the family tree at once), otherwise with the first category that fits them.
 */
export function addDefaultLink(doc: Y.Doc, user: string, a: string, b: string) {
  const ka = endKindOf(getThing(doc, a)), kb = endKindOf(getThing(doc, b))
  if (ka === 'person' && kb === 'person') return addLink(doc, user, a, b, UNSET_CATEGORY)
  const c = fittingCategories(doc, ka, kb)[0] ?? categoryOf(doc, 'knows')
  return addLink(doc, user, a, b, c.id, defaultDir(c, ka, kb))
}

/** Change a connection's category; its direction follows (undirected: 'both', directed: what fits its ends). */
export function setLinkCategory(doc: Y.Doc, user: string, l: Link, category: string) {
  const { things } = getRoots(doc)
  const c = categoryOf(doc, category)
  const f = categoryFits(c, endKindOf(things.get(l.from)), endKindOf(things.get(l.to)))
  const dir: Direction = !c.directed ? 'both' : (l.dir === 'ab' && f.ab) || (l.dir === 'ba' && f.ba) ? l.dir : f.ab || !f.ba ? 'ab' : 'ba'
  doc.transact(() => {
    setVal(doc, user, l.t, 'category', category)
    if (dir !== l.dir) setVal(doc, user, l.t, 'dir', dir)
  })
}

/** Connect every pair of ids with a category (an existing same-category link is widened). */
export function connectAll(doc: Y.Doc, user: string, ids: string[], category: string, dir: Direction = 'both') {
  doc.transact(() => {
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i], b = ids[j]
        const existing = linksBetween(doc, a, b).find((l) => l.category === category)
        if (!existing) addLink(doc, user, a, b, category, dir)
        else if (dirRelative(existing, a) !== dir) setVal(doc, user, existing.t, 'dir', 'both')
      }
  })
}

/**
 * Connect a (first) with b in one way and return the connection. One like that which has a role or dates
 * is an entry of its own: another one is added next to it. Without a kind, the one they have is enough.
 */
export function joinPair(doc: Y.Doc, user: string, a: string, b: string, category: string, dir: Direction) {
  const links = linksBetween(doc, a, b)
  if (category === UNSET_CATEGORY && links.length) return links[0].id
  const same = links.find((l) => l.category === category)
  if (!same || LINK_DETAIL_KEYS.some((k) => k !== 'note' && detailVal(same.t, k))) return addLink(doc, user, a, b, category, dir)
  if (dirRelative(same, a) !== dir) setVal(doc, user, same.t, 'dir', 'both')
  return same.id
}

/** A person's organisations, biggest (most connections) first, ties alphabetical. */
export function orgLinksOf(doc: Y.Doc, id: string) {
  const { things } = getRoots(doc)
  const size = (orgId: string) => linksOf(doc, orgId).length
  return linksOf(doc, id)
    .map((l) => ({ l, orgId: l.from === id ? l.to : l.from }))
    .filter((x) => kindOf(things.get(x.orgId)) === KIND.org)
    .map((x) => ({ ...x, name: displayName(things.get(x.orgId)), size: size(x.orgId) }))
    .sort((a, b) => b.size - a.size || collator.compare(a.name, b.name))
}

/** Find an organisation by name (case-insensitive) or create it. */
export function findOrCreateOrg(doc: Y.Doc, user: string, name: string) {
  const n = name.trim().toLowerCase()
  const found = liveThings(doc, KIND.org).find(([, t]) => propsOf(t, 'name').some(([, p]) => propValue(p).trim().toLowerCase() === n))
  return found ? found[0] : createThing(doc, user, KIND.org, [{ key: 'name', value: name.trim() }])
}

// ---------------------------------------------------------------- merge

function copyProps(from: YThing, to: YThing, user: string) {
  const sig = (p: YProp) => `${p.get('key')}|${p.get('label') ?? ''}|${propValue(p).trim().toLowerCase()}|${JSON.stringify(extraOf(p))}`
  const have = new Map(propsOf(to).map(([, p]) => [sig(p), p]))
  for (const [, p] of propsOf(from)) {
    if (!propValue(p).trim() && !Object.keys(extraOf(p)).length) continue
    const same = have.get(sig(p))
    if (same) {
      copySources(p, same)
      continue
    }
    const id = addPropRaw(to, user, p.get('key') as string, {
      value: propValue(p),
      label: p.get('label') as string,
      comment: p.get('comment') as string,
      text: p.get('value') instanceof Y.Text,
      extra: extraOf(p),
    })
    const made = propById(to, id)!
    copySources(p, made)
    have.set(sig(p), made)
  }
}

/**
 * Merge several things of the same kind into the oldest one. Nothing is dropped: props are
 * unioned (exact duplicates skipped), photos and links move over; the others go to the trash.
 */
export function mergeThings(doc: Y.Doc, user: string, ids: string[]) {
  const { things, core } = getRoots(doc)
  const sorted = [...ids].sort((a, b) => ((things.get(a)?.get('createdAt') as number) ?? 0) - ((things.get(b)?.get('createdAt') as number) ?? 0))
  const target = sorted[0]
  const tt = things.get(target)!
  const sources = sorted.slice(1)
  doc.transact(() => {
    for (const sid of sources) {
      const s = things.get(sid)
      if (!s) continue
      copyProps(s, tt, user)
      for (const ph of photosOf(s)) {
        const m = photosMap(tt)
        if (m.has(ph.id)) continue
        const info = new Y.Map<unknown>()
        m.set(ph.id, info)
        info.set('addedAt', ph.addedAt)
        info.set('addedBy', ph.addedBy)
        if (ph.media !== undefined) info.set('media', ph.media)
      }
      if (!currentPhoto(tt) && currentPhoto(s)) tt.set('photo', currentPhoto(s))
      if (core.has(sid)) {
        core.set(target, true)
        core.delete(sid)
      }
      for (const l of linksOf(doc, sid)) {
        const other = l.from === sid ? l.to : l.from
        softDeleteThing(doc, user, l.id)
        if (other === target || sources.includes(other)) continue
        const from = l.from === sid ? target : l.from
        const to = l.to === sid ? target : l.to
        // the nicknames were copied, so their entries are others now
        const nicks = [l.from, l.to].map((id) => nickOf(doc, id, val(l.t, nickKey(l, id)))?.name ?? '')
        const asOf = (id: string, name: string) => nicknamesOf(things.get(id)).find((n) => sameNick(n.name, name))?.id ?? ''
        const asFrom = asOf(from, nicks[0]), asTo = asOf(to, nicks[1])
        // one with another role, period or comment is an entry of its own and stays
        const dup = linksBetween(doc, from, to).find((x) => x.category === l.category && LINK_DETAIL_KEYS.every((k) => !detailVal(l.t, k) || detailVal(l.t, k) === detailVal(x.t, k)) && (!asFrom || asFrom === linkNick(doc, x, from)?.id) && (!asTo || asTo === linkNick(doc, x, to)?.id))
        if (dup) {
          if (dirRelative(dup, from) !== dirRelative(l, l.from)) setVal(doc, user, dup.t, 'dir', 'both')
          copySources(l.t, dup.t)
          continue
        }
        const nid = addLink(doc, user, from, to, l.category, l.dir)
        copyLinkDetails(doc, user, l.t, things.get(nid)!)
        copySources(l.t, things.get(nid)!)
        if (asFrom) setVal(doc, user, things.get(nid)!, 'asFrom', asFrom)
        if (asTo) setVal(doc, user, things.get(nid)!, 'asTo', asTo)
      }
      s.set('deletedAt', Date.now())
      s.set('deletedBy', user)
      s.set('mergedInto', target)
    }
    stamp(tt, user)
  })
  return target
}

// ---------------------------------------------------------------- history (backups)

/** Restore a thing to an older snapshot's state. Written as new edits, so it syncs and can be undone. */
export function restoreThing(doc: Y.Doc, user: string, id: string, snapshot: YThing) {
  const t = getThing(doc, id)
  if (!t) return
  doc.transact(() => {
    for (const [, p] of propsOf(t)) {
      p.set('deletedAt', Date.now())
      p.set('deletedBy', user)
    }
    for (const [, p] of propsOf(snapshot)) {
      const id = addPropRaw(t, user, p.get('key') as string, {
        value: propValue(p),
        label: p.get('label') as string,
        comment: p.get('comment') as string,
        text: p.get('value') instanceof Y.Text,
        extra: extraOf(p),
      })
      copySources(p, propById(t, id)!)
    }
    const photoId = currentPhoto(snapshot)
    if (photoId) {
      const m = photosMap(t)
      let info = m.get(photoId)
      if (!info) {
        info = new Y.Map<unknown>()
        m.set(photoId, info)
        info.set('addedAt', Date.now())
        info.set('addedBy', user)
      }
      info.delete('deletedAt')
      t.set('photo', photoId)
    } else t.delete('photo')
    t.delete('deletedAt')
    t.delete('deletedBy')
    t.delete('mergedInto')
    stamp(t, user)
  })
}

// ---------------------------------------------------------------- example data

export function seedExample(doc: Y.Doc, user: string) {
  doc.transact(() => {
    const p = (given: string, family: string) =>
      createThing(doc, user, KIND.person, [
        { key: 'givenName', value: given },
        { key: 'familyName', value: family },
      ])
    const anna = p('Anna', 'Becker'), ben = p('Ben', 'Krüger'), clara = p('Clara', 'Wolf'), david = p('David', 'Lang'), eva = p('Eva', 'Schulz')
    const club = createThing(doc, user, KIND.org, [{ key: 'name', value: 'Sportverein Nord' }])
    setCore(doc, anna, true)
    setCore(doc, ben, true)
    addLink(doc, user, anna, ben, 'knows')
    addLink(doc, user, anna, clara, 'knows')
    addLink(doc, user, ben, david, 'knows')
    addLink(doc, user, clara, eva, 'sibling')
    addLink(doc, user, david, club, 'member-of', 'ab')
    addLink(doc, user, ben, club, 'founded', 'ab')
  })
}
