import * as Y from 'yjs'
import { mayWrite } from './rights'
import { areaOfEntry, intoArea, isRouted } from './route'
import { checkTakeOut, mayTakeOut, NotYours } from './takeOut'

/*
 * An entry in several areas. It is stored once in each area, because an area is what a server gives out or
 * keeps back as a whole. The copies know each other (`of`), and whoever sees several of them gets them as one
 * entry with several areas: lists show one (`oneOfEach`), a change goes to all of them (`copiesOf`, and for
 * everything that is written into an entry directly `mirrorCopies`), and it is taken out of each area by itself.
 *
 * Somebody who sees only one of them changes only that one. Then they say different things, and whoever sees
 * both gets two entries: that is what there is.
 */

type Entry = Y.Map<unknown>
type Entries = Y.Map<Entry>

/** On a copy: the id of the entry all its copies come from. */
export const OF = 'of'
/** What is an entry's own and says nothing about what it stands for. */
const OWN = new Set(['order', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'history', 'deletedAt', 'deletedBy', OF])
/** What is never carried over to the other copies when it changes on one. */
const STAYS = new Set(['createdAt', 'createdBy', 'history', 'deletedAt', 'deletedBy', OF])

const plain = (v: unknown) => (v instanceof Y.Text ? v.toString() : v instanceof Y.AbstractType ? JSON.stringify(v.toJSON()) : v)
/** The entries that belong together have the same. */
export const groupOf = (id: string, p: Entry) => (p.get(OF) as string | undefined) || id
/** What an entry says, apart from `but`: copies say the same. */
function says(p: Entry, but?: Set<string>) {
  const out: [string, unknown][] = []
  for (const [k, v] of p) if (!OWN.has(k) && !but?.has(k)) out.push([k, plain(v)])
  return JSON.stringify(out.sort((a, b) => (a[0] < b[0] ? -1 : 1)))
}
/** The same for an id alone, which may be of an entry whoever looks does not have. */
const groupOfId = (t: Y.Map<unknown> | undefined, id: string) => ((p) => (p ? groupOf(id, p) : id))(entriesOf(t)?.get(id))
/** Whether two ids mean the same entry, in whatever area: what belongs to an entry names it by the id it had first. */
export const sameEntry = (t: Y.Map<unknown> | undefined, a: string, b: string) => a === b || groupOfId(t, a) === groupOfId(t, b)
/** The entry an id means now: itself, or once it was taken out of its area a copy of it that is there. undefined: none is. */
export function liveEntry(t: Y.Map<unknown> | undefined, id: string): string | undefined {
  const all = entriesOf(t), p = all?.get(id)
  if (p && !p.get('deletedAt')) return id
  const group = groupOfId(t, id)
  for (const [i, q] of all ?? []) if (!q.get('deletedAt') && groupOf(i, q) === group) return i
  return undefined
}
const entriesOf = (t: Y.Map<unknown> | undefined) => t?.get('props') as Entries | undefined
const idOf = (p: Entry) => p._item?.parentSub ?? ''

/** Whether any entry of these is a copy: only then is there anything to bring together. */
export function hasCopies(live: [string, Entry][]) {
  for (const [, p] of live) if (p.get(OF)) return true
  return false
}
/** Of entries that are copies of each other and say the same, only one: the first that was there, as long as it is there. */
export function oneOfEach(live: [string, Entry][]): [string, Entry][] {
  const kept = new Map<string, number>(), out: [string, Entry][] = []
  for (const e of live) {
    const [id, p] = e, group = groupOf(id, p), at = `${group}\n${says(p)}`, known = kept.get(at)
    if (known === undefined) kept.set(at, out.push(e) - 1)
    else if (id === group) out[known] = e
  }
  return out
}

/** An entry with all its copies that say the same, itself included. Empty: there is no such entry. */
export function copiesOf(t: Y.Map<unknown> | undefined, id: string): [string, Entry][] {
  const all = entriesOf(t), p = all?.get(id)
  if (!all || !p) return []
  if (p.get('deletedAt')) return [[id, p]]
  const group = groupOf(id, p), same = says(p), out: [string, Entry][] = []
  for (const [i, q] of all) if (i === id || (!q.get('deletedAt') && groupOf(i, q) === group && says(q) === same)) out.push([i, q])
  return out
}
/** The areas an entry is in, as far as whoever looks has them. */
export function areasOfEntry(t: Y.Map<unknown> | undefined, id: string): string[] {
  const out = new Set<string>()
  for (const [, p] of copiesOf(t, id)) {
    const area = areaOfEntry(p)
    if (area) out.add(area)
  }
  return [...out]
}

