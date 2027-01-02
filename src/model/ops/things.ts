import * as Y from 'yjs'
import { tr } from '../../i18n'
import { extraOf, linesToText, addressLines, partsOf } from '../address'
import { uid } from '../ids'
import { docIndex } from './links'
import { isLive } from './people'
import { handleOf } from './profiles'
import { mayWrite, viewerOf } from '../areas/rights'
import { addEntryToArea, areasOfEntry, copiesOf, copiesToChange, copiesToTakeOut, groupOf, hasCopies, liveEntry, mayLeaveArea, mayTakeOutOf, mirrorCopies, OF, oneOfEach, sameEntry, takeEntryOutOfArea } from '../areas/copies'
import { areaOfEntry, intoArea, intoAreas, onRouted, routed, workingAreas } from '../areas/route'
import { checkTakeOutThing, NotYours } from '../areas/takeOut'
import { getRoots, KIND, type YThing, type YProp, type HistoryItem } from '../schema'
import { wordText } from '../words'

// what is written into an entry directly reaches its copies in other areas
onRouted(mirrorCopies)

export { collator } from '../alphabet'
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
/**
 * Whether whoever looks has anything of it: an object all of whose entries are in areas they are not in is
 * an empty shell, and for them it is not there. What was taken out of their areas counts as nothing. What they
 * made themselves and have not filled yet is there, and so is what has been emptied for who sees everything.
 */
export function isSeen(t: YThing): boolean {
  const props = t.get('props') as Y.Map<YProp> | undefined
  for (const p of props?.values() ?? []) if (!p.get('deletedAt')) return true
  const viewer = t.doc && viewerOf(t.doc)
  return !viewer || t.get('createdBy') === viewer.user || (!!viewer.admin && !!props?.size)
}
export const isDeleted = (t: YThing | undefined) => !t || !!t.get('deletedAt') || !isSeen(t)
/** One whoever looks has nothing of, but which is there: a connection can lead to it (`linksOf` with `shells`). They can enter something about it. */
export const isShell = (t: YThing | undefined): boolean => !!t && !t.get('deletedAt') && !isSeen(t)

/**
 * Edits by the same person within this window keep the first stamp: every overwritten value stays
 * in the document as a tombstone, so re-stamping on each change made it grow fast.
 */
const STAMP_WINDOW = 60 * 1000

