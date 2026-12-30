import * as encoding from 'lib0/encoding'
import * as Y from 'yjs'
import { areaRoot, atLeast, BOOK, certOf, CLIENTS, isRight, MAIN, MEMBER, OBJECTS, ownerOf, parseScope, scopeOfRoot, SHELL, UNKNOWN, type Right } from '../model/areas/scope'
import { isType } from '../model/schema'
import type { Sql } from './ports'

/*
 * What of a change belongs to which scope (src/model/areas/scope.ts), and whether whoever sent it may do
 * that. All of it without building the address book: a change says for each of its pieces which client
 * wrote it and what it hangs on, and a client says first which scope it writes.
 *
 * What is kept for that, beside the changes themselves:
 * - `known_clients`: client → scope, and whose account it came in with
 * - `kept`: the places that matter: the shell of an object (`thing`), what it is (`kind`), its `props`, each
 *   entry in them (`entry`), and the marks that take something out: `gone` on an entry (its `deletedAt`),
 *   `out` on an object (its `deletedAt` and `mergedInto`). `up` is what each hangs on.
 * - `gone`: what is deleted, so that the same deletion a second time is nothing new
 * - who is in which area: a small document of its own, made of all changes of the scopes `<area>!`.
 *
 * The rules, for whoever is only an account (a `Sender`); a server that is trusted may everything:
 * 1. A client is new: the first it writes is its scope and whose device it is, which is the sender (the
 *    super admin's servers pass on what others wrote). Only that person goes on writing under it.
 * 2. A piece hangs on a root: one of its scope. On another piece: one of the same scope; an entry on the
 *    `props` of a shell. Nothing of the shells hangs on `props`.
 * 3. A piece stands after another one (it takes its place): the same scope, never what a client wrote first.
 * 4. Deleting: what the sender may write, never what a client wrote first.
 * 5. Taking out (a mark, or deleting an entry): whoever moderates the area, and whoever made the entry.
 *    Putting another entry in its place: only who moderates. An object as a whole: who may take out every
 *    entry it has, also those in areas they do not see.
 * 6. The shell of an object and its `props` are never deleted or replaced, but by the super admin. What it is
 *    (`kind`) can be changed by whoever may write in one of the areas it has an entry in, and by whoever made
 *    it: from one of the `TYPES` into another one, never into nothing. Somebody who is in one of the sender's
 *    areas stays a person. The shells that are stored say what it is, with the change and without it, so it does
 *    not matter in which way it is written.
 * 7. A client's changes come in order. What comes after something that was refused is refused, too: the
 *    device has to load anew (it keeps what the server did not take).
 * A scope in which anything is against the rules is left out as a whole; the others are taken. What the
 * server has already is left out before, so the same again is never an offence: every device sends all it
 * knows as deleted each time it connects.
 */

/** Whoever is signed in with an account. */
export type Sender = { person: string; admin: boolean }

type Kind = 'thing' | 'kind' | 'props' | 'entry' | 'gone' | 'out'
type Id = { client: number; clock: number }
type Kept = { kind: Kind; up?: Id }
/** The places among what a change brings, and what was asked of the database for it. */
type Fresh = Map<string, Kept> & { came: (id: Id) => boolean; asked: Map<string, Kept | undefined> }
/** Whether a change itself holds what stands at an ID. */
function cameWith(structs: { id: Id; length: number }[]): (id: Id) => boolean {
  const ranges = new Map<number, [number, number][]>()
  for (const s of structs) {
    const of = ranges.get(s.id.client) ?? ranges.set(s.id.client, []).get(s.id.client)!, last = of[of.length - 1]
    if (last && last[1] === s.id.clock) last[1] += s.length
    else of.push([s.id.clock, s.id.clock + s.length])
  }
  for (const of of ranges.values()) of.sort((a, b) => a[0] - b[0])
  return ({ client, clock }) => {
    const of = ranges.get(client)
    if (!of) return false
    let lo = 0, hi = of.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (clock < of[mid][0]) hi = mid - 1
      else if (clock >= of[mid][1]) lo = mid + 1
      else return true
    }
    return false
  }
}
type Range = { clock: number; len: number }
export type Part = { scope: string; update: Uint8Array }
export type Sorted = { parts: Part[]; /** scopes that were against the rules */ refused: string[] }

