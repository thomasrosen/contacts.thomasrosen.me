import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { createArea, setMember } from '@/model/areas/list'
import { viewAs } from '@/model/areas/rights'
import { NotYours } from '@/model/areas/takeOut'
import { intoArea, scopeOfClient, unrouted } from '@/model/areas/route'
import { areaRoot, MAIN, membersOf, SHELL } from '@/model/areas/scope'
import { addProp, createThing, getThing, propsOf, removeProp, setProp, softDeleteThing } from '@/model/ops'
import { getRoots, KIND, type YProp } from '@/model/schema'
import { only, Scopes, type Sender } from '@/server/scopes'
import { memory } from './library'

/** As a device that does not ask before it writes: the app itself would not do this (src/model/areas/takeOut.ts). */
function unasked(doc: Y.Doc, user: string, f: () => void) {
  viewAs(doc, { user, admin: true })
  try {
    f()
  } finally {
    viewAs(doc, { user })
  }
}

/** A server: what it takes is in `doc`. */
function server() {
  const doc = new Y.Doc(), shells: Uint8Array[] = [], scopes = new Scopes(memory().sql, (client) => Y.getState(doc.store, client), [], () => shells)
  const take = (update: Uint8Array, who?: Sender) => {
    const { parts, refused } = scopes.sort(update, who)
    for (const p of parts) {
      Y.applyUpdate(doc, p.update)
      if (p.scope === SHELL) shells.push(p.update)
    }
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

/** Ada is the super admin; in `MAIN` Anna moderates, Max writes, Clara reads. Anna and Max each entered somebody. */
function family() {
  const cloud = server(), ada = device(cloud, 'ada', true)
  createArea(ada.doc, 'ada', {}, MAIN)
  for (const [who, right] of [['anna', 'moderate'], ['max', 'write'], ['clara', 'read']] as const) setMember(ada.doc, MAIN, who, right)
  expect(ada.send()).toEqual([])
  const anna = device(cloud, 'anna')
  createThing(anna.doc, 'anna', KIND.person, [{ key: 'givenName', value: 'Anna' }, { key: 'familyName', value: 'Becker' }], 'anna')
  expect(anna.send()).toEqual([])
  const max = device(cloud, 'max')
  createThing(max.doc, 'max', KIND.person, [{ key: 'givenName', value: 'Max' }], 'max')
  expect(max.send()).toEqual([])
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
  expect([...by.keys()].sort()).toEqual(['*', 'familie', 'familie!', MAIN].sort())
  const text = (u: Uint8Array) => Buffer.from(u).toString('latin1')
  expect(text(by.get('familie')!)).toContain('Nur-Familie')
  for (const scope of ['*', MAIN, 'familie!']) expect(text(by.get(scope)!), scope).not.toContain('Nur-Familie')
  for (const scope of ['*', 'familie', 'familie!']) expect(text(by.get(scope)!), scope).not.toMatch(/in-main/)
  expect(text(by.get('*')!)).not.toContain('Geheim')
  // what was deleted in an area is only said to that area
  const deleted = (u: Uint8Array) => [...Y.decodeUpdate(u).ds.clients.keys()].map((c) => scopeOfClient(doc, c))
  for (const [scope, u] of by) expect(deleted(u).every((s) => s === scope), scope).toBe(true)
  // somebody without the family: nothing waits for what they did not get
  const outside = new Y.Doc()
  for (const scope of ['*', MAIN]) Y.applyUpdate(outside, by.get(scope)!)
  expect(outside.store.pendingStructs).toBeNull()
  expect(outside.store.pendingDs).toBeNull()
  expect(entries(outside, 'anna')).toEqual(['Neu-in-main'])
  const inside = new Y.Doc()
  for (const u of by.values()) Y.applyUpdate(inside, u)
  expect(getRoots(inside).things.toJSON()).toEqual(getRoots(doc).things.toJSON())
})

test('who writes may enter and change, who reads may not, and nobody gives themselves a right', () => {
  const cloud = family()
  const max = device(cloud, 'max')
  addProp(max.doc, 'max', getThing(max.doc, 'anna')!, 'email', { value: 'anna@example.org' })
  setProp(max.doc, 'max', getThing(max.doc, 'anna')!, propsOf(getThing(max.doc, 'anna'))[0][0], 'value', 'Anne')
  expect(max.send()).toEqual([])
  expect(entries(cloud.doc, 'anna')).toEqual(['Anne', 'Becker', 'anna@example.org'])
  // the same once more changes nothing and is no offence
  expect(cloud.take(Y.encodeStateAsUpdate(max.doc), { person: 'max', admin: false })).toEqual([])

  const clara = device(cloud, 'clara')
  addProp(clara.doc, 'clara', getThing(clara.doc, 'anna')!, 'tel', { value: '+49 30 23125001' })
  expect(clara.send()).toEqual([MAIN])
  expect(entries(cloud.doc, 'anna')).toHaveLength(3)

  for (const who of ['max', 'clara', 'selma']) {
    const d = device(cloud, who)
    // not through the app, which would not let them
    d.doc.getMap(areaRoot(MAIN)).set(`m/${who}`, 'moderate')
    expect(d.send(), who).toEqual([membersOf(MAIN)])
    expect(cloud.scopes.rightOf(who, MAIN)).not.toBe('moderate')
  }
  // the moderator can
  const anna = device(cloud, 'anna')
  setMember(anna.doc, MAIN, 'selma', 'read')
  expect(anna.send()).toEqual([])
  expect(cloud.scopes.rightOf('selma', MAIN)).toBe('read')
  expect(cloud.scopes.mayRead({ person: 'selma', admin: false }, MAIN)).toBe(true)
  expect(cloud.scopes.mayRead({ person: 'erika', admin: false }, MAIN)).toBe(false)
  expect(cloud.scopes.mayRead({ person: 'erika', admin: false }, '*')).toBe(true)
})

test('taking out: who moderates, and everybody what they entered themselves', () => {
  const cloud = family()
  const first = (doc: Y.Doc, id: string) => propsOf(getThing(doc, id))[0][0]
  // Max marks what Anna entered as deleted
  let max = device(cloud, 'max')
  unasked(max.doc, 'max', () => removeProp(max.doc, 'max', getThing(max.doc, 'anna')!, first(max.doc, 'anna')))
  expect(max.send()).toEqual([MAIN])
  // or deletes it for good
  max = device(cloud, 'max')
  props(max.doc, 'anna').delete(first(max.doc, 'anna'))
  expect(max.send()).toEqual([MAIN])
  // or puts another entry in its place
  max = device(cloud, 'max')
  props(max.doc, 'anna').set(first(max.doc, 'anna'), new Y.Map())
  expect(max.send()).toEqual([MAIN])
  expect(entries(cloud.doc, 'anna')).toEqual(['Anna', 'Becker'])
  // what he entered himself he takes out again, and puts back
  max = device(cloud, 'max')
  const own = addProp(max.doc, 'max', getThing(max.doc, 'anna')!, 'tel', { value: '+49 30 23125001' })
  expect(max.send()).toEqual([])
  removeProp(max.doc, 'max', getThing(max.doc, 'anna')!, own)
  expect(max.send()).toEqual([])
  expect(entries(cloud.doc, 'anna')).toEqual(['Anna', 'Becker'])
  props(max.doc, 'anna').get(own)!.delete('deletedAt')
  expect(max.send()).toEqual([])
  expect(entries(cloud.doc, 'anna')).toHaveLength(3)
  // Anna moderates: she takes out what Max entered
  const anna = device(cloud, 'anna')
  removeProp(anna.doc, 'anna', getThing(anna.doc, 'anna')!, own)
  removeProp(anna.doc, 'anna', getThing(anna.doc, 'max')!, first(anna.doc, 'max'))
  expect(anna.send()).toEqual([])
  expect(entries(cloud.doc, 'max')).toEqual([])
})

test('a whole object: only who may take out everything in it', () => {
  const cloud = family()
  let max = device(cloud, 'max')
  unasked(max.doc, 'max', () => softDeleteThing(max.doc, 'max', 'anna'))
  expect(max.send()).toEqual(['*'])
  expect(getThing(cloud.doc, 'anna')!.get('deletedAt')).toBeUndefined()
  // his own he may
  max = device(cloud, 'max')
  softDeleteThing(max.doc, 'max', 'max')
  expect(max.send()).toEqual([])
  softDeleteThing(max.doc, 'max', 'max', false)
  expect(max.send()).toEqual([])
  expect(getThing(cloud.doc, 'max')!.get('deletedAt')).toBeUndefined()
  // not once somebody else entered something there
  const anna = device(cloud, 'anna')
  addProp(anna.doc, 'anna', getThing(anna.doc, 'max')!, 'note', { value: 'von Anna' })
  expect(anna.send()).toEqual([])
  max = device(cloud, 'max')
  // the app says no before it writes, and the server would not take it either
  expect(() => softDeleteThing(max.doc, 'max', 'max')).toThrow(NotYours)
  unasked(max.doc, 'max', () => softDeleteThing(max.doc, 'max', 'max'))
  expect(max.send()).toEqual(['*'])
  softDeleteThing(anna.doc, 'anna', 'max')
  expect(anna.send()).toEqual([])
  expect(getThing(cloud.doc, 'max')!.get('deletedAt')).toBeTruthy()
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
    // Anna moderates the area, but the shells are not hers. Max can't even take out what is in them.
    const anna = device(cloud, 'anna'), max = device(cloud, 'max')
    f(max.doc)
    expect(max.send(), name).toContain('*')
    expect(entries(cloud.doc, 'anna'), name).toEqual(['Anna', 'Becker'])
    if (name !== 'kind' && name !== 'book') continue // with the others her own entries would go, which she may
    f(anna.doc)
    expect(anna.send(), name).toEqual(['*'])
  }
  expect(entries(cloud.doc, 'anna')).toEqual(['Anna', 'Becker'])
  expect(getThing(cloud.doc, 'anna')!.get('kind')).toBe(KIND.person)
  const ada = device(cloud, 'ada', true)
  getRoots(ada.doc).things.delete('max')
  expect(ada.send()).toEqual([])
  expect(getThing(cloud.doc, 'max')).toBeUndefined()
})

