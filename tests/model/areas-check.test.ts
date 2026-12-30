import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { createArea, setMember } from '@/model/areas/list'
import { viewAs } from '@/model/areas/rights'
import { intoArea, scopeOfClient, unrouted } from '@/model/areas/route'
import { MAIN } from '@/model/areas/scope'
import { addProp, createThing, getThing, propsOf, removeProp, setProp, softDeleteThing } from '@/model/ops'
import { getRoots, KIND, type YProp } from '@/model/schema'
import { only, Scopes, type Sender } from '@/server/scopes'
import { memory } from './library'

/** A server: what it takes is in `doc`. */
function server() {
  const doc = new Y.Doc(), scopes = new Scopes(memory().sql, (client) => Y.getState(doc.store, client))
  const take = (update: Uint8Array, who?: Sender) => {
    const { parts, refused } = scopes.sort(update, who)
    for (const p of parts) Y.applyUpdate(doc, p.update)
    return refused
  }
  return { scopes, doc, take }
}
type Server = ReturnType<typeof server>
/** A device of somebody, with all the server has. `send` gives the scopes the server refused. */
function device(cloud: Server, user: string, admin = false) {
  const doc = new Y.Doc()
  viewAs(doc, { user, admin })
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(cloud.doc))
  return { doc, user, send: () => cloud.take(Y.encodeStateAsUpdate(doc, Y.encodeStateVector(cloud.doc)), { person: user, admin }) }
}
const entries = (doc: Y.Doc, id: string) => propsOf(getThing(doc, id)).map(([, p]) => String(p.get('value')))
const props = (doc: Y.Doc, id: string) => getThing(doc, id)!.get('props') as Y.Map<YProp>

/** Thea is the super admin; in `main` Anna moderates, Ben writes, Carl reads. Anna and Ben each entered somebody. */
function family() {
  const cloud = server(), thea = device(cloud, 'thea', true)
  createArea(thea.doc, 'thea', {}, MAIN)
  for (const [who, right] of [['anna', 'moderate'], ['ben', 'write'], ['carl', 'read']] as const) setMember(thea.doc, MAIN, who, right)
  expect(thea.send()).toEqual([])
  const anna = device(cloud, 'anna')
  createThing(anna.doc, 'anna', KIND.person, [{ key: 'givenName', value: 'Anna' }, { key: 'familyName', value: 'Becker' }], 'anna')
  expect(anna.send()).toEqual([])
  const ben = device(cloud, 'ben')
  createThing(ben.doc, 'ben', KIND.person, [{ key: 'givenName', value: 'Ben' }], 'ben')
  expect(ben.send()).toEqual([])
  return cloud
}