export function stamp(t: Y.Map<unknown>, user: string) {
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
export type PropInit = { value?: string; label?: string; comment?: string; text?: boolean; extra?: Record<string, string> }

export function createThing(doc: Y.Doc, user: string, kind: string, props: ({ key: string } & PropInit)[] = [], id: string = uid((x) => getRoots(doc).things.has(x))) {
  doc.transact(() => {
    const { things } = getRoots(doc)
    // never a second shell under an id: it would take the place of the first, for everybody, with all that is in it
    let t = things.get(id)
    if (!t) {
      t = new Y.Map<unknown>()
      things.set(id, t)
      t.set('kind', kind)
      t.set('props', new Y.Map<YProp>())
      t.set('createdAt', Date.now())
      t.set('createdBy', user)
    }
    stamp(t, user)
    // made empty for certain areas: its first entries go there
    const said = routed(doc).all
    if (said && !props.length) meant.set(t, said)
    for (const p of props) addPropRaw(t, user, p.key, p)
  })
  return id
}

/**
 * Where the first entries of something that has none yet are meant to go, as long as this device remembers:
 * said when it was made, or chosen at its sign before anything was typed.
 */
const meant = new WeakMap<YThing, string[]>()
export const meanAreas = (t: YThing, areas: string[]) => void (areas.length ? meant.set(t, [...new Set(areas)]) : meant.delete(t))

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
  checkTakeOutThing(t)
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

/** Live props, optionally of one key, in display order. One that is in several areas comes once (areas/copies.ts). */
export function propsOf(t: YThing | undefined, key?: string): [string, YProp][] {
  const m = t?.get('props') as Y.Map<YProp> | undefined
  if (!m) return []
  const live = [...m.entries()].filter(([, p]) => !p.get('deletedAt') && (!key || p.get('key') === key))
  return (hasCopies(live) ? oneOfEach(live) : live).sort((a, b) => ((a[1].get('order') as number) ?? 0) - ((b[1].get('order') as number) ?? 0))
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

/** The areas an object has live entries in, as far as whoever looks has them. */
export function areasOf(t: YThing | undefined, /** not those only a live location is in */ settled = false): string[] {
  const out = new Set<string>()
  for (const p of (t?.get('props') as Y.Map<YProp> | undefined)?.values() ?? []) {
    if (p.get('deletedAt') || (settled && p.get('key') === 'adr' && isLive(p))) continue
    const area = areaOfEntry(p)
    if (area) out.add(area)
  }
  return [...out]
}
/**
 * Where a new entry of an object goes: into every area the object is in already and whoever looks may write.
 * Nothing there yet: where it was said (`intoAreas`), else the areas that are worked in.
 */
export function areasForNew(t: YThing): string[] {
  const doc = t.doc!, r = routed(doc)
  if (r.into) return [r.into]
  const there = areasOf(t, true).filter((a) => mayWrite(doc, a))
  if (there.length) return there
  const said = (r.all ?? meant.get(t))?.filter((a) => mayWrite(doc, a))
  return said?.length ? said : workingAreas(doc)
}

/**
 * What `f` makes new out of the page of something else goes where that is: into the areas the entries of
 * `ids` lie in, all of them together, and stays changeable. Where they are in no area, or other areas were
 * said already (`intoAreas`), it is as always.
 */
export function nextTo<T>(doc: Y.Doc, ids: (string | undefined)[], f: () => T): T {
  if (routed(doc).all) return f()
  const areas = [...new Set(ids.flatMap((id) => areasOf(getThing(doc, id))))]
  return areas.length ? intoAreas(doc, areas, f) : f()
}

export function addPropRaw(t: YThing, user: string, key: string, init: PropInit = {}) {
  const props = propsMap(t), at = order(), now = Date.now()
  let first = ''
  for (const area of areasForNew(t)) {
    const id = uid((x) => props.has(x)), p = new Y.Map<unknown>()
    intoArea(t.doc!, area, () => props.set(id, p))
    p.set('key', key)
    p.set('value', init.text ? new Y.Text(init.value ?? '') : (init.value ?? ''))
    if (init.label) p.set('label', init.label)
    if (init.comment) p.set('comment', init.comment)
    for (const [k, v] of Object.entries(init.extra ?? {})) if (v) p.set(k, v)
    // the same entry in a further area
    if (first) p.set(OF, first)
    p.set('order', at)
    p.set('createdAt', now)
    p.set('createdBy', user)
    p.set('updatedAt', now)
    p.set('updatedBy', user)
    first ||= id
  }
  return first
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

export const propById = (t: YThing, id: string) => (t.get('props') as Y.Map<YProp> | undefined)?.get(id)

/**
 * Change value, label, comment or another plain string attribute (e.g. an address part) of a
 * prop; keeps who/when and a coalesced history.
 */
export function setProp(doc: Y.Doc, user: string, t: YThing, propId: string, field: string, v: string) {
  const p = propById(t, propId)
  if (!p) return
  if ((field === 'value' ? propValue(p) : ((p.get(field) as string) ?? '')) === v) return
  // in every area the entry is in
  const copies = copiesToChange(t, propId)
  doc.transact(() => {
    for (const q of copies.length ? copies.map(([, q]) => q) : [p]) {
      snapshotIfNeeded(q, user)
      if (field === 'value' && q.get('value') instanceof Y.Text) {
        const text = q.get('value') as Y.Text
        text.delete(0, text.length)
        text.insert(0, v)
      } else if (v || field === 'value') q.set(field, v)
      else q.delete(field)
      // somebody looked at it
      if (q.has('auto')) q.delete('auto')
      stamp(q, user)
    }
    stamp(t, user)
  })
}

/** The app entered it by itself (seller.ts), and nobody changed it or said that it is right. */
export const isAuto = (p: YProp) => p.get('auto') === '1'
export const autoProps = (t: YThing | undefined) => propsOf(t).flatMap(([, p]) => (isAuto(p) ? [p] : []))
/** Somebody says that these are right. */
export const checked = (doc: Y.Doc, user: string, props: YProp[]) =>
  doc.transact(() => {
    for (const p of props) {
      p.delete('auto')
      stamp(p, user)
    }
  })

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

/** Takes an entry away: out of every area whoever looks may take it out of. In the others it stays, and that is said. */
export function removeProp(doc: Y.Doc, user: string, t: YThing, propId: string) {
  if (!propById(t, propId)) return
  const all = copiesOf(t, propId), mine = copiesToTakeOut(t, propId)
  doc.transact(() => {
    for (const [, p] of mine) {
      snapshotIfNeeded(p, user, undefined, true)
      p.set('deletedAt', Date.now())
      p.set('deletedBy', user)
    }
    stamp(t, user)
  })
  if (mine.length < all.length) throw new NotYours('entry')
}

// ---------------------------------------------------------------- areas of entries and of whole objects

export { areasOfEntry, liveEntry, mayLeaveArea, mayTakeOutOf, sameEntry }
/** What an object is known by: its name, and of a connection whom it is between. */
const NAMES = ['givenName', 'familyName', 'additionalName', 'nickname', 'name', 'title', 'label', 'text', 'from', 'to']
/** Where the title of an event stays while it is something else: on a person `title` is a job. */
export const EVENT_TITLE = 'eventTitle'
/** The areas the name of a thing lies in: there it is somebody, elsewhere only an entry without a name. Without a name: all its areas. */
export function areasOfName(t: YThing): string[] {
  const out = new Set<string>()
  for (const [id, p] of propsOf(t)) if (NAMES.includes(String(p.get('key')))) for (const a of areasOfEntry(t, id)) out.add(a)
  return out.size ? [...out] : areasOf(t)
}

/** Puts an entry into a further area, where it then stands as well. */
export const addToArea = (doc: Y.Doc, user: string, t: YThing, propId: string, area: string) => addEntryToArea(doc, user, t, propId, area, uid)
/** Takes an entry out of one of its areas; in its last one it stays. */
export const takeOutOfArea = (doc: Y.Doc, user: string, t: YThing, propId: string, area: string) => takeEntryOutOfArea(doc, user, t, propId, area)
/** Everything that is entered about an object, into a further area; but not where somebody's device was: that only goes one by one. */
export function addThingToArea(doc: Y.Doc, user: string, t: YThing, area: string) {
  doc.transact(() => {
    for (const [id, p] of propsOf(t)) if (p.get('key') !== 'adr' || !isLive(p)) addEntryToArea(doc, user, t, id, area, uid)
    stamp(t, user)
  })
}
/** The entries of an object in an area, those that are in another one as well and those that are only there. */
function entriesAt(t: YThing, area: string) {
  const here = propsOf(t).filter(([id]) => areasOfEntry(t, id).includes(area)), both = here.filter(([id]) => areasOfEntry(t, id).length > 1)
  return { both, only: here.filter((e) => !both.includes(e)) }
}
/** What of an object is only in this area: it stays there when the object leaves. */
export const onlyIn = (t: YThing, area: string) => entriesAt(t, area).only.map(([id]) => id)
/** Whether whoever looks may take an object out of this area, were it not its last. */
export const mayTakeThingOutOf = (t: YThing, area: string) => propsOf(t).every(([id]) => mayTakeOutOf(t, id, area))
/** Whether an object can leave an area: its name stays in another one, and whoever looks may take out what goes. */
export function mayThingLeaveArea(t: YThing, area: string) {
  const { both, only } = entriesAt(t, area)
  return both.length > 0 && !only.some(([, p]) => NAMES.includes(String(p.get('key'))) && propValue(p).trim()) && both.every(([id]) => mayLeaveArea(t, id, area))
}
/**
 * Takes an object out of an area: every entry of it that is in another one, too. What is only there stays, as
 * nothing is ever without an area; to bring it to others is for whoever can say that they may see it.
 */
export function takeThingOutOfArea(doc: Y.Doc, user: string, t: YThing, area: string) {
  if (!mayThingLeaveArea(t, area)) throw new NotYours('entry')
  const going = entriesAt(t, area).both
  doc.transact(() => {
    for (const [id] of going) takeEntryOutOfArea(doc, user, t, id, area)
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

/** Props of a key that were deleted (newest first), to show in a field's history. One that only left an area is still there, and one that was in several is one. */
export function deletedPropsOf(t: YThing | undefined, key: string): [string, YProp][] {
  const m = t?.get('props') as Y.Map<YProp> | undefined, known = new Set<string>()
  return [...(m?.entries() ?? [])]
    .filter(([id, p]) => p.get('deletedAt') && p.get('key') === key && !liveEntry(t, id))
    .sort((a, b) => (b[1].get('deletedAt') as number) - (a[1].get('deletedAt') as number))
    .filter(([id, p]) => !known.has(groupOf(id, p)) && known.add(groupOf(id, p)))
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
/** First name, or whatever there is. */
export const shortName = (doc: Y.Doc, id: string) => val(getThing(doc, id), 'givenName').trim() || displayName(getThing(doc, id))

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
export const isDateKey = (key: string): key is DateKey => key in DATE_LABELS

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
  if (kind === KIND.org) return val(t, 'name') || formerName(t) || tr('thing.org-unnamed')
  if (kind === KIND.category) return word() || tr('thing.category')
  if (kind === KIND.role) return word() || tr('common.role')
  if (kind === KIND.generation) return word() || tr('common.generation')
  if (kind === KIND.orgCategory || kind === KIND.addressLabel) return word() || tr('thing.category-unnamed')
  if (kind === KIND.place) {
    const adr = propsOf(t, 'adr')[0]?.[1]
    return val(t, 'name').trim() || (adr && propValue(adr).trim()) || linesToText(addressLines(partsOf(adr)).slice(0, 1)) || formerName(t) || tr('common.place-no-name')
  }
  if (kind === KIND.event) return val(t, 'title').trim() || formerName(t) || tr('thing.event-unnamed')
  if (kind === KIND.task) return val(t, 'title').trim() || tr('thing.task-unnamed')
  if (kind === KIND.topic) return word() || formerName(t) || tr('thing.thing-unnamed')
  if (kind === KIND.fact) return val(t, 'text') || tr('thing.fact-unnamed')
  if (kind === KIND.socialService) return val(t, 'label') || tr('common.online-profile')
  const full = [val(t, 'givenName'), val(t, 'additionalName'), val(t, 'familyName')].filter(Boolean).join(' ')
  if (full) return full
  const nick = val(t, 'nickname')
  if (nick) return nick
  const handle = handleOf(t)
  if (handle) return handle
  return val(t, 'org') || val(t, 'email') || val(t, 'tel') || formerName(t) || tr('common.no-name')
}
/** What it was called as something else (changeKind.ts), where nobody could give it its name anew: better than none. */
function formerName(t: YThing): string {
  const person = [val(t, 'givenName'), val(t, 'additionalName'), val(t, 'familyName')].filter(Boolean).join(' ')
  return val(t, 'name').trim() || person || val(t, 'nickname').trim() || val(t, EVENT_TITLE).trim() || wordText(t.doc, val(t, 'label').trim())
}