const key = (id: Id) => `${id.client}:${id.clock}`
/** What a piece hangs on, as a change says it: the name of a root, another piece, or nothing (then it stands beside one). */
const parentOf = (s: Y.Item) => s.parent as unknown as string | Id | null

/** A delete set as an update writes it. */
function writeDs(clients: Map<number, Range[]>) {
  const e = encoding.createEncoder()
  encoding.writeVarUint(e, clients.size)
  for (const [client, ranges] of clients) {
    encoding.writeVarUint(e, client)
    encoding.writeVarUint(e, ranges.length)
    for (const r of ranges) {
      encoding.writeVarUint(e, r.clock)
      encoding.writeVarUint(e, r.len)
    }
  }
  return encoding.toUint8Array(e)
}
const dsOf = (update: Uint8Array) => Y.decodeUpdate(update).ds.clients as Map<number, Range[]>

/** Only what the chosen clients wrote, and only the deletions of what they wrote (or those given). */
export function only(update: Uint8Array, keep: (client: number) => boolean, deleted?: Map<number, Range[]>): Uint8Array {
  const { to } = Y.parseUpdateMeta(update), others = new Map<number, number>()
  for (const [client, clock] of to) if (!keep(client)) others.set(client, clock)
  // as if the others were known already: their pieces are left out. The deletions all stay, they are cut next.
  const rest = others.size ? Y.diffUpdate(update, Y.encodeStateVector(others)) : update
  const ds = dsOf(rest), all = writeDs(ds), kept = new Map([...(deleted ?? ds)].filter(([client, ranges]) => keep(client) && ranges.length))
  if (!deleted && kept.size === ds.size) return rest
  const e = encoding.createEncoder()
  // an update is its pieces and then the deletions, which are as long as written anew
  encoding.writeUint8Array(e, rest.subarray(0, rest.byteLength - all.byteLength))
  encoding.writeUint8Array(e, writeDs(kept))
  return encoding.toUint8Array(e)
}
/** Whether an update holds nothing. */
export const isEmpty = (update: Uint8Array) => update.byteLength <= 2 && update.every((b) => b === 0)

const ORDER = (scope: string) => (scope.endsWith('!') ? 0 : scope === SHELL ? 1 : scope.startsWith('@') ? 3 : 2)

export class Scopes {
  private sql: Sql
  private clients = new Map<number, { scope: string; person?: string }>()
  /** who is in which area */
  private members = new Y.Doc()

  /** up to where the changes of a client are stored, without a gap */
  private has: (client: number) => number

  /** the changes of the shells that are stored */
  private shells: () => Iterable<Uint8Array>

  /** `stored`: the changes of the scopes `<area>!` that are kept already. */
  constructor(sql: Sql, has: (client: number) => number, stored: Iterable<Uint8Array> = [], shells: () => Iterable<Uint8Array> = () => []) {
    this.sql = sql
    this.has = has
    this.shells = shells
    sql.exec('CREATE TABLE IF NOT EXISTS gone (client INTEGER NOT NULL, clock INTEGER NOT NULL, len INTEGER NOT NULL, PRIMARY KEY (client, clock))')
    sql.exec('CREATE TABLE IF NOT EXISTS known_clients (client INTEGER PRIMARY KEY, scope TEXT NOT NULL, person TEXT)')
    sql.exec('CREATE TABLE IF NOT EXISTS kept (client INTEGER NOT NULL, clock INTEGER NOT NULL, kind TEXT NOT NULL, up_client INTEGER, up_clock INTEGER, PRIMARY KEY (client, clock))')
    sql.exec('CREATE INDEX IF NOT EXISTS kept_up ON kept (up_client, up_clock)')
    for (const r of sql.exec<{ client: number; scope: string; person: string | null }>('SELECT client, scope, person FROM known_clients')) this.clients.set(r.client, { scope: r.scope, ...(r.person ? { person: r.person } : {}) })
    for (const u of stored) Y.applyUpdate(this.members, u)
  }

  scopeOf = (client: number) => this.clients.get(client)?.scope
  /** client → scope of all that are known */
  get known(): ReadonlyMap<number, { scope: string; person?: string }> {
    return this.clients
  }

  // ---------------------------------------------------------------- who may what