test('a change is cut by scope: each part holds only its own, together they are the whole', () => {
  const doc = new Y.Doc(), all: Uint8Array[] = []
  doc.on('update', (u: Uint8Array) => all.push(u))
  createArea(doc, 'anna', { name: 'Familie Geheim' }, 'familie')
  createThing(doc, 'anna', KIND.person, [{ key: 'givenName', value: 'Offen-in-main' }], 'anna')
  const secret = intoArea(doc, 'familie', () => addProp(doc, 'anna', getThing(doc, 'anna')!, 'note', { value: 'Nur-Familie', text: true }))
  removeProp(doc, 'anna', getThing(doc, 'anna')!, secret)
  setProp(doc, 'anna', getThing(doc, 'anna')!, propsOf(getThing(doc, 'anna'))[0][0], 'value', 'Neu-in-main')
  const whole = Y.mergeUpdates(all), by = new Map<string, Uint8Array>()
  for (const client of doc.store.clients.keys()) {
    const scope = scopeOfClient(doc, client)!
    by.set(scope, only(whole, (c) => scopeOfClient(doc, c) === scope))
  }
  expect([...by.keys()].sort()).toEqual(['*', 'familie', 'familie!', 'main'])
  const text = (u: Uint8Array) => Buffer.from(u).toString('latin1')
  expect(text(by.get('familie')!)).toContain('Nur-Familie')
  for (const scope of ['*', 'main', 'familie!']) expect(text(by.get(scope)!), scope).not.toContain('Nur-Familie')
  for (const scope of ['*', 'familie', 'familie!']) expect(text(by.get(scope)!), scope).not.toMatch(/in-main/)
  expect(text(by.get('*')!)).not.toContain('Geheim')
  // what was deleted in an area is only said to that area
  const deleted = (u: Uint8Array) => [...Y.decodeUpdate(u).ds.clients.keys()].map((c) => scopeOfClient(doc, c))
  for (const [scope, u] of by) expect(deleted(u).every((s) => s === scope), scope).toBe(true)
  // somebody without the family: nothing waits for what they did not get
  const outside = new Y.Doc()
  for (const scope of ['*', 'main']) Y.applyUpdate(outside, by.get(scope)!)
  expect(outside.store.pendingStructs).toBeNull()
  expect(outside.store.pendingDs).toBeNull()
  expect(entries(outside, 'anna')).toEqual(['Neu-in-main'])
  const inside = new Y.Doc()
  for (const u of by.values()) Y.applyUpdate(inside, u)
  expect(getRoots(inside).things.toJSON()).toEqual(getRoots(doc).things.toJSON())
})

test('who writes may enter and change, who reads may not, and nobody gives themselves a right', () => {
  const cloud = family()
  const ben = device(cloud, 'ben')
  addProp(ben.doc, 'ben', getThing(ben.doc, 'anna')!, 'email', { value: 'anna@example.org' })
  setProp(ben.doc, 'ben', getThing(ben.doc, 'anna')!, propsOf(getThing(ben.doc, 'anna'))[0][0], 'value', 'Anne')
  expect(ben.send()).toEqual([])
  expect(entries(cloud.doc, 'anna')).toEqual(['Anne', 'Becker', 'anna@example.org'])
  // the same once more changes nothing and is no offence
  expect(cloud.take(Y.encodeStateAsUpdate(ben.doc), { person: 'ben', admin: false })).toEqual([])

  const carl = device(cloud, 'carl')
  addProp(carl.doc, 'carl', getThing(carl.doc, 'anna')!, 'tel', { value: '030 1234567' })
  expect(carl.send()).toEqual([MAIN])
  expect(entries(cloud.doc, 'anna')).toHaveLength(3)

  for (const who of ['ben', 'carl', 'dora']) {
    const d = device(cloud, who)
    // not through the app, which would not let them
    d.doc.getMap('area/main').set(`m/${who}`, 'moderate')
    expect(d.send(), who).toEqual(['main!'])
    expect(cloud.scopes.rightOf(who, MAIN)).not.toBe('moderate')
  }
  // the moderator can
  const anna = device(cloud, 'anna')
  setMember(anna.doc, MAIN, 'dora', 'read')
  expect(anna.send()).toEqual([])
  expect(cloud.scopes.rightOf('dora', MAIN)).toBe('read')
  expect(cloud.scopes.mayRead({ person: 'dora', admin: false }, MAIN)).toBe(true)
  expect(cloud.scopes.mayRead({ person: 'emil', admin: false }, MAIN)).toBe(false)
  expect(cloud.scopes.mayRead({ person: 'emil', admin: false }, '*')).toBe(true)
})

