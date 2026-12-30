import * as Y from 'yjs'
import { TEXTS } from '../../i18n'
import { FIRST_LOCALE } from '../../i18n/locale'
import { API_KEYS } from '../apiKeys'
import { getRoots } from '../schema'
import { areaMap, viewAs } from './rights'
import { writeAs } from './route'
import { areaRoot, BOOK, inArea, MAIN, MEMBER, membersOf, OBJECTS, ownOf, ownRoot, SHELL } from './scope'

/*
 * An address book from before there were areas (1.x) becomes one with areas, once: everything it holds moves
 * into one area, `main`, which belongs to whoever set the address book up. The ids stay, and so does every
 * value. What was deleted for good does not come along (the old one is kept as it is, beside).
 *
 * It can't be done in place: an object and what was entered about it were written in one go, so nobody could
 * be given the one without the other. Everything is written anew: the objects as shells, and each entry in the
 * area, under the name of whoever made it (what somebody entered themselves they may take out again).
 *
 * Every server that keeps the whole address book does this by itself, with what it has (the cloud, and every
 * archive: none of them is above the others). So the same data has to come out as the very same pieces
 * wherever it is moved, or two servers that meet would have everything twice:
 * - Nothing is made up while moving: no moment of now, no random id.
 * - Everything is read and written in the order of its ids and keys, never as it happens to lie.
 * - It is written in pieces (`piece`): the shells of a few objects, what else stands at them, the entries one
 *   person made in them, each root. The client id of a piece is made of what the piece holds. The same piece
 *   on two servers is the same changes, and Yjs keeps them once.
 * - Two servers that were not at the same state have some pieces that differ, under ids that differ. Both
 *   are valid changes, and what they say about the same place is settled as always: the higher client id
 *   stays. The id begins with the newest moment said in the piece, so what was changed last stays, and what
 *   only one of them had is there. Nothing is ever written twice into a list.
 * - What differs between two servers was changed not long ago. So the objects that were changed last
 *   (`ALONE` of them) each have pieces of their own, and of such an object the server that changed it last
 *   keeps its state. All others share their pieces with a few more (`GROUPS`), as there is an id for every
 *   piece on every device for good.
 * - `MOVE` is part of every id. Whoever changes anything about what is written here counts it up:
 *   `tests/model/areas-move.test.ts` knows what comes out and fails otherwise.
 *
 * A document in memory takes about twenty times what it holds, and a server has little: the old one is read
 * into plain values and thrown away before the new one is built.
 */

/** Counted up with every change to what is written for the same address book. */
const MOVE = 1
/** The roots of 1.x and where each goes. */
const OLD = { things: 'things', meta: 'meta', core: 'coreMembers', labels: 'labels', words: 'words', inbox: 'inbox', keys: API_KEYS } as const
const ROOTS = Object.values(OLD) as string[]
/** So much is written at once: a server can't store a change of any size in one. */
const AT_ONCE = 200
/** So many objects, those that were changed last, are written each by itself. */
const ALONE = 256
/** Into so many groups the others are split, by their id. */
const GROUPS = 256
/** What stands at an object and never changes: written with it. */
const FIRM = ['kind', 'createdAt', 'createdBy']
/** The keys that say when something was done. */
const MOMENTS = new Set(['createdAt', 'updatedAt', 'deletedAt', 'addedAt', 'at'])
/**
 * The id of a piece: 27 bits for the second of the newest moment said in it, counted from `SINCE` (what is older is
 * all alike, and the same on every server anyway), then 26 bits made of what it holds. `LEAST`: so that every id
 * is above those a device makes up for itself (32 bits).
 */
const SINCE = Date.UTC(2026, 0, 1), LEAST = 64, NEWEST = 2 ** 27 - 1 - LEAST, HELD = 2 ** 26
/**
 * Who set up the address book this app was made for, if no server knows a super admin: the person with this
 * e-mail address. Only what `mailMark` makes of it stands here.
 */
const FIRST_OWNER = 8596230698825875

class Kept {
  kind: 'map' | 'array' | 'text'
  value: Map<string, unknown> | unknown[]
  constructor(kind: 'map' | 'array' | 'text', value: Map<string, unknown> | unknown[]) {
    this.kind = kind
    this.value = value
  }
}

