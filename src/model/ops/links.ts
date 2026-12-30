import * as Y from 'yjs'
import { tr } from '../../i18n'
import { periodSortKey, comparePeriods } from '../period'
import { getRoots, isType, KIND, type YThing, type Direction, type YProp } from '../schema'
import { copySources } from '../sources'
import { UNSET_CATEGORY, endKindOf, fittingCategories, categoryOf, defaultDir, categoryFits, type CategoryInfo } from './categories'
import { nickOf } from './people'
import { NotYours } from '../areas/takeOut'
import { intoAreas, isRouted, routed, saidAreas } from '../areas/route'
import { areasOf, areasOfName, mayThingLeaveArea, takeThingOutOfArea, val, kindOf, isDeleted, isSeen, isShell, createThing, isDateKey, dateOf, propsOf, dateVal, setDate, setVal, addProp, DATE_LABELS, propValue, setProp, getThing, displayName, collator, liveThings, type PropInit } from './things'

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
  /** those whoever looks has nothing of (`isSeen`) */
  unseen: Set<string>
  /** bumped when things are added, deleted, restored or change kind */
  structure: number
  /** bumped when any link changes */
  linkVersion: number
  /** prop key → bumped when a prop with that key changes anywhere */
  keyVersion: Map<string, number>
  memo: Map<string, { stamp: string; value: unknown }>
}
const indexes = new WeakMap<Y.Doc, DocIndex>()