test('an area of one own is made and filled at once, and nobody makes that of somebody else', () => {
  const cloud = family()
  const selma = device(cloud, 'selma')
  createArea(selma.doc, 'selma', {}, 'own-selma')
  intoArea(selma.doc, 'own-selma', () => createThing(selma.doc, 'selma', KIND.person, [{ key: 'givenName', value: 'Erika' }], 'erika'))
  createArea(selma.doc, 'selma', { name: 'Stadtchor' }, 'stadtchor')
  expect(selma.send()).toEqual([])
  expect(entries(cloud.doc, 'erika')).toEqual(['Erika'])
  expect(cloud.scopes.areasOf('selma').sort()).toEqual(['own-selma', 'stadtchor'])
  // Max reads nothing of it and writes nothing into it
  expect(cloud.scopes.mayRead({ person: 'max', admin: false }, 'own-selma')).toBe(false)
  const max = device(cloud, 'max')
  intoArea(max.doc, 'own-selma', () => addProp(max.doc, 'max', getThing(max.doc, 'erika')!, 'note', { value: 'von Max' }))
  createArea(max.doc, 'max', {}, 'own-clara')
  expect(max.send()).toEqual(['own-clara!', 'own-selma'])
  // the first area is never made by an account
  const fresh = server(), clara = device(fresh, 'clara')
  createArea(clara.doc, 'clara', {}, MAIN)
  expect(clara.send()).toEqual([membersOf(MAIN)])
})