test('taking out: who moderates, and everybody what they entered themselves', () => {
  const cloud = family()
  const first = (doc: Y.Doc, id: string) => propsOf(getThing(doc, id))[0][0]
  // Ben marks what Anna entered as deleted
  let ben = device(cloud, 'ben')
  removeProp(ben.doc, 'ben', getThing(ben.doc, 'anna')!, first(ben.doc, 'anna'))
  expect(ben.send()).toEqual([MAIN])
  // or deletes it for good
  ben = device(cloud, 'ben')
  props(ben.doc, 'anna').delete(first(ben.doc, 'anna'))
  expect(ben.send()).toEqual([MAIN])
  // or puts another entry in its place
  ben = device(cloud, 'ben')
  props(ben.doc, 'anna').set(first(ben.doc, 'anna'), new Y.Map())
  expect(ben.send()).toEqual([MAIN])
  expect(entries(cloud.doc, 'anna')).toEqual(['Anna', 'Becker'])
  // what he entered himself he takes out again, and puts back
  ben = device(cloud, 'ben')
  const own = addProp(ben.doc, 'ben', getThing(ben.doc, 'anna')!, 'tel', { value: '030 1234567' })
  expect(ben.send()).toEqual([])
  removeProp(ben.doc, 'ben', getThing(ben.doc, 'anna')!, own)
  expect(ben.send()).toEqual([])
  expect(entries(cloud.doc, 'anna')).toEqual(['Anna', 'Becker'])
  props(ben.doc, 'anna').get(own)!.delete('deletedAt')
  expect(ben.send()).toEqual([])
  expect(entries(cloud.doc, 'anna')).toHaveLength(3)
  // Anna moderates: she takes out what Ben entered
  const anna = device(cloud, 'anna')
  removeProp(anna.doc, 'anna', getThing(anna.doc, 'anna')!, own)
  removeProp(anna.doc, 'anna', getThing(anna.doc, 'ben')!, first(anna.doc, 'ben'))
  expect(anna.send()).toEqual([])
  expect(entries(cloud.doc, 'ben')).toEqual([])
})

test('a whole object: only who may take out everything in it', () => {
  const cloud = family()
  let ben = device(cloud, 'ben')
  softDeleteThing(ben.doc, 'ben', 'anna')
  expect(ben.send()).toEqual(['*'])
  expect(getThing(cloud.doc, 'anna')!.get('deletedAt')).toBeUndefined()
  // his own he may
  ben = device(cloud, 'ben')
  softDeleteThing(ben.doc, 'ben', 'ben')
  expect(ben.send()).toEqual([])
  softDeleteThing(ben.doc, 'ben', 'ben', false)
  expect(ben.send()).toEqual([])
  expect(getThing(cloud.doc, 'ben')!.get('deletedAt')).toBeUndefined()
  // not once somebody else entered something there
  const anna = device(cloud, 'anna')
  addProp(anna.doc, 'anna', getThing(anna.doc, 'ben')!, 'note', { value: 'von Anna' })
  expect(anna.send()).toEqual([])
  ben = device(cloud, 'ben')
  softDeleteThing(ben.doc, 'ben', 'ben')
  expect(ben.send()).toEqual(['*'])
  softDeleteThing(anna.doc, 'anna', 'ben')
  expect(anna.send()).toEqual([])
  expect(getThing(cloud.doc, 'ben')!.get('deletedAt')).toBeTruthy()
})

test('the shells stay: nobody but the super admin deletes or replaces one, or says it is something else', () => {
  const cloud = family()
  const tries: [string, (doc: Y.Doc) => void][] = [
    ['delete', (doc) => getRoots(doc).things.delete('anna')],
    ['replace', (doc) => getRoots(doc).things.set('anna', new Y.Map())],
    ['props', (doc) => getThing(doc, 'anna')!.set('props', new Y.Map())],
    ['no props', (doc) => getThing(doc, 'anna')!.delete('props')],
    ['kind', (doc) => getThing(doc, 'anna')!.set('kind', KIND.org)],
    ['book', (doc) => getRoots(doc).book.set('schemaVersion', 1)],
  ]
  for (const [name, f] of tries) {
    // Anna moderates the area, but the shells are not hers. Ben can't even take out what is in them.
    const anna = device(cloud, 'anna'), ben = device(cloud, 'ben')
    f(ben.doc)
    expect(ben.send(), name).toContain('*')
    expect(entries(cloud.doc, 'anna'), name).toEqual(['Anna', 'Becker'])
    if (name !== 'kind' && name !== 'book') continue // with the others her own entries would go, which she may
    f(anna.doc)
    expect(anna.send(), name).toEqual(['*'])
  }
  expect(entries(cloud.doc, 'anna')).toEqual(['Anna', 'Becker'])
  expect(getThing(cloud.doc, 'anna')!.get('kind')).toBe(KIND.person)
  const thea = device(cloud, 'thea', true)
  getRoots(thea.doc).things.delete('ben')
  expect(thea.send()).toEqual([])
  expect(getThing(cloud.doc, 'ben')).toBeUndefined()
})