const byKey = (a: [string, unknown], b: [string, unknown]) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)
/** A plain value with its keys in order. */
function ordered(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(ordered)
  // only what is plain: a shared type that stands in a text stays what it is
  if (!v || typeof v !== 'object' || Object.getPrototypeOf(v) !== Object.prototype) return v
  return Object.fromEntries(Object.entries(v).sort(byKey).map(([k, x]) => [k, ordered(x)]))
}
/** What a shared type holds, as plain values, in the order of the keys: a map lies as its changes came in, which differs from server to server. */
function keep(v: unknown): unknown {
  if (v instanceof Y.Map) return new Kept('map', new Map([...v].map(([k, x]) => [k, keep(x)] as [string, unknown]).sort(byKey)))
  // how a passage looks is written one mark after the other: in the order of their names
  if (v instanceof Y.Text) return new Kept('text', ordered(v.toDelta()) as unknown[])
  if (v instanceof Y.Array) return new Kept('array', v.toArray().map(keep))
  return v
}
/** A shared type again, not in a document yet. */
function again(v: unknown): unknown {
  if (!(v instanceof Kept)) return v
  if (v.kind === 'map') return new Y.Map([...(v.value as Map<string, unknown>)].map(([k, x]) => [k, again(x)] as [string, unknown]))
  if (v.kind === 'array') return Y.Array.from((v.value as unknown[]).map(again) as never[])
  const text = new Y.Text()
  text.applyDelta(v.value as unknown[])
  return text
}
const entries = (v: unknown): [string, unknown][] => (v instanceof Kept && v.kind === 'map' ? [...(v.value as Map<string, unknown>)] : [])
const field = (v: unknown, key: string) => (v instanceof Kept && v.kind === 'map' ? (v.value as Map<string, unknown>).get(key) : undefined)

/** Two numbers of 32 bits out of a text (cyrb53). */
function hash(text: string, seed = 0): [number, number] {
  let a = 0xdeadbeef ^ seed, b = 0x41c6ce57 ^ seed
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return [a >>> 0, b >>> 0]
}
/** What stands for an e-mail address where the address itself is not to stand. */
export function mailMark(mail: string): number {
  const [a, b] = hash(`mail:${mail.trim().toLowerCase()}`)
  return (b & 0x1fffff) * 2 ** 32 + a
}

/**
 * A value as one text that is the same wherever the value is the same, and no other value's. `seen.at`: the
 * newest moment said in it.
 */
function told(v: unknown, seen: { at: number }, key = ''): string {
  if (v instanceof Kept) {
    if (v.kind === 'map') return `M{${(v.value as Map<string, unknown>).size ? [...(v.value as Map<string, unknown>)].map(([k, x]) => `${JSON.stringify(k)}:${told(x, seen, k)}`).join(',') : ''}}`
    return `${v.kind === 'text' ? 'T' : 'A'}${told(v.value, seen)}`
  }
  if (Array.isArray(v)) return `[${v.map((x) => told(x, seen)).join(',')}]`
  if (v instanceof Uint8Array) return `B[${v.join(',')}]`
  if (v && typeof v === 'object') return `{${Object.entries(v).sort(byKey).map(([k, x]) => `${JSON.stringify(k)}:${told(x, seen, k)}`).join(',')}}`
  if (typeof v === 'number') {
    if (MOMENTS.has(key) && v > seen.at) seen.at = v
    return `n${v}`
  }
  return typeof v === 'string' ? JSON.stringify(v) : `${typeof v}:${String(v)}`
}

/** A moment as what an id begins with. */
const seconds = (at: number) => Math.floor((at - SINCE) / 1000)

/** Whether a document is one of 1.x: it has what was entered, and nothing of the areas. */
export function isBeforeAreas(doc: Y.Doc): boolean {
  if (doc.share.has(OBJECTS) || doc.share.has(BOOK) || [...doc.share.keys()].some((name) => name.startsWith('area/'))) return false
  return ROOTS.some((name) => doc.share.has(name) && doc.getMap(name).size > 0)
}