  rightOf(person: string, area: string): Right | undefined {
    const r = this.members.getMap(areaRoot(area)).get(MEMBER + person)
    return isRight(r) ? r : undefined
  }
  hasMembers(area: string) {
    for (const k of this.members.getMap(areaRoot(area)).keys()) if (k.startsWith(MEMBER)) return true
    return false
  }
  /** The areas somebody has a right in. */
  areasOf(person: string): string[] {
    const out: string[] = []
    for (const name of this.members.share.keys()) if (name.startsWith('area/') && this.rightOf(person, name.slice(5))) out.push(name.slice(5))
    return out
  }
  /** Everybody who is in an area. */
  peopleOf(area: string): string[] {
    return [...this.members.getMap(areaRoot(area)).keys()].filter((k) => k.startsWith(MEMBER)).map((k) => k.slice(MEMBER.length))
  }
  /** The document that says who is in which area: only to be read. */
  get areas(): Y.Doc {
    return this.members
  }

  /** Whether somebody gets what is in a scope. Nobody given: a server that gets everything. */
  mayRead(who: Sender | undefined, scope: string): boolean {
    if (!who) return true
    const s = parseScope(scope)
    if (!s) return false
    if (s.kind === 'shell') return true
    if (s.kind === 'own') return s.person === who.person
    return who.admin || !!this.rightOf(who.person, s.area)
  }
  mayWrite(who: Sender | undefined, scope: string): boolean {
    if (!who) return true
    const s = parseScope(scope)
    if (!s) return false
    if (s.kind === 'shell') return true
    if (s.kind === 'own') return s.person === who.person
    if (who.admin) return true
    const right = this.rightOf(who.person, s.area)
    if (s.kind === 'area') return atLeast(right, 'write')
    if (right === 'moderate') return true
    return this.mayStart(who.person, s.area)
  }
  /** An area nobody is in yet: whoever comes first makes it. Not the first area, and one's own only oneself. */
  mayStart(person: string, area: string): boolean {
    if (this.hasMembers(area) || area === MAIN) return false
    const owner = ownerOf(area)
    return owner === undefined || owner === person
  }
  private moderates = (who: Sender, scope: string) => who.admin || (parseScope(scope)?.kind === 'area' && this.rightOf(who.person, scope) === 'moderate')

  // ---------------------------------------------------------------- the places that matter

  private keptAt(id: Id, fresh: Fresh): Kept | undefined {
    const k = key(id), f = fresh.get(k)
    if (f) return f
    // what came with this change is either placed by now or has no place: the database can't know it
    if (fresh.came(id)) return undefined
    if (fresh.asked.has(k)) return fresh.asked.get(k)
    const found = this.stored(id)
    fresh.asked.set(k, found)
    return found
  }
  private stored(id: Id): Kept | undefined {
    const r = this.sql.exec<{ kind: string; up_client: number | null; up_clock: number | null }>('SELECT kind, up_client, up_clock FROM kept WHERE client = ? AND clock = ?', id.client, id.clock).toArray()[0]
    return r ? { kind: r.kind as Kind, ...(r.up_client === null ? {} : { up: { client: r.up_client, clock: r.up_clock! } }) } : undefined
  }
  private keptIn(client: number, r: Range, fresh: Fresh): [Id, Kept][] {
    const out: [Id, Kept][] = []
    for (const row of this.sql.exec<{ clock: number; kind: string; up_client: number | null; up_clock: number | null }>('SELECT clock, kind, up_client, up_clock FROM kept WHERE client = ? AND clock >= ? AND clock < ?', client, r.clock, r.clock + r.len))
      out.push([{ client, clock: row.clock }, { kind: row.kind as Kind, ...(row.up_client === null ? {} : { up: { client: row.up_client, clock: row.up_clock! } }) }])
    for (const [k, v] of fresh) {
      const [c, clock] = k.split(':').map(Number)
      if (c === client && clock >= r.clock && clock < r.clock + r.len) out.push([{ client: c, clock }, v])
    }
    return out
  }
  /** What hangs on a place. */
  private below(up: Id, kind: Kind, fresh: Fresh): Id[] {
    const out = this.sql.exec<{ client: number; clock: number }>('SELECT client, clock FROM kept WHERE up_client = ? AND up_clock = ? AND kind = ?', up.client, up.clock, kind).toArray().map(({ client, clock }) => ({ client, clock }))
    for (const [k, v] of fresh) {
      if (v.kind !== kind || !v.up || v.up.client !== up.client || v.up.clock !== up.clock) continue
      const [client, clock] = k.split(':').map(Number)
      out.push({ client, clock })
    }
    return out
  }

