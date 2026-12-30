import * as Y from 'yjs'
import { homeArea, mayWrite, standsFor, viewerOf } from './rights'
import { certOf, CLIENTS, OBJECTS, scopeOfRoot, SHELL } from './scope'

/*
 * Every write lands under the client id of its scope (scope.ts). Yjs takes the id from `doc.clientID` at the
 * moment something is inserted, so the functions that insert are wrapped once, here: for the time of each of
 * them the document has the id that belongs to where the write goes. Nothing else has to think about it, and
 * one transaction may write into several scopes. The document's own id is never written under.
 *
 * Where a write goes is decided by its place alone:
 * - `objects`, an object and what stands directly in it: the shells
 * - a new entry in an object's `props`: the area that was asked for (`intoArea`), else the one worked in
 * - anything inside an entry: the area of the client that made the entry
 * - any other root: by its name (scopeOfRoot)
 * A root nobody knows is an error: such a change would reach no one.
 *
 * Only address books are looked at: a document becomes one when `getRoots` is asked for it, or with the first
 * write into one of these roots. Deleting inserts nothing and needs no id.
 */

type Route = {
  /** scope, and who looks → the client id this document writes it under */
  clients: Map<string, number>
  /** where what is new goes that is not told otherwise, if somebody chose: one area or several; else where they are at home */
  working?: string[]
  /** set while `intoArea` runs */
  into?: string
  /** set while `intoAreas` runs */
  all?: string[]
}
/** Any shared type, whatever is in it. */
type Node = Pick<Y.AbstractType<unknown>, 'doc' | '_item'>
const rootNames = new WeakMap<Node, string>()

/** Makes a document an address book: from now on its writes are routed. */
export function routed(doc: Y.Doc): Readonly<Route> {
  return route(doc)
}
function route(doc: Y.Doc): Route {
  let r = routes.get(doc)
  if (!r) {
    routes.set(doc, (r = { clients: new Map() }))
    for (const f of whenRouted) f(doc)
  }
  return r
}
const whenRouted: ((doc: Y.Doc) => void)[] = []
/** Called once for every document that becomes an address book. */
export const onRouted = (f: (doc: Y.Doc) => void) => void whenRouted.push(f)
export const isRouted = (doc: Y.Doc) => routes.has(doc)

/**
 * The areas what is new goes to, to each of them: those that were chosen, else the first area for who may write
 * there, else their own.
 */
export function workingAreas(doc: Y.Doc): string[] {
  // what was chosen once may be deleted by now, or not theirs to write in any more
  const chosen = [...new Set(routed(doc).working?.map((a) => standsFor(doc, a)))].filter((a) => mayWrite(doc, a))
  return chosen.length ? chosen : [homeArea(doc)]
}
/** The first of them: where a write goes that can only be in one. */
export const workingArea = (doc: Y.Doc) => workingAreas(doc)[0]
export function workIn(doc: Y.Doc, areas: string | string[] | undefined) {
  const all = typeof areas === 'string' ? [areas] : areas
  route(doc).working = all?.length ? [...new Set(all)] : undefined
}
/** What `intoAreas` was told, while it runs. */
export const saidAreas = (doc: Y.Doc) => routed(doc).all
/** What is made new by `f` and is nowhere yet goes to these areas, to each of them. */
export function intoAreas<T>(doc: Y.Doc, areas: string[], f: () => T): T {
  const r = route(doc), before = r.all
  r.all = areas.length ? areas : undefined
  try {
    return f()
  } finally {
    r.all = before
  }
}
/** New entries made by `f` go to this area. */
export function intoArea<T>(doc: Y.Doc, area: string, f: () => T): T {
  const r = route(doc), before = r.into
  r.into = area
  try {
    return f()
  } finally {
    r.into = before
  }
}

/** The scope a client writes: what it said first. */
export const scopeOfClient = (doc: Y.Doc, client: number) => certOf(doc.getMap<unknown>(CLIENTS).get(String(client)))?.scope
/** Whose device a client is; undefined: a server's, or nobody said. */
export const personOfClient = (doc: Y.Doc, client: number) => certOf(doc.getMap<unknown>(CLIENTS).get(String(client)))?.person

function clientFor(doc: Y.Doc, r: Route, scope: string) {
  // somebody else signed in: what they write is theirs
  const who = viewerOf(doc)?.user, at = who ? `${scope}\n${who}` : scope
  let client = r.clients.get(at)
  if (client !== undefined) return client
  const known = doc.getMap<unknown>(CLIENTS)
  do client = crypto.getRandomValues(new Uint32Array(1))[0]
  while (!client || doc.store.clients.has(client) || known.has(String(client)))
  r.clients.set(at, client)
  const own = doc.clientID
  doc.clientID = client
  try {
    // with who it is: what somebody entered themselves they may take out again
    set.call(known, String(client), who ? [scope, who] : scope)
  } finally {
    doc.clientID = own
  }
  return client
}

/**
 * From now on this document writes a scope under the client id that is given, and not under one it made up:
 * for what has to come out the same wherever it is made (move.ts). `who`: whoever looks then (`viewAs`).
 */
