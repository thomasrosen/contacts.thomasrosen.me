import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { areaOfEntry, INSERTING, intoArea, routed, scopeOfClient, workIn } from '@/model/areas/route'
import { areaRoot, inArea, MAIN, membersOf, ownRoot, parseScope, scopeOfRoot, SHELL } from '@/model/areas/scope'

/** An object with its `props`, as the app makes one. */
function object(doc: Y.Doc, id: string) {
  const t = new Y.Map<unknown>()
  doc.getMap(('objects')).set(id, t)
  t.set('kind', 'person')
  t.set('props', new Y.Map())
  return t
}
function entry(t: Y.Map<unknown>, id: string, value: string, text = false) {
  const p = new Y.Map<unknown>()
  ;(t.get('props') as Y.Map<unknown>).set(id, p)
  p.set('key', 'note')
  p.set('value', text ? new Y.Text(value) : value)
  return p
}
/** client id → scope, of everything a document holds */
const scopes = (doc: Y.Doc) => new Map([...doc.store.clients.keys()].map((c) => [c, scopeOfClient(doc, c)]))
const clientOf = (t: { _item: Y.Item | null }) => t._item!.id.client

test('roots and scopes', () => {
  expect(scopeOfRoot('objects')).toBe(SHELL)
  expect(scopeOfRoot('book')).toBe(SHELL)
  expect(scopeOfRoot(inArea('familie', 'labels'))).toBe('familie')
  expect(scopeOfRoot(areaRoot('familie'))).toBe(membersOf('familie'))
  expect(scopeOfRoot(ownRoot('anna/b', 'apiKeys'))).toBe('@anna/b')
  for (const no of ['things', 'meta', 'clients', 'area/', 'area/a b', 'objects/x', 'a/b/c', '/x', '@/x']) expect(scopeOfRoot(no), no).toBeUndefined()
  expect(parseScope('familie!')).toEqual({ kind: 'members', area: 'familie' })
  expect(parseScope('area')).toBeUndefined()
  expect(parseScope('@anna')).toEqual({ kind: 'own', person: 'anna' })
})

test('every write lands under the client of its scope, also within one transaction', () => {
  const doc = new Y.Doc()
  routed(doc)
  let a!: Y.Map<unknown>, b!: Y.Map<unknown>, t!: Y.Map<unknown>
  doc.transact(() => {
    t = object(doc, 'anna')
    a = intoArea(doc, 'familie', () => entry(t, 'a', 'in der Familie'))
    b = intoArea(doc, 'uni', () => entry(t, 'b', 'an der Uni', true))
    doc.getMap(inArea('familie', 'labels')).set('tel', 1)
    doc.getMap(areaRoot('uni')).set('name', 'Uni')
    doc.getMap(ownRoot('anna', 'apiKeys')).set('k', 1)
  })
  expect(scopeOfClient(doc, clientOf(t))).toBe(SHELL)
  expect(scopeOfClient(doc, clientOf(t.get('props') as Y.Map<unknown>))).toBe(SHELL)
  expect(areaOfEntry(a)).toBe('familie')
  expect(areaOfEntry(b)).toBe('uni')
  expect(areaOfEntry(b.get('value') as Y.Text)).toBe('uni')
  expect(areaOfEntry(t)).toBeUndefined()
  // what is changed in an entry later stays in its area, whatever is worked in
  workIn(doc, 'uni')
  a.set('value', 'geändert')
  ;(b.get('value') as Y.Text).insert(0, 'jetzt ')
  const history = new Y.Array<unknown>()
  a.set('history', history)
  history.push([{ value: 'in der Familie' }])
  t.set('updatedAt', 1)
  const by = scopes(doc)
  expect(new Set(by.values())).toEqual(new Set([SHELL, 'familie', 'uni', 'uni!', '@anna']))
  // one client for each scope, and every struct of a client is where its scope says
  expect(by.size).toBe(5)
  for (const [client, structs] of doc.store.clients)
    for (const s of structs) {
      if (!(s instanceof Y.Item) || s.parentSub === String(client)) continue
      const parent = s.parent as Y.AbstractType<unknown>, where = parent._item ? (areaOfEntry(parent) ?? SHELL) : scopeOfRoot(Y.findRootTypeKey(parent))
      // a new entry hangs on `props`, which is a shell
      const own = parent._item?.parentSub === 'props' && !areaOfEntry(parent) ? scopeOfClient(doc, s.id.client) : where
      expect(own, `${client} ${s.parentSub}`).toBe(by.get(client))
    }
  expect((b.get('value') as Y.Text).toString()).toBe('jetzt an der Uni')
})