  /** What of a deletion is not known yet. */
  private news(client: number, r: Range): Range[] {
    const end = r.clock + r.len, out: Range[] = []
    let at = r.clock
    for (const row of this.sql.exec<{ clock: number; len: number }>('SELECT clock, len FROM gone WHERE client = ? AND clock < ? AND clock + len > ? ORDER BY clock', client, end, at)) {
      if (row.clock > at) out.push({ clock: at, len: row.clock - at })
      at = Math.max(at, row.clock + row.len)
    }
    if (at < end) out.push({ clock: at, len: end - at })
    return out
  }
  private isGone = (id: Id) => this.sql.exec('SELECT 1 FROM gone WHERE client = ? AND clock <= ? AND clock + len > ? LIMIT 1', id.client, id.clock, id.clock).toArray().length > 0

  // ---------------------------------------------------------------- sorting a change

  /**
   * A change by scope. What whoever sent it may not do is left out and named. What was taken is known from
   * then on: call it only for changes that are stored right after.
   */
  sort(update: Uint8Array, who?: Sender): Sorted {
    const bad = new Set<string>()
    let late: number[] = []
    if (who) {
      // only what is new counts
      const { from, to } = Y.parseUpdateMeta(update), had = new Map<number, number>()
      for (const client of to.keys()) if (this.has(client)) had.set(client, this.has(client))
      if (had.size) update = Y.diffUpdate(update, Y.encodeStateVector(had))
      late = [...from].filter(([client, clock]) => clock > this.has(client)).map(([client]) => client)
    }
    const { structs, ds } = Y.decodeUpdate(update) as { structs: (Y.Item | Y.GC | Y.Skip)[]; ds: { clients: Map<number, Range[]> } }
    const items = structs.filter((s): s is Y.Item => s instanceof Y.Item)
    const deleted = new Map<number, Range[]>()
    for (const [client, ranges] of ds.clients) {
      const news = ranges.flatMap((r) => this.news(client, r))
      if (news.length) deleted.set(client, news)
    }
    // which scope a client writes that was not known before
    const born = new Map<number, { scope: string; person?: string }>()
    for (const s of items) {
      const { client, clock } = s.id, cert = clock === 0 && parentOf(s) === CLIENTS && s.parentSub === String(client) && !this.clients.has(client) ? certOf((s.content as { arr?: unknown[] }).arr?.[0]) : undefined
      if (cert) born.set(client, cert)
    }
    const of = (client: number) => this.clients.get(client) ?? born.get(client)
    const scopeOf = (client: number) => of(client)?.scope ?? UNKNOWN
    const personOf = (client: number) => of(client)?.person
    for (const client of late) bad.add(scopeOf(client))

    // the places that matter among what is new, from the shells down
    const fresh: Fresh = Object.assign(new Map<string, Kept>(), { came: cameWith(items), asked: new Map<string, Kept | undefined>() })
    const place = (s: Y.Item): Kept | undefined => {
      const scope = scopeOf(s.id.client), parent = parentOf(s)
      if (parent === OBJECTS) return scope === SHELL ? { kind: 'thing' } : undefined
      const beside = s.origin ?? s.rightOrigin
      if (beside) {
        // it takes the place of what it stands beside: the same kind of place
        const b = this.keptAt(beside, fresh)
        return b && { kind: b.kind, ...(b.up ? { up: b.up } : {}) }
      }
      if (!parent || typeof parent === 'string') return undefined
      const up = parent, on = this.keptAt(up, fresh)
      if (on?.kind === 'thing') return s.parentSub === 'props' ? { kind: 'props', up } : s.parentSub === 'kind' ? { kind: 'kind', up } : s.parentSub === 'deletedAt' || s.parentSub === 'mergedInto' ? { kind: 'out', up } : undefined
      if (on?.kind === 'props') return { kind: 'entry', up }
      if (on?.kind === 'entry') return s.parentSub === 'deletedAt' ? { kind: 'gone', up } : undefined
      return undefined
    }
    // three times: an object, its props and an entry in them can come in one change, in any order
    let open = items
    for (let round = 0; round < 3 && open.length; round++) {
      const still: Y.Item[] = []
      for (const s of open) {
        const k = place(s)
        if (k) for (let i = 0; i < s.length; i++) fresh.set(key({ client: s.id.client, clock: s.id.clock + i }), k)
        else still.push(s)
      }
      if (still.length === open.length) break
      open = still
    }

    const scopes = new Set<string>()
    for (const s of structs) if (!(s instanceof Y.Skip)) scopes.add(scopeOf(s.id.client))
    for (const client of deleted.keys()) scopes.add(scopeOf(client))
    // from a server that is trusted, what can't be placed is kept, and goes only to others that are trusted
    if (who) this.check(who, items, deleted, { scopeOf, personOf, fresh, bad, shells: () => only(update, (client) => scopeOf(client) === SHELL, deleted) })

    const parts: Part[] = []
    for (const scope of [...scopes].sort((a, b) => ORDER(a) - ORDER(b))) {
      if (bad.has(scope) || (who && scope === UNKNOWN)) continue
      const part = only(update, (client) => scopeOf(client) === scope, deleted)
      if (isEmpty(part)) continue
      parts.push({ scope, update: part })
      for (const [client, cert] of born) {
        if (cert.scope !== scope) continue
        this.clients.set(client, cert)
        this.sql.exec('INSERT OR IGNORE INTO known_clients (client, scope, person) VALUES (?, ?, ?)', client, scope, cert.person ?? null)
      }
      for (const [client, ranges] of deleted) if (scopeOf(client) === scope) for (const r of ranges) this.sql.exec('INSERT OR IGNORE INTO gone (client, clock, len) VALUES (?, ?, ?)', client, r.clock, r.len)
      if (scope.endsWith('!')) Y.applyUpdate(this.members, part)
    }
    for (const [k, v] of fresh) {
      const [client, clock] = k.split(':').map(Number)
      if (!bad.has(scopeOf(client))) this.sql.exec('INSERT OR IGNORE INTO kept (client, clock, kind, up_client, up_clock) VALUES (?, ?, ?, ?, ?)', client, clock, v.kind, v.up?.client ?? null, v.up?.clock ?? null)
    }
    return { parts, refused: [...bad, ...(who && scopes.has(UNKNOWN) && !bad.has(UNKNOWN) ? [UNKNOWN] : [])].sort() }
  }