test('changes no app would make: under the client of somebody else, into an entry of another area, after what a client said first', () => {
  const cloud = family()
  const maxClient = [...cloud.scopes.known].find(([, c]) => c.person === 'max' && c.scope === MAIN)![0]
  const state = () => Y.encodeStateAsUpdate(cloud.doc)
  const from = (make: (doc: Y.Doc) => void, client?: number) => {
    const doc = new Y.Doc()
    Y.applyUpdate(doc, state())
    if (client) doc.clientID = client
    unrouted(doc, () => make(doc))
    return Y.encodeStateAsUpdate(doc, Y.encodeStateVector(cloud.doc))
  }
  const selma: Sender = { person: 'selma', admin: false }, anna: Sender = { person: 'anna', admin: false }
  // goes on writing as Max
  expect(cloud.take(from((doc) => props(doc, 'anna').set('x1', new Y.Map()), maxClient), selma)).toEqual([MAIN])
  expect(cloud.take(from((doc) => props(doc, 'anna').set('x1', new Y.Map()), maxClient), anna)).toEqual([MAIN])
  // without saying what the client is for, or saying it is somebody else's
  expect(cloud.take(from((doc) => props(doc, 'anna').set('x2', new Y.Map())), anna)).toEqual(['?'])
  expect(cloud.take(from((doc) => {
    doc.getMap('clients').set(String(doc.clientID), [MAIN, 'ada'])
    props(doc, 'anna').set('x3', new Y.Map())
  }), anna)).toEqual([MAIN])
  // a client of the shells that writes an entry: it would be for everybody
  expect(cloud.take(from((doc) => {
    doc.getMap('clients').set(String(doc.clientID), ['*', 'anna'])
    props(doc, 'anna').set('x4', new Y.Map())
  }), anna)).toEqual(['*'])
  // an entry of an area of one's own, hung into an entry of another
  expect(cloud.take(from((doc) => {
    doc.getMap('clients').set(String(doc.clientID), ['own-selma!', 'selma'])
    doc.getMap('area/own-selma').set('m/selma', 'moderate')
  }), selma)).toEqual([])
  expect(cloud.take(from((doc) => {
    doc.getMap('clients').set(String(doc.clientID), ['own-selma', 'selma'])
    propsOf(getThing(doc, 'anna'))[0][1].set('value', 'von Selma')
  }), selma)).toEqual([MAIN, 'own-selma'])
  // what a client said first is never written over or deleted
  expect(cloud.take(from((doc) => {
    doc.getMap('clients').set(String(doc.clientID), [MAIN, 'anna'])
    doc.getMap('clients').set(String(maxClient), ['own-selma', 'selma'])
  }), anna)).toEqual([MAIN])
  expect(cloud.take(from((doc) => doc.getMap('clients').delete(String(maxClient))), anna)).toEqual([MAIN])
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
  setProp(anna.doc, 'anna', getThing(anna.doc, 'anna')!, propsOf(getThing(anna.doc, 'anna'))[1][0], 'value', 'Stern')
  expect(anna.send()).toEqual([])
  const clara = device(cloud, 'clara')
  expect(Y.decodeUpdate(Y.encodeStateAsUpdate(clara.doc)).ds.clients.size).toBeGreaterThan(0)
  expect(cloud.scopes.sort(Y.encodeStateAsUpdate(clara.doc), { person: 'clara', admin: false })).toEqual({ parts: [], refused: [] })

  // Max does something he may not, and goes on with what he may
  const max = device(cloud, 'max')
  unasked(max.doc, 'max', () => removeProp(max.doc, 'max', getThing(max.doc, 'anna')!, propsOf(getThing(max.doc, 'anna'))[0][0]))
  expect(max.send()).toEqual([MAIN])
  addProp(max.doc, 'max', getThing(max.doc, 'max')!, 'note', { value: 'danach' })
  createThing(max.doc, 'max', KIND.person, [{ key: 'givenName', value: 'Selma' }], 'selma')
  expect(max.send()).toEqual([MAIN])
  expect(getThing(cloud.doc, 'selma')).toBeTruthy() // the shell is there, what is in it is not
  expect(entries(cloud.doc, 'selma')).toEqual([])
  // a new start with what the server has: he can write again
  const again = device(cloud, 'max')
  addProp(again.doc, 'max', getThing(again.doc, 'selma')!, 'givenName', { value: 'Selma' })
  expect(again.send()).toEqual([])
  expect(entries(cloud.doc, 'selma')).toEqual(['Selma'])
})

