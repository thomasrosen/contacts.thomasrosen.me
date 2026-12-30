import * as Y from 'yjs'
import { CLIENTS, MAIN, OBJECTS, scopeOfRoot, SHELL } from './scope'

/*
 * Every write lands under the client id of its scope (scope.ts). Yjs takes the id from `doc.clientID` at the
 * moment something is inserted, so the functions that insert are wrapped once, here: before each of them the
 * document gets the id that belongs to where the write goes. Nothing else has to think about it, and one
 * transaction may write into several scopes.
 *
 * Where a write goes is decided by its place alone:
 * - `objects`, an object and what stands directly in it: the shells
 * - a new entry in an object's `props`: the area that was asked for (`intoArea`), else the one worked in
 * - anything inside an entry: the area of the client that made the entry
 * - any other root: by its name (scopeOfRoot)
 * A root nobody knows is an error: such a change would reach no one.
 *
 * Only documents that were made an address book (`routed`, which `getRoots` does) are looked at. Deleting
 * inserts nothing and needs no id.
 */

type Route = {
  /** scope → the client id this document writes it under */
  clients: Map<string, number>
  /** where new entries go that are not told otherwise */
  working: string
  /** set while `intoArea` runs */
  into?: string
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
  if (!r) routes.set(doc, (r = { clients: new Map(), working: MAIN }))
  return r
}
export const isRouted = (doc: Y.Doc) => routes.has(doc)

/** The area new entries go to. */
export const workingArea = (doc: Y.Doc) => routed(doc).working
export function workIn(doc: Y.Doc, area: string) {
  route(doc).working = area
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
export const scopeOfClient = (doc: Y.Doc, client: number) => doc.getMap<string>(CLIENTS).get(String(client))

function clientFor(doc: Y.Doc, r: Route, scope: string) {
  let client = r.clients.get(scope)
  if (client !== undefined) return client
  const known = doc.getMap<string>(CLIENTS)
  do client = crypto.getRandomValues(new Uint32Array(1))[0]
  while (!client || doc.store.clients.has(client) || known.has(String(client)))
  r.clients.set(scope, client)
  doc.clientID = client
  set.call(known, String(client), scope)
  return client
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
  if (path.length === 2 && path[0]._item!.parentSub === 'props') return r.into ?? r.working
  return SHELL
}

function before(type: Node) {
  const doc = type.doc, r = doc && routes.get(doc)
  if (!r) return
  doc.clientID = clientFor(doc, r, scopeOfWrite(type, r))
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
type Shared = { routes: WeakMap<Y.Doc, Route>; /** as it was before: for saying which scope a client is for */ set: typeof Y.Map.prototype.set }
const KEPT = Symbol.for('contacts.areas.route')
function wrap(): Shared {
  const at = Y.Map.prototype as unknown as Record<symbol, Shared | undefined>
  if (at[KEPT]) return at[KEPT]
  const shared: Shared = (at[KEPT] = { routes: new WeakMap(), set: Y.Map.prototype.set })
  for (const [name, methods] of Object.entries(INSERTING)) {
    const proto = (Y as unknown as Record<string, { prototype: Record<string, (...args: unknown[]) => unknown> }>)[name].prototype
    for (const m of methods) {
      const inner = proto[m]
      proto[m] = function (this: Node, ...args: unknown[]) {
        before(this)
        return inner.apply(this, args)
      }
    }
  }
  return shared
}
const { routes, set } = wrap()