/** The areas that have an entry of an object that no other one has: taking the object out of them deletes that entry. */
export function areasWithOwn(t: Y.Map<unknown> | undefined): string[] {
  const at = new Map<string, Set<string>>()
  for (const [id, p] of entriesOf(t) ?? []) {
    const area = !p.get('deletedAt') && areaOfEntry(p), key = `${groupOf(id, p)}\n${says(p)}`
    if (area) at.set(key, (at.get(key) ?? new Set()).add(area))
  }
  return [...new Set([...at.values()].filter((areas) => areas.size === 1).flatMap((areas) => [...areas]))]
}

/**
 * Puts an entry into a further area: a copy of what it says now, without its history. Gives the copy's id.
 * `whole`: it is to take the place of the entry (`moveEntry`), so who made it, when, and its history go along.
 */
export function addEntryToArea(doc: Y.Doc, user: string, t: Y.Map<unknown>, id: string, area: string, newId: (taken: (x: string) => boolean) => string, whole = false): string | undefined {
  const all = entriesOf(t), from = all?.get(id)
  if (!all || !from || from.get('deletedAt')) return undefined
  const there = copiesOf(t, id).find(([, p]) => areaOfEntry(p) === area)
  if (there) return there[0]
  let made: string | undefined
  doc.transact(() => {
    const copy = new Y.Map<unknown>(), now = Date.now()
    made = newId((x) => all.has(x))
    intoArea(doc, area, () => all.set(made!, copy))
    for (const [k, v] of from) if (!STAYS.has(k)) copy.set(k, v instanceof Y.Text ? new Y.Text(v.toString()) : v)
    copy.set(OF, groupOf(id, from))
    if (whole) {
      for (const k of ['createdAt', 'createdBy']) if (from.has(k)) copy.set(k, from.get(k))
      takeHistory(from, copy)
      return
    }
    copy.set('createdAt', now)
    copy.set('createdBy', user)
    copy.set('updatedAt', now)
    copy.set('updatedBy', user)
  })
  return made
}

/** What an entry said before, onto one that stands for it and knows nothing of that. */
function takeHistory(from: Entry, to: Entry) {
  const h = from.get('history')
  if (h instanceof Y.Array && h.length && !to.get('history')) to.set('history', Y.Array.from(h.toArray()))
}
/** Moves an entry into another area. Where it is already, it only leaves its own. */
export function moveEntry(doc: Y.Doc, user: string, t: Y.Map<unknown>, id: string, area: string, newId: (taken: (x: string) => boolean) => string) {
  const from = entriesOf(t)?.get(id)
  if (!from || from.get('deletedAt') || areaOfEntry(from) === area) return
  checkTakeOut(from)
  doc.transact(() => {
    const at = addEntryToArea(doc, user, t, id, area, newId, true), to = at && entriesOf(t)!.get(at)
    if (!to) return
    takeHistory(from, to)
    from.set('deletedAt', Date.now())
    from.set('deletedBy', user)
  })
}

/** Whether whoever looks may take out what of an entry is in this area, were it not the last. */
export function mayTakeOutOf(t: Y.Map<unknown> | undefined, id: string, area: string) {
  return copiesOf(t, id).every(([, p]) => areaOfEntry(p) !== area || mayTakeOut(p))
}
/** Whether an entry can leave this area: it stays in another one, and whoever looks may take it out here. */
export function mayLeaveArea(t: Y.Map<unknown> | undefined, id: string, area: string) {
  const copies = copiesOf(t, id), here = copies.filter(([, p]) => areaOfEntry(p) === area)
  return here.length > 0 && here.length < copies.length && here.every(([, p]) => mayTakeOut(p))
}
/** Takes an entry out of one of its areas. In its last one it stays: that would be deleting it. */
export function takeEntryOutOfArea(doc: Y.Doc, user: string, t: Y.Map<unknown>, id: string, area: string) {
  const copies = copiesOf(t, id), here = copies.filter(([, p]) => areaOfEntry(p) === area)
  if (!here.length || here.length === copies.length) return
  for (const [, p] of here) checkTakeOut(p)
  doc.transact(() => {
    for (const [, p] of here) {
      p.set('deletedAt', Date.now())
      p.set('deletedBy', user)
    }
  })
}