test('nobody but who moderates puts another entry in the place of one, not even of their own', () => {
  const cloud = family()
  const max = device(cloud, 'max')
  const own = addProp(max.doc, 'max', getThing(max.doc, 'max')!, 'note', { value: 'von Max' })
  expect(max.send()).toEqual([])
  props(max.doc, 'max').set(own, new Y.Map([['value', 'anders']]))
  expect(max.send()).toEqual([MAIN])
  const anna = device(cloud, 'anna')
  props(anna.doc, 'max').set(own, new Y.Map([['value', 'von Anna']]))
  expect(anna.send()).toEqual([])
})

test('what an object is can be changed by who may write about it, into another type and never into nothing', () => {
  const cloud = family(), max = device(cloud, 'max'), kind = (id: string) => getThing(cloud.doc, id)!.get('kind')
  createThing(max.doc, 'max', KIND.org, [{ key: 'name', value: 'Café Mokka' }], 'mokka')
  createThing(max.doc, 'max', KIND.category, [{ key: 'label', value: 'kennt' }], 'knows-too')
  expect(max.send()).toEqual([])

  // reading is not enough
  const clara = device(cloud, 'clara')
  getThing(clara.doc, 'mokka')!.set('kind', KIND.place)
  expect(clara.send()).toEqual(['*'])
  // two at once: one of them wins, and nobody is held up by the other one going
  const anna = device(cloud, 'anna'), again = device(cloud, 'max')
  getThing(anna.doc, 'mokka')!.set('kind', KIND.place)
  getThing(again.doc, 'mokka')!.set('kind', KIND.topic)
  getThing(again.doc, 'mokka')!.set('kind', KIND.event)
  expect([anna.send(), again.send()]).toEqual([[], []])
  const reader = device(cloud, 'clara')
  Y.applyUpdate(reader.doc, Y.encodeStateAsUpdate(anna.doc))
  Y.applyUpdate(reader.doc, Y.encodeStateAsUpdate(again.doc))
  expect(reader.send()).toEqual([])
  expect([KIND.place, KIND.event]).toContain(kind('mokka'))

  // not away, not into something the app does not know as a type, and no category
  for (const f of [(t: Y.Map<unknown>) => t.delete('kind'), (t: Y.Map<unknown>) => void t.set('kind', KIND.category), (t: Y.Map<unknown>) => void t.set('kind', 'x')]) {
    const d = device(cloud, 'anna')
    f(getThing(d.doc, 'mokka')!)
    expect(d.send()).toEqual(['*'])
  }
  const d = device(cloud, 'anna')
  getThing(d.doc, 'knows-too')!.set('kind', KIND.org)
  expect(d.send()).toEqual(['*'])
  expect(kind('knows-too')).toBe(KIND.category)
})