/**
 * The same address book with areas. `moderators`: who the area belongs to (the super admins, as the server
 * knows them); if nobody is said, whoever has the e-mail address of `owner` (a `mailMark`). `take` gets it in
 * pieces, as they are written. The old document is destroyed: it is of no use any more.
 */
export function toAreas(old: Y.Doc, moderators: string[] = [], take?: (update: Uint8Array) => void, owner = FIRST_OWNER): Y.Doc {
  const was = Object.fromEntries(ROOTS.map((name) => [name, keep(old.getMap(name))])) as Record<string, unknown>
  old.destroy()

  // who somebody was that is named as having entered something: an id, or a name from before there were ids
  const things = was[OLD.things], users = field(was[OLD.meta], 'users')
  const who = (by: unknown): string | undefined => {
    if (typeof by !== 'string' || !by) return undefined
    const first = field(things, by) ? by : field(users, by)
    if (typeof first !== 'string' || !field(things, first)) return undefined
    let id = first
    for (let i = 0; i < 10; i++) {
      const next = field(field(things, id), 'mergedInto')
      if (typeof next !== 'string' || !field(things, next)) break
      id = next
    }
    return id
  }
  const gone = (v: unknown) => field(v, 'deletedAt') !== undefined
  /** Whose card has the e-mail address. */
  const ownerOf = () => {
    const found = new Set<string>()
    for (const [id, t] of entries(things)) {
      if (gone(t) || field(t, 'mergedInto') !== undefined) continue
      for (const [, p] of entries(field(t, 'props'))) {
        const value = field(p, 'value')
        if (field(p, 'key') === 'email' && !gone(p) && typeof value === 'string' && mailMark(value) === owner) found.add(who(id) ?? id)
      }
    }
    return [...found]
  }

  const doc = new Y.Doc(), r = getRoots(doc)
  if (take) doc.on('update', take)
  const given = new Set<number>()
  /**
   * What is written into `scope` from here on is one piece. `holds`: all that decides what is written; of
   * that its id is made. `rank`: what stays where two pieces say something else about the same place; left
   * out, the newest moment said in the piece.
   */
  const piece = (scope: string, by: string | undefined, holds: unknown[], rank?: number): number => {
    const seen = { at: 0 }, text = told([MOVE, scope, by ?? '', ...holds], seen)
    const first = Math.min(NEWEST, Math.max(0, rank ?? seconds(seen.at))) + LEAST
    let id = 0
    // two pieces of one address book with the same id: the later one gets the next
    for (let seed = 0; !id || given.has(id); seed++) id = first * HELD + (hash(text, seed)[0] >>> 6)
    given.add(id)
    viewAs(doc, by ? { user: by, admin: true } : undefined)
    writeAs(doc, scope, id, by)
    return id
  }
  const each = <T>(list: T[], f: (x: T) => void) => {
    for (let i = 0; i < list.length; i += AT_ONCE) doc.transact(() => list.slice(i, i + AT_ONCE).forEach(f))
  }
  const fill = (to: Y.Map<unknown>, from: [string, unknown][]) => each(from, ([k, v]) => to.set(k, again(v)))

  // who is in the area comes first: every server has to know it before it takes what is in it
  const mine = [...new Set(moderators.length ? moderators : ownerOf())].sort()
  // made when the first of all was entered
  const at = entries(things).reduce((least, [, t]) => {
    const made = field(t, 'createdAt')
    return typeof made === 'number' && (!least || made < least) ? made : least
  }, 0)
  const names = Object.entries(TEXTS['areas.own']).filter((x): x is [string, string] => typeof x[1] === 'string').sort(byKey)
  const name = names.find(([lang]) => lang === FIRST_LOCALE)?.[1] ?? '', more = Object.fromEntries(names.filter(([lang]) => lang !== FIRST_LOCALE))
  piece(membersOf(MAIN), undefined, ['area', mine, at, name, more])
  doc.transact(() => {
    const area = areaMap(doc, MAIN)
    for (const person of mine) area.set(MEMBER + person, 'moderate')
    area.set('at', at)
    area.set('name', name)
    if (name) area.set('lang', FIRST_LOCALE)
    if (name && Object.keys(more).length) area.set('names', more)
  })
  const version = field(was[OLD.meta], 'schemaVersion')
  if (version !== undefined) {
    // the higher one stays: what was brought up to it is not done again
    piece(SHELL, undefined, ['book', version], typeof version === 'number' ? version : 0)
    r.book.set('schemaVersion', version)
  }

  // when each object was changed last, and which of them stand alone
  const changed = new Map<string, number>()
  for (const [id, t] of entries(things)) {
    const seen = { at: 0 }
    told(t, seen)
    changed.set(id, seen.at)
  }
  const alone = new Set(
    entries(things)
      .map(([id]) => id)
      .filter((id) => changed.get(id)! > 0)
      .sort((a, b) => changed.get(b)! - changed.get(a)! || (a < b ? -1 : 1))
      .slice(0, ALONE),
  )
  const units = new Map<string, [string, unknown][]>()
  for (const x of entries(things)) {
    const unit = alone.has(x[0]) ? `one ${x[0]}` : `group ${String(hash(x[0])[0] % GROUPS).padStart(3, '0')}`
    units.set(unit, [...(units.get(unit) ?? []), x])
  }
  for (const [unit, list] of [...units].sort(byKey)) {
    // the shells. Of two that differ the one with what was changed last stays, with all that is in it
    const last = Math.max(...list.map(([id]) => changed.get(id)!))
    const shells = piece(SHELL, undefined, ['shells', unit, list.map(([id, t]) => [id, ...FIRM.map((k) => field(t, k))])], seconds(last))
    const props = new Map<string, Y.Map<unknown>>()
    each(list, ([id, t]) => {
      const shell = new Y.Map<unknown>(), into = new Y.Map<unknown>()
      r.things.set(id, shell as never)
      for (const k of FIRM) if (field(t, k) !== undefined) shell.set(k, again(field(t, k)))
      shell.set('props', into)
      props.set(id, into)
    })
    // what else stands at them, and changes
    const rest = list.flatMap(([id, t]) => entries(t).filter(([k]) => k !== 'props' && !FIRM.includes(k)).map(([k, v]) => [id, k, v] as const))
    if (rest.length) {
      piece(SHELL, undefined, ['rest', unit, shells, rest])
      each(rest, ([id, k, v]) => (r.things.get(id) as unknown as Y.Map<unknown>).set(k, again(v)))
    }
    // what is in them, each under whoever made it
    const made = new Map<string, (readonly [string, string, unknown])[]>()
    for (const [id, t] of list) {
      for (const [key, entry] of entries(field(t, 'props'))) {
        const by = who(field(entry, 'createdBy')) ?? ''
        made.set(by, [...(made.get(by) ?? []), [id, key, entry]])
      }
    }
    for (const [by, of] of [...made].sort(byKey)) {
      piece(MAIN, by || undefined, ['entries', unit, shells, of])
      each(of, ([id, key, entry]) => props.get(id)!.set(key, again(entry)))
    }
  }

  for (const [name, root] of [['meta', OLD.meta], ['core', OLD.core], ['labels', OLD.labels], ['words', OLD.words], ['inbox', OLD.inbox]] as const) {
    const all = entries(was[root]).filter(([k]) => name !== 'meta' || k !== 'schemaVersion')
    if (!all.length) continue
    piece(MAIN, undefined, ['root', name, all])
    fill(doc.getMap(inArea(MAIN, name)), all)
  }
  // every key to the account it acts as: nobody else gets it any more
  const keys = new Map<string, [string, unknown][]>()
  for (const [id, key] of entries(was[OLD.keys])) {
    const person = who(field(key, 'actsAs')) ?? who(field(key, 'createdBy'))
    if (person) keys.set(person, [...(keys.get(person) ?? []), [id, key]])
  }
  for (const [person, all] of [...keys].sort(byKey)) {
    piece(ownOf(person), undefined, ['keys', person, all])
    fill(doc.getMap(ownRoot(person, API_KEYS)), all)
  }
  viewAs(doc, undefined)
  if (take) doc.off('update', take)
  return doc
}

/** Whether there is a first area: an address book with areas always has one. */
export const hasFirstArea = (doc: Y.Doc) => doc.share.has(areaRoot(MAIN)) && doc.getMap(areaRoot(MAIN)).size > 0