test('an area of one own is made and filled at once, and nobody makes that of somebody else', () => {
  const cloud = family()
  const dora = device(cloud, 'dora')
  createArea(dora.doc, 'dora', {}, 'own-dora')
  intoArea(dora.doc, 'own-dora', () => createThing(dora.doc, 'dora', KIND.person, [{ key: 'givenName', value: 'Emil' }], 'emil'))
  createArea(dora.doc, 'dora', { name: 'Chor' }, 'chor')
  expect(dora.send()).toEqual([])
  expect(entries(cloud.doc, 'emil')).toEqual(['Emil'])
  expect(cloud.scopes.areasOf('dora').sort()).toEqual(['chor', 'own-dora'])
  // Ben reads nothing of it and writes nothing into it
  expect(cloud.scopes.mayRead({ person: 'ben', admin: false }, 'own-dora')).toBe(false)
  const ben = device(cloud, 'ben')
  intoArea(ben.doc, 'own-dora', () => addProp(ben.doc, 'ben', getThing(ben.doc, 'emil')!, 'note', { value: 'von Ben' }))
  createArea(ben.doc, 'ben', {}, 'own-carl')
  expect(ben.send()).toEqual(['own-carl!', 'own-dora'])
  // the first area is never made by an account
  const fresh = server(), carl = device(fresh, 'carl')
  createArea(carl.doc, 'carl', {}, MAIN)
  expect(carl.send()).toEqual(['main!'])
})

test('changes no app would make: under the client of somebody else, into an entry of another area, after what a client said first', () => {
  const cloud = family()
  const benClient = [...cloud.scopes.known].find(([, c]) => c.person === 'ben' && c.scope === MAIN)![0]
  const state = () => Y.encodeStateAsUpdate(cloud.doc)
  const from = (make: (doc: Y.Doc) => void, client?: number) => {
    const doc = new Y.Doc()
    Y.applyUpdate(doc, state())
    if (client) doc.clientID = client
    unrouted(doc, () => make(doc))
    return Y.encodeStateAsUpdate(doc, Y.encodeStateVector(cloud.doc))
  }
  const dora: Sender = { person: 'dora', admin: false }, anna: Sender = { person: 'anna', admin: false }
  // goes on writing as Ben
  expect(cloud.take(from((doc) => props(doc, 'anna').set('x1', new Y.Map()), benClient), dora)).toEqual([MAIN])
  expect(cloud.take(from((doc) => props(doc, 'anna').set('x1', new Y.Map()), benClient), anna)).toEqual([MAIN])
  // without saying what the client is for, or saying it is somebody else's
  expect(cloud.take(from((doc) => props(doc, 'anna').set('x2', new Y.Map())), anna)).toEqual(['?'])
  expect(cloud.take(from((doc) => {
    doc.getMap('clients').set(String(doc.clientID), [MAIN, 'thea'])
    props(doc, 'anna').set('x3', new Y.Map())
  }), anna)).toEqual([MAIN])
  // a client of the shells that writes an entry: it would be for everybody
  expect(cloud.take(from((doc) => {
    doc.getMap('clients').set(String(doc.clientID), ['*', 'anna'])
    props(doc, 'anna').set('x4', new Y.Map())
  }), anna)).toEqual(['*'])
  // an entry of an area of one's own, hung into an entry of another
  expect(cloud.take(from((doc) => {
    doc.getMap('clients').set(String(doc.clientID), ['own-dora!', 'dora'])
    doc.getMap('area/own-dora').set('m/dora', 'moderate')
  }), dora)).toEqual([])
  expect(cloud.take(from((doc) => {
    doc.getMap('clients').set(String(doc.clientID), ['own-dora', 'dora'])
    propsOf(getThing(doc, 'anna'))[0][1].set('value', 'von Dora')
  }), dora)).toEqual([MAIN, 'own-dora'])
  // what a client said first is never written over or deleted
  expect(cloud.take(from((doc) => {
    doc.getMap('clients').set(String(doc.clientID), [MAIN, 'anna'])
    doc.getMap('clients').set(String(benClient), ['own-dora', 'dora'])
  }), anna)).toEqual([MAIN])
  expect(cloud.take(from((doc) => doc.getMap('clients').delete(String(benClient))), anna)).toEqual([MAIN])
  // a root from before there were areas
  expect(cloud.take(from((doc) => doc.getMap('things').set('x', 1)), anna)).toEqual(['?'])
  expect(entries(cloud.doc, 'anna')).toEqual(['Anna', 'Becker'])
  expect(cloud.doc.getMap('things').size).toBe(0)
  // a server that is trusted keeps it, apart
  expect(cloud.take(from((doc) => doc.getMap('things').set('x', 1)))).toEqual([])
})