export function docIndex(doc: Y.Doc): DocIndex | null {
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
    unseen: new Set(),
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
    // its first entry, or its last one gone
    if (isSeen(t) === index.unseen.has(id)) {
      index.unseen.has(id) ? index.unseen.delete(id) : index.unseen.add(id)
      index.structure++
    }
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
export const VISIBLE_KEYS = ['givenName', 'additionalName', 'familyName', 'nickname', 'social', 'org', 'email', 'tel', 'name', 'legalForm', 'nonprofit', 'orgKind', 'label', 'labelPast', 'directed', 'reverse', 'categoryType', 'color', 'colorProminent', 'date', 'orgCategory', 'emoji', 'icon', '@photo', '@core']

/**
 * Cached result of `fn` that is computed again only when things are added or deleted, when links
 * change (links: true) or when a prop with one of the given keys changes anywhere. For
 * address-book wide lists that would otherwise be rebuilt on every typed letter (suggestions …).
 */
export function memoDoc<T>(doc: Y.Doc, name: string, deps: { keys?: string[]; links?: boolean }, fn: () => T): T {
  const ix = docIndex(doc)
  const stamp = docStamp(doc, deps)
  if (!ix || stamp === null) return whileWriting(doc, name, fn)
  const hit = ix.memo.get(name)
  if (hit?.stamp === stamp) return hit.value as T
  const value = fn()
  ix.memo.set(name, { stamp, value })
  return value
}

/**
 * While something is being written (inside a transaction) the index above is not up to date, so nothing is taken
 * from it. What was worked out there is still kept until the next thing is written: otherwise whatever reads a
 * lot in between, like a sentence of a fact, makes every list anew for every word, and that takes longer than a
 * server may work on one request (tests/model/writing.test.ts).
 */
const written = new WeakMap<Y.Transaction, { at: string; memo: Map<string, unknown> }>()
function whileWriting<T>(doc: Y.Doc, name: string, fn: () => T): T {
  const t = (doc as unknown as { _transaction: Y.Transaction | null })._transaction
  // what comes from elsewhere is not counted below
  if (!t?.local) return fn()
  // everything written here is either new (the clock of this device goes on) or taken away
  const at = () => {
    let gone = 0
    for (const d of t.deleteSet.clients.values()) gone += d.length
    // every area is written under a client id of its own (areas/route.ts)
    let clock = Y.getState(doc.store, doc.clientID)
    if (isRouted(doc)) for (const c of routed(doc).clients.values()) clock += Y.getState(doc.store, c)
    return `${clock}:${gone}`
  }
  const now = at()
  let w = written.get(t)
  if (w?.at !== now) written.set(t, (w = { at: now, memo: new Map() }))
  if (w.memo.has(name)) return w.memo.get(name) as T
  const value = fn()
  // not if it wrote something itself
  if (at() === now) w.memo.set(name, value)
  return value
}

/** Only people and organisations are connected: anything else that is an end was one of them. */
const hasLinks = (t: YThing | undefined) => !isType(kindOf(t)) || kindOf(t) === KIND.person || kindOf(t) === KIND.org
/** Ends and category of a link are alive. A category whoever looks has nothing of is there all the same: they see that there is a connection, not which (`categoryOf`). */
const linkAlive = (things: Y.Map<YThing>, l: Link, shells = false) => {
  const from = things.get(l.from), to = things.get(l.to), a = !isDeleted(from), b = !isDeleted(to)
  // one end was made something that has no connections (changeKind.ts): it waits until that is changed back
  if (!hasLinks(from) || !hasLinks(to)) return false
  if (!(a && b) && !(shells && ((a && isShell(to)) || (b && isShell(from))))) return false
  const c = things.get(l.category)
  return l.category === UNSET_CATEGORY || (!!c && !c.get('deletedAt'))
}

/**
 * Links whose ends and category are alive. `shells`: also those that lead to somebody or something whoever looks
 * has nothing of (`isShell`). Most of what counts, compares and suggests has no use for these.
 */
export function liveLinks(doc: Y.Doc, shells = false): Link[] {
  const { things } = getRoots(doc)
  const ix = docIndex(doc)
  if (ix)
    return memoDoc(doc, shells ? 'liveLinks+shells' : 'liveLinks', { links: true }, () => {
      const out: Link[] = []
      for (const l of ix.links.values()) if (linkAlive(things, l, shells)) out.push(l)
      return out
    })
  const out: Link[] = []
  for (const [id, t] of things) {
    if (kindOf(t) !== KIND.link || isDeleted(t)) continue
    const l = linkOf(id, t)
    if (linkAlive(things, l, shells)) out.push(l)
  }
  return out
}

export const linksBetween = (doc: Y.Doc, a: string, b: string) => linksOf(doc, a, true).filter((l) => (l.from === a && l.to === b) || (l.from === b && l.to === a))

/** Those of one thing; `shells` as in `liveLinks`. */
export function linksOf(doc: Y.Doc, id: string, shells = false): Link[] {
  const ix = docIndex(doc)
  if (!ix) return liveLinks(doc, shells).filter((l) => l.from === id || l.to === id)
  const { things } = getRoots(doc)
  const out: Link[] = []
  for (const lid of ix.byThing.get(id) ?? []) {
    const l = ix.links.get(lid)
    if (l && linkAlive(things, l, shells)) out.push(l)
  }
  return out
}

// ---------------------------------------------------------------- connections in areas

/**
 * The connections that go along when these are put into an area: all of theirs that are not there yet. A connection is
 * in the areas of both its ends, whether or not the other end is there: then it leads to somebody without a name.
 * Gives a function to ask for one area after the other; `''` is one that is still empty.
 */
export function linksInto(doc: Y.Doc, ids: string[]): (area: string) => Link[] {
  const all = linksOfAll(doc, ids).map((l) => ({ l, in: areasOfName(l.t) }))
  return (area) => all.filter((x) => !x.in.includes(area)).map((x) => x.l)
}
const linksOfAll = (doc: Y.Doc, ids: string[]) => {
  const these = new Set(ids)
  return ids.length === 1 ? linksOf(doc, ids[0], true) : liveLinks(doc, true).filter((l) => these.has(l.from) || these.has(l.to))
}
/**
 * The connections that leave an area with these: where the other end is there, the connection stays, with
 * everything that is said about it. What is nowhere else stays, as does what whoever looks may not take out.
 */
export function linksLeaving(doc: Y.Doc, ids: string[], area: string): Link[] {
  const these = new Set(ids)
  return linksOfAll(doc, ids).filter((l) => [l.from, l.to].every((x) => these.has(x) || !areasOf(getThing(doc, x)).includes(area)) && mayThingLeaveArea(l.t, area))
}
/** Objects out of an area, and their connections as far as they go. None of the objects can leave: it says so. */
export function takeOutWithLinks(doc: Y.Doc, user: string, ids: string[], area: string) {
  const going = new Map<string, YThing>()
  for (const id of ids) {
    const t = getThing(doc, id)
    if (t && mayThingLeaveArea(t, area)) going.set(id, t)
  }
  if (!going.size) throw new NotYours('entry')
  // looked up before anything is written: while writing, every look at the connections goes through all of them
  for (const l of linksLeaving(doc, [...going.keys()], area)) going.set(l.id, l.t)
  doc.transact(() => {
    for (const t of going.values()) takeThingOutOfArea(doc, user, t, area)
  })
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

/** The areas a new connection between two goes to: every area one of its two ends is in. */
export const areasOfEnds = (doc: Y.Doc, from: string, to: string) => [...new Set([from, to].flatMap((id) => areasOf(getThing(doc, id))))]

/** A new connection is in every area one of its two ends is in (and whoever looks may write), unless others were said (`intoAreas`). */
export function addLink(doc: Y.Doc, user: string, from: string, to: string, category: string, dir: Direction = 'both') {
  const areas = saidAreas(doc) ?? areasOfEnds(doc, from, to)
  return intoAreas(doc, areas, () =>
    createThing(doc, user, KIND.link, [
      { key: 'from', value: from },
      { key: 'to', value: to },
      { key: 'category', value: category },
      { key: 'dir', value: dir },
      { key: 'note', value: '', text: true },
    ]),
  )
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
export const nickKey = (l: Link, id: string) => (l.from === id ? 'asFrom' : 'asTo')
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
