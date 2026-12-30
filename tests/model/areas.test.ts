import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { areaInfo, areasIn, changeArea, createArea, ensureOwnArea, setMember } from '@/model/areas/list'
import { homeArea, rightIn, viewAs } from '@/model/areas/rights'
import { areaOfEntry, scopeOfClient, workIn } from '@/model/areas/route'
import { MAIN } from '@/model/areas/scope'
import { addProp, areasOf, createThing, getThing, isDeleted, liveThings, propsOf } from '@/model/ops'
import { getRoots, KIND } from '@/model/schema'
import { person, thing } from './book'

test('whoever makes an area moderates it, and only they change it', () => {
  const doc = new Y.Doc()
  const id = createArea(doc, 'anna', { name: 'Familie' })
  expect(areaInfo(doc, id)).toMatchObject({ name: 'Familie', members: [{ person: 'anna', right: 'moderate' }] })
  // all of it under the client of who is in the area, nothing else
  expect([...doc.store.clients.keys()].map((c) => scopeOfClient(doc, c))).toEqual([`${id}!`])
  viewAs(doc, { user: 'anna' })
  setMember(doc, id, 'ben', 'write')
  setMember(doc, id, 'carl', 'read')
  changeArea(doc, id, { name: 'Familie Becker', color: '#16a34a' })
  expect(areaInfo(doc, id)).toMatchObject({ name: 'Familie Becker', color: '#16a34a', right: 'moderate' })
  expect(areaInfo(doc, id).members.map((m) => `${m.person} ${m.right}`)).toEqual(['anna moderate', 'ben write', 'carl read'])
  expect(() => setMember(doc, id, 'anna', 'write')).toThrow(/somebody who moderates/)
  setMember(doc, id, 'carl', undefined)
  expect(areaInfo(doc, id).members).toHaveLength(2)
  viewAs(doc, { user: 'ben' })
  expect(rightIn(doc, id)).toBe('write')
  expect(() => changeArea(doc, id, { name: 'Bens' })).toThrow(/moderates/)
  expect(() => setMember(doc, id, 'ben', 'moderate')).toThrow(/moderates/)
  // the super admin counts as moderating everywhere
  viewAs(doc, { user: 'dora', admin: true })
  setMember(doc, id, 'carl', 'read')
  expect(areasIn(doc).map((a) => a.id)).toEqual([id])
})

test('whoever moderates nothing gets an area of their own, once', () => {
  const doc = new Y.Doc(), other = new Y.Doc()
  viewAs(doc, { user: 'anna' })
  const own = ensureOwnArea(doc, 'anna')!
  expect(own).toBe('own-anna')
  expect(ensureOwnArea(doc, 'anna')).toBeUndefined()
  // a second device that does not know yet makes the same one, not another
  expect(ensureOwnArea(other, 'anna')).toBe(own)
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(other))
  expect(areasIn(doc).map((a) => a.id)).toEqual([own])
  expect(homeArea(doc)).toBe(own)
  // an id that fits into no name of an area
  expect(ensureOwnArea(new Y.Doc(), 'x'.repeat(50))).toMatch(/^\w{7,}$/)
})

test('new entries go where the object is, else where somebody works', () => {
  const doc = new Y.Doc()
  createArea(doc, 'anna', {}, MAIN)
  const uni = createArea(doc, 'anna', { name: 'Uni' })
  person(doc, 'Anna Becker')
  expect(areasOf(thing(doc, 'anna'))).toEqual([MAIN])
  workIn(doc, uni)
  // an object that is somewhere stays there
  const mail = addProp(doc, 'anna', thing(doc, 'anna'), 'email', { value: 'anna@example.org' })
  expect(areaOfEntry(propsOf(thing(doc, 'anna'), 'email')[0][1])).toBe(MAIN)
  expect(mail).toBeTruthy()
  // a new one goes to where somebody works
  person(doc, 'Ben Winter')
  expect(areasOf(thing(doc, 'ben'))).toEqual([uni])
  // what is in two areas: the one that is worked in
  workIn(doc, MAIN)
  addProp(doc, 'anna', thing(doc, 'ben'), 'tel', { value: '030 1234567' })
  expect(areasOf(thing(doc, 'ben'))).toEqual([uni])
  // labels and the like are those of the area somebody is at home in
  getRoots(doc).core.set('anna', true)
  expect(doc.getMap('main/core').get('anna')).toBe(true)
})

test('a shell nobody filled for me is not there, and never made twice', () => {
  const cloud = new Y.Doc(), mine = new Y.Doc()
  person(cloud, 'Anna Becker')
  person(cloud, 'Ben Winter')
  // only the shells arrive: every client but those of the area
  const shells = new Map([...cloud.store.clients.keys()].map((c) => [c, scopeOfClient(cloud, c) === '*' ? 0 : Y.getState(cloud.store, c)]))
  Y.applyUpdate(mine, Y.encodeStateAsUpdate(cloud, Y.encodeStateVector(shells)))
  viewAs(mine, { user: 'carl' })
  ensureOwnArea(mine, 'carl')
  workIn(mine, 'own-carl')
  expect(getRoots(mine).things.size).toBe(2)
  expect(isDeleted(getThing(mine, 'anna'))).toBe(true)
  expect(liveThings(mine, KIND.person)).toEqual([])
  // what I enter about somebody who is there already goes into the same shell
  const before = getThing(mine, 'anna')
  createThing(mine, 'carl', KIND.person, [{ key: 'givenName', value: 'Anna' }], 'anna')
  expect(getThing(mine, 'anna')).toBe(before)
  expect(liveThings(mine, KIND.person).map(([id]) => id)).toEqual(['anna'])
  // a new one of mine is there before anything is in it
  const fresh = createThing(mine, 'carl', KIND.person)
  expect(isDeleted(getThing(mine, fresh))).toBe(false)
  // back at the cloud nothing of Anna is lost
  Y.applyUpdate(cloud, Y.encodeStateAsUpdate(mine, Y.encodeStateVector(cloud)))
  expect(propsOf(getThing(cloud, 'anna')).map(([, p]) => p.get('value'))).toEqual(['Anna', 'Becker', 'Anna'])
})