  private check(who: Sender, items: Y.Item[], deleted: Map<number, Range[]>, c: { scopeOf: (client: number) => string; personOf: (client: number) => string | undefined; fresh: Fresh; bad: Set<string>; shells: () => Uint8Array }) {
    const { scopeOf, personOf, fresh, bad } = c
    /** Objects that were there already, and are to be something else. */
    const retyped = new Map<string, Id>(), retype = (thing: Id) => void (fresh.came(thing) || retyped.set(key(thing), thing))
    /** Whoever moderates the area an entry is in, and whoever made it, may take it out. */
    const mayTakeOut = (entry: Id) => this.moderates(who, scopeOf(entry.client)) || personOf(entry.client) === who.person
    /** An object as a whole: every entry it has. */
    const mayTakeAll = (thing: Id) => who.admin || this.below(thing, 'props', fresh).every((props) => this.below(props, 'entry', fresh).every((entry) => mayTakeOut(entry) || this.isGone(entry)))
    /** Whether a place may be taken away. */
    const mayRemove = (at: Id, k: Kept) => (k.kind === 'entry' ? mayTakeOut(at) : k.kind === 'gone' ? mayTakeOut(k.up!) : k.kind === 'out' ? mayTakeAll(k.up!) : k.kind === 'kind' ? (retype(k.up!), true) : who.admin)
    /** Whether something else may stand in its place. An entry by somebody else could go with it unseen, so only who moderates. */
    const mayReplace = (at: Id, k: Kept) => (k.kind === 'entry' ? this.moderates(who, scopeOf(at.client)) : mayRemove(at, k))

    const writes = new Set<string>()
    for (const s of items) writes.add(scopeOf(s.id.client))
    for (const client of deleted.keys()) writes.add(scopeOf(client))
    // an area may be made and filled in one change: who makes it may write into it right away
    const making = new Set<string>()
    for (const scope of writes) {
      const s = parseScope(scope)
      if (s?.kind === 'members' && !this.hasMembers(s.area) && this.mayWrite(who, scope)) making.add(s.area)
    }
    for (const scope of writes) if (scope === UNKNOWN || !(this.mayWrite(who, scope) || making.has(scope))) bad.add(scope)

    for (const s of items) {
      const { client, clock } = s.id, scope = scopeOf(client)
      if (bad.has(scope)) continue
      const no = () => void bad.add(scope), parent = parentOf(s)
      // rule 1: whose client it is
      if (personOf(client) !== who.person && !who.admin) no()
      if (clock === 0) {
        // what a client writes first is its scope and nothing else
        if (parent !== CLIENTS || s.parentSub !== String(client) || s.length !== 1 || certOf((s.content as { arr?: unknown[] }).arr?.[0])?.scope !== scope || s.origin || s.rightOrigin) no()
        continue
      }
      if (typeof parent === 'string') {
        if (parent === CLIENTS || scopeOfRoot(parent) !== scope || (parent === BOOK && !who.admin)) no()
      } else if (parent) {
        const upScope = scopeOf(parent.client), on = this.keptAt(parent, fresh)
        if (parent.clock === 0) no()
        else if (scope === SHELL ? upScope !== SHELL || on?.kind === 'props' : upScope !== scope && !(parseScope(scope)?.kind === 'area' && upScope === SHELL && on?.kind === 'props')) no()
      }
      for (const beside of [s.origin, s.rightOrigin]) {
        if (!beside) continue
        if (beside.clock === 0 || scopeOf(beside.client) !== scope) no()
        else {
          // it takes the place of what stands there
          const k = this.keptAt(beside, fresh)
          if (k && !mayReplace(beside, k)) no()
        }
      }
      // a mark that takes out, on a place that was empty
      const k = fresh.get(key(s.id))
      if (k?.kind === 'kind') retype(k.up!)
      if (k && !s.origin && !s.rightOrigin && (k.kind === 'gone' || k.kind === 'out') && !mayRemove(s.id, k)) no()
    }
    for (const [client, ranges] of deleted) {
      const scope = scopeOf(client)
      if (bad.has(scope)) continue
      for (const r of ranges) {
        if (r.clock === 0) bad.add(scope)
        else for (const [at, k] of this.keptIn(client, r, fresh)) if (!mayRemove(at, k)) bad.add(scope)
      }
    }
    if (who.admin || !retyped.size || bad.has(SHELL)) return
    /** Whether they have a say in it: an entry in an area they may write in, or they made it. */
    const theirs = (thing: Id) => personOf(thing.client) === who.person || this.below(thing, 'props', fresh).some((props) => this.below(props, 'entry', fresh).some((entry) => parseScope(scopeOf(entry.client))?.kind === 'area' && this.mayWrite(who, scopeOf(entry.client)) && !this.isGone(entry) && !this.below(entry, 'gone', fresh).some((mark) => !this.isGone(mark))))
    const doc = new Y.Doc(), objects = doc.getMap<Y.Map<unknown>>(OBJECTS)
    for (const u of this.shells()) Y.applyUpdate(doc, u)
    /** each by its piece: which object it is, and what it is */
    const kinds = () => {
      const out = new Map<string, { id: string; kind: unknown }>()
      for (const [id, item] of objects._map) if (!item.deleted && retyped.has(key(item.id))) out.set(key(item.id), { id, kind: ((item.content as Y.ContentType).type as Y.Map<unknown>).get('kind') })
      return out
    }
    /** Somebody with an account, as far as the sender can know: they stay a person. */
    const member = (id: string) => id === who.person || this.areasOf(who.person).some((area) => this.rightOf(id, area))
    const before = kinds()
    Y.applyUpdate(doc, c.shells())
    const after = kinds()
    for (const [k, thing] of retyped) {
      const was = before.get(k), is = after.get(k)
      // the same as before: two devices changed it at once, and what lost is taken away
      if (!was || (was.kind !== is?.kind && !(isType(was.kind) && isType(is?.kind) && theirs(thing) && !member(was.id)))) bad.add(SHELL)
    }
    doc.destroy()
  }

  /** Makes known what a document holds that was built here (the first area, an address book that moved). */
  learn(update: Uint8Array) {
    return this.sort(update)
  }
}