test('what the server has already is nothing new, and after something refused a device has to load anew', () => {
  const cloud = family()
  // who only reads sends all they know as deleted with every connection: that is no change
  const anna = device(cloud, 'anna')
  setProp(anna.doc, 'anna', getThing(anna.doc, 'anna')!, propsOf(getThing(anna.doc, 'anna'))[1][0], 'value', 'Bauer')
  expect(anna.send()).toEqual([])
  const carl = device(cloud, 'carl')
  expect(Y.decodeUpdate(Y.encodeStateAsUpdate(carl.doc)).ds.clients.size).toBeGreaterThan(0)
  expect(cloud.scopes.sort(Y.encodeStateAsUpdate(carl.doc), { person: 'carl', admin: false })).toEqual({ parts: [], refused: [] })

  // Ben does something he may not, and goes on with what he may
  const ben = device(cloud, 'ben')
  removeProp(ben.doc, 'ben', getThing(ben.doc, 'anna')!, propsOf(getThing(ben.doc, 'anna'))[0][0])
  expect(ben.send()).toEqual([MAIN])
  addProp(ben.doc, 'ben', getThing(ben.doc, 'ben')!, 'note', { value: 'danach' })
  createThing(ben.doc, 'ben', KIND.person, [{ key: 'givenName', value: 'Dora' }], 'dora')
  expect(ben.send()).toEqual([MAIN])
  expect(getThing(cloud.doc, 'dora')).toBeTruthy() // the shell is there, what is in it is not
  expect(entries(cloud.doc, 'dora')).toEqual([])
  // a new start with what the server has: he can write again
  const again = device(cloud, 'ben')
  addProp(again.doc, 'ben', getThing(again.doc, 'dora')!, 'givenName', { value: 'Dora' })
  expect(again.send()).toEqual([])
  expect(entries(cloud.doc, 'dora')).toEqual(['Dora'])
})

test('nobody but who moderates puts another entry in the place of one, not even of their own', () => {
  const cloud = family()
  const ben = device(cloud, 'ben')
  const own = addProp(ben.doc, 'ben', getThing(ben.doc, 'ben')!, 'note', { value: 'von Ben' })
  expect(ben.send()).toEqual([])
  props(ben.doc, 'ben').set(own, new Y.Map([['value', 'anders']]))
  expect(ben.send()).toEqual([MAIN])
  const anna = device(cloud, 'anna')
  props(anna.doc, 'ben').set(own, new Y.Map([['value', 'von Anna']]))
  expect(anna.send()).toEqual([])
})