export function writeAs(doc: Y.Doc, scope: string, client: number, who?: string) {
  const known = doc.getMap<unknown>(CLIENTS)
  route(doc).clients.set(who ? `${scope}\n${who}` : scope, client)
  if (known.has(String(client))) return
  const own = doc.clientID
  doc.clientID = client
  try {
    set.call(known, String(client), who ? [scope, who] : scope)
  } finally {
    doc.clientID = own
  }
}

function rootOf(type: Node) {
  let name = rootNames.get(type)
  if (name === undefined) rootNames.set(type, (name = Y.findRootTypeKey(type as Y.AbstractType<unknown>)))
  return name
}

/** From where something is up to its root: the types on the way (nearest first), and the root's name. */
function placeOf(type: Node) {
  const path: Node[] = []
  let t = type
  while (t._item) {
    path.push(t)
    t = t._item.parent as Node
  }
  return { path, root: rootOf(t) }
}
/** In `objects`: [object, `props`, entry, …] read from the root. The entry something is in, if it is in one. */
const entryIn = ({ path, root }: ReturnType<typeof placeOf>) => (root === OBJECTS && path.length >= 3 && path[path.length - 2]._item!.parentSub === 'props' ? path[path.length - 3] : undefined)

/** The area of an entry (a child of an object's `props`), or of anything inside one. undefined: not in an entry. */
export function areaOfEntry(type: Node): string | undefined {
  const entry = type.doc && entryIn(placeOf(type))
  return entry ? scopeOfClient(type.doc!, entry._item!.id.client) : undefined
}

function scopeOfWrite(type: Node, r: Route): string {
  const place = placeOf(type), { path, root } = place
  if (root !== OBJECTS) {
    const scope = root === CLIENTS ? undefined : scopeOfRoot(root)
    if (!scope) throw new Error(`A change outside of the areas: ${root}`)
    return scope
  }
  const entry = entryIn(place)
  if (entry) {
    const scope = scopeOfClient(type.doc!, entry._item!.id.client)
    if (!scope) throw new Error('A change in an entry of no area')
    return scope
  }
  // a new entry: the write is on `props` itself
  if (path.length === 2 && path[0]._item!.parentSub === 'props') return r.into ?? workingArea(type.doc!)
  return SHELL
}

/** The client id a write has to be made under; undefined: the document's own, as it is. */
function before(type: Node): number | undefined {
  const doc = type.doc
  if (!doc || plain.has(doc)) return undefined
  // Yjs calls these itself while it takes in what others wrote (an array that arrives inserts its, empty, content)
  if (doc._transaction && !doc._transaction.local) return undefined
  let r = routes.get(doc)
  if (!r) {
    // not an address book yet: it becomes one with the first write into a root of one
    const { root } = placeOf(type)
    if (root !== OBJECTS && root !== CLIENTS && !scopeOfRoot(root)) return undefined
    r = route(doc)
  }
  return clientFor(doc, r, scopeOfWrite(type, r))
}

/**
 * Writes as Yjs does by itself, under whatever client id the document has. Only for trying out what a server
 * does with changes no app would make (tests/model/areas-check.test.ts).
 */
export function unrouted<T>(doc: Y.Doc, f: () => T): T {
  plain.add(doc)
  try {
    return f()
  } finally {
    plain.delete(doc)
  }
}

/** The functions of Yjs that insert something. `tests/model/areas-route.test.ts` checks that none is missing. */
export const INSERTING = {
  Map: ['set'],
  Array: ['insert', 'push', 'unshift'],
  Text: ['insert', 'insertEmbed', 'format', 'applyDelta', 'setAttribute'],
} as const

/**
 * Wrapped once for each copy of Yjs, however often this file is loaded (tests load it anew): what belongs to
 * it is kept at Yjs itself.
 */
type Shared = { routes: WeakMap<Y.Doc, Route>; plain: WeakSet<Y.Doc>; /** as it was before: for saying which scope a client is for */ set: typeof Y.Map.prototype.set }
const KEPT = Symbol.for('contacts.areas.route')
function wrap(): Shared {
  const at = Y.Map.prototype as unknown as Record<symbol, Shared | undefined>
  if (at[KEPT]) return at[KEPT]
  const shared: Shared = (at[KEPT] = { routes: new WeakMap(), plain: new WeakSet(), set: Y.Map.prototype.set })
  for (const [name, methods] of Object.entries(INSERTING)) {
    const proto = (Y as unknown as Record<string, { prototype: Record<string, (...args: unknown[]) => unknown> }>)[name].prototype
    for (const m of methods) {
      const inner = proto[m]
      proto[m] = function (this: Node, ...args: unknown[]) {
        const client = before(this), doc = this.doc
        if (client === undefined || !doc) return inner.apply(this, args)
        // only for this one write: everything else that asks the document who it is (who is present, other
        // libraries) gets the id it always had
        const own = doc.clientID
        doc.clientID = client
        try {
          return inner.apply(this, args)
        } finally {
          doc.clientID = own
        }
      }
    }
  }
  return shared
}
const { routes, plain, set } = wrap()