test('another device reads the same, and its writes get clients of their own', () => {
  const one = new Y.Doc(), two = new Y.Doc()
  routed(one)
  routed(two)
  const t = object(one, 'anna')
  intoArea(one, 'familie', () => entry(t, 'a', 'eins'))
  Y.applyUpdate(two, Y.encodeStateAsUpdate(one))
  const a = ((two.getMap('objects').get('anna') as Y.Map<unknown>).get('props') as Y.Map<Y.Map<unknown>>).get('a')!
  expect(areaOfEntry(a)).toBe('familie')
  a.set('value', 'zwei')
  expect(scopeOfClient(two, clientOf(a))).toBe('familie')
  const mine = [...two.store.clients.keys()].filter((c) => !one.store.clients.has(c))
  expect(mine.map((c) => scopeOfClient(two, c))).toEqual(['familie'])
  Y.applyUpdate(one, Y.encodeStateAsUpdate(two, Y.encodeStateVector(one)))
  expect(one.getMap('objects').toJSON()).toEqual(two.getMap('objects').toJSON())
})

test('a root nobody knows is refused, and other documents are left alone', () => {
  const doc = new Y.Doc()
  routed(doc)
  expect(() => doc.getMap('things').set('x', 1)).toThrow(/outside of the areas/)
  expect(() => doc.getMap('clients').set('1', MAIN)).toThrow()
  expect(doc.store.clients.size).toBe(0)
  const plain = new Y.Doc(), id = plain.clientID
  plain.getMap('things').set('x', 1)
  plain.getText('text').insert(0, 'frei')
  expect([...plain.store.clients.keys()]).toEqual([id])
})

test('what arrives from others is taken in as it is: nothing is routed meanwhile', () => {
  const from = new Y.Doc()
  // an array that arrives: Yjs inserts its (empty) content with the same function the app uses
  ;(object(from, 'anna').get('props') as Y.Map<unknown>).set('e1', new Y.Map([['list', new Y.Array()]]))
  const doc = new Y.Doc(), id = doc.clientID
  routed(doc)
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(from))
  expect(doc.clientID).toBe(id)
  expect(doc.store.clients.has(id)).toBe(false)
  expect(Y.encodeStateAsUpdate(doc, Y.encodeStateVector(from))).toEqual(new Uint8Array([0, 0]))
})

test('no function of Yjs that inserts is left out', () => {
  // what a Y.Map, Y.Array and Y.Text can be told; all that is not listed here inserts nothing
  const harmless = {
    Map: ['constructor', '_integrate', '_copy', 'clone', '_callObserver', 'toJSON', 'size', 'keys', 'values', 'entries', 'forEach', 'delete', 'get', 'has', 'clear', '_write'],
    Array: ['constructor', '_integrate', '_copy', 'clone', 'length', '_callObserver', 'delete', 'get', 'toArray', 'slice', 'toJSON', 'map', 'forEach', '_write'],
    Text: ['constructor', 'length', '_integrate', '_copy', 'clone', '_callObserver', 'toString', 'toJSON', 'toDelta', 'delete', 'removeAttribute', 'getAttribute', 'getAttributes', '_write'],
  }
  for (const name of ['Map', 'Array', 'Text'] as const) {
    const all = Object.getOwnPropertyNames(Y[name].prototype).filter((m) => typeof m === 'string')
    expect(all.filter((m) => !(INSERTING[name] as readonly string[]).includes(m) && !harmless[name].includes(m)), name).toEqual([])
  }
})