/** The copies whoever looks may change, and those they may take out. Nothing of it is theirs: says so. */
export function copiesToChange(t: Y.Map<unknown>, id: string): [string, Entry][] {
  const doc = t.doc
  return copiesOf(t, id).filter(([, p]) => {
    const area = doc && areaOfEntry(p)
    return !area || mayWrite(doc, area)
  })
}
export function copiesToTakeOut(t: Y.Map<unknown>, id: string): [string, Entry][] {
  const copies = copiesOf(t, id), mine = copies.filter(([, p]) => mayTakeOut(p))
  if (copies.length && !mine.length) throw new NotYours('entry')
  return mine
}

type Delta = { insert?: unknown; delete?: number; retain?: number }[]
/** A text after the same typing; undefined: it does not fit there. */
function typedInto(text: string, delta: Delta): string | undefined {
  let out = '', at = 0
  for (const d of delta) {
    if (d.retain) {
      out += text.slice(at, at + d.retain)
      at += d.retain
    } else if (d.delete) at += d.delete
    else if (typeof d.insert === 'string') out += d.insert
    else return undefined
  }
  return at > text.length ? undefined : out + text.slice(at)
}
const isNew = (p: Entry, tr: Y.Transaction) => p._item!.id.clock >= (tr.beforeState.get(p._item!.id.client) ?? 0)

/**
 * What is written into an entry without the functions above (a source, a detail, a letter typed into a text)
 * reaches its copies here: after every change made on this device, what changed is set on the copies that said
 * the same before. Changes that arrive from others are theirs, with what they could see.
 */
export function mirrorCopies(doc: Y.Doc) {
  if (mirrored.has(doc)) return
  mirrored.add(doc)
  doc.on('afterTransaction', (tr: Y.Transaction) => {
    if (!tr.local || !isRouted(doc)) return
    // what changed in which entry: its own keys, and what was typed into the text that is its value
    const touched = new Map<Entry, { keys: Set<string>; typed?: Delta }>()
    for (const [type, keys] of tr.changed) {
      const inText = type instanceof Y.Text && type._item?.parentSub === 'value' && !type._item.deleted
      const p = (inText ? type._item!.parent : type) as Entry
      if (!(p instanceof Y.Map) || !p._item || p._item.deleted || !p._item.parentSub) continue
      const all = p._item.parent as Entries
      if (!(all instanceof Y.Map) || all._item?.parentSub !== 'props' || !p.has(OF) && !someCopy(all, idOf(p))) continue
      // made just now: it is a copy itself, or new
      if (isNew(p, tr) || p.get('deletedAt')) continue
      const t = touched.get(p) ?? { keys: new Set<string>() }
      if (inText) t.typed = new Y.YTextEvent(type as Y.Text, tr, new Set()).delta as Delta
      else for (const k of keys) if (typeof k === 'string') t.keys.add(k)
      touched.set(p, t)
    }
    const jobs: (() => void)[] = []
    for (const [p, { keys, typed }] of touched) {
      const all = p._item!.parent as Entries, group = groupOf(idOf(p), p)
      const was = (tr.changed as Map<unknown, unknown>).has(p) ? new Y.YMapEvent(p, tr, keys).keys : new Map<string, { action: string; oldValue: unknown }>(), but = new Set([...keys, ...(typed ? ['value'] : [])]), rest = says(p, but)
      for (const [i, q] of all) {
        if (q === p || q.get('deletedAt') || groupOf(i, q) !== group || isNew(q, tr)) continue
        const area = areaOfEntry(q)
        if ((area && !mayWrite(doc, area)) || says(q, but) !== rest) continue
        // it said the same before: what changed here was there as it was here
        let same = true
        for (const k of keys) {
          const old = was.get(k)
          if (OWN.has(k) || !old || old.oldValue instanceof Y.AbstractType) continue
          if (old.action === 'add' ? q.has(k) : plain(q.get(k)) !== plain(old.oldValue)) same = false
        }
        const text = q.get('value')
        if (typed && !(text instanceof Y.Text && typedInto(text.toString(), typed) === String(plain(p.get('value'))))) same = false
        if (!same) continue
        for (const k of keys) {
          if (STAYS.has(k)) continue
          const now = p.get(k)
          if (plain(now) === plain(q.get(k)) && p.has(k) === q.has(k)) continue
          jobs.push(() => (p.has(k) ? q.set(k, now instanceof Y.Text ? new Y.Text(now.toString()) : now) : q.delete(k)))
        }
        if (typed) jobs.push(() => (text as Y.Text).applyDelta(typed))
      }
    }
    if (jobs.length) doc.transact(() => jobs.forEach((job) => job()), tr.origin)
  })
}
/** Whether another entry says it is a copy of this one. */
function someCopy(all: Entries, id: string) {
  for (const q of all.values()) if (q.get(OF) === id) return true
  return false
}
const mirrored = new WeakSet<Y.Doc>()
