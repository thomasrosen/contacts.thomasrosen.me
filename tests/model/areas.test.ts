import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { ACTIONS, runAction, type Context, type Library } from '@/api'
import { areaInfo, areasIn, changeArea, createArea, ensureOwnArea, nameIn, setMember } from '@/model/areas/list'
import { homeArea, rightIn, viewAs } from '@/model/areas/rights'
import { areaOfEntry, scopeOfClient, workIn } from '@/model/areas/route'
import { inArea, MAIN } from '@/model/areas/scope'
import { NotYours } from '@/model/areas/takeOut'
import { addProp, areasOf, createThing, getThing, isDeleted, liveThings, mergeThings, propsOf, removeProp, softDeleteThing } from '@/model/ops'
import { getRoots, KIND } from '@/model/schema'
import { person, thing } from './book'

test('whoever makes an area moderates it, and only they change it', () => {
  const doc = new Y.Doc()
  const id = createArea(doc, 'anna', { name: 'Familie' })
  expect(areaInfo(doc, id)).toMatchObject({ name: 'Familie', members: [{ person: 'anna', right: 'moderate' }] })
  // all of it under the client of who is in the area, nothing else
  expect([...doc.store.clients.keys()].map((c) => scopeOfClient(doc, c))).toEqual([`${id}!`])
  viewAs(doc, { user: 'anna' })
  setMember(doc, id, 'max', 'write')
  setMember(doc, id, 'clara', 'read')
  changeArea(doc, id, { name: 'Familie Becker', color: '#16a34a' })
  expect(areaInfo(doc, id)).toMatchObject({ name: 'Familie Becker', color: '#16a34a', right: 'moderate' })
  expect(areaInfo(doc, id).members.map((m) => `${m.person} ${m.right}`)).toEqual(['anna moderate', 'max write', 'clara read'])
  expect(() => setMember(doc, id, 'anna', 'write')).toThrow(/somebody who moderates/)
  setMember(doc, id, 'clara', undefined)
  expect(areaInfo(doc, id).members).toHaveLength(2)
  viewAs(doc, { user: 'max' })
  expect(rightIn(doc, id)).toBe('write')
  expect(() => changeArea(doc, id, { name: 'von Max' })).toThrow(/moderates/)
  expect(() => setMember(doc, id, 'max', 'moderate')).toThrow(/moderates/)
  // the super admin counts as moderating everywhere
  viewAs(doc, { user: 'selma', admin: true })
  setMember(doc, id, 'clara', 'read')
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
  const uni = createArea(doc, 'anna', { name: 'Stadtchor' })
  person(doc, 'Anna Becker')
  expect(areasOf(thing(doc, 'anna'))).toEqual([MAIN])
  workIn(doc, uni)
  // an object that is somewhere stays there
  const mail = addProp(doc, 'anna', thing(doc, 'anna'), 'email', { value: 'anna@example.org' })
  expect(areaOfEntry(propsOf(thing(doc, 'anna'), 'email')[0][1])).toBe(MAIN)
  expect(mail).toBeTruthy()
  // a new one goes to where somebody works
  person(doc, 'Max Beispiel')
  expect(areasOf(thing(doc, 'max'))).toEqual([uni])
  // what is in two areas: the one that is worked in
  workIn(doc, MAIN)
  addProp(doc, 'anna', thing(doc, 'max'), 'tel', { value: '+49 30 23125001' })
  expect(areasOf(thing(doc, 'max'))).toEqual([uni])
  // labels and the like are those of the area somebody is at home in
  getRoots(doc).core.set('anna', true)
  expect(doc.getMap(inArea(MAIN, 'core')).get('anna')).toBe(true)
})

test('a shell nobody filled for me is not there, and never made twice', () => {
  const cloud = new Y.Doc(), mine = new Y.Doc()
  person(cloud, 'Anna Becker')
  person(cloud, 'Max Beispiel')
  // only the shells arrive: every client but those of the area
  const shells = new Map([...cloud.store.clients.keys()].map((c) => [c, scopeOfClient(cloud, c) === '*' ? 0 : Y.getState(cloud.store, c)]))
  Y.applyUpdate(mine, Y.encodeStateAsUpdate(cloud, Y.encodeStateVector(shells)))
  viewAs(mine, { user: 'clara' })
  ensureOwnArea(mine, 'clara')
  workIn(mine, 'own-clara')
  expect(getRoots(mine).things.size).toBe(2)
  expect(isDeleted(getThing(mine, 'anna'))).toBe(true)
  expect(liveThings(mine, KIND.person)).toEqual([])
  // what I enter about somebody who is there already goes into the same shell
  const before = getThing(mine, 'anna')
  createThing(mine, 'clara', KIND.person, [{ key: 'givenName', value: 'Anna' }], 'anna')
  expect(getThing(mine, 'anna')).toBe(before)
  expect(liveThings(mine, KIND.person).map(([id]) => id)).toEqual(['anna'])
  // a new one of mine is there before anything is in it
  const fresh = createThing(mine, 'clara', KIND.person)
  expect(isDeleted(getThing(mine, fresh))).toBe(false)
  // back at the cloud nothing of Anna is lost
  Y.applyUpdate(cloud, Y.encodeStateAsUpdate(mine, Y.encodeStateVector(cloud)))
  expect(propsOf(getThing(cloud, 'anna')).map(([, p]) => p.get('value'))).toEqual(['Anna', 'Becker', 'Anna'])
})

test('taking out: what one entered oneself, and everything where one moderates', () => {
  const doc = new Y.Doc()
  createArea(doc, 'anna', {}, MAIN)
  viewAs(doc, { user: 'anna' })
  setMember(doc, MAIN, 'max', 'write')
  const id = createThing(doc, 'anna', KIND.person, [{ key: 'givenName', value: 'Erika' }]), t = getThing(doc, id)!
  const given = propsOf(t, 'givenName')[0][0]

  viewAs(doc, { user: 'max' })
  const phone = addProp(doc, 'max', t, 'phone', { value: '+49 30 23125001' })
  // not what somebody else entered, and so not the whole either
  expect(() => removeProp(doc, 'max', t, given)).toThrow(NotYours)
  expect(() => softDeleteThing(doc, 'max', id)).toThrow(NotYours)
  expect(() => mergeThings(doc, 'max', [id, createThing(doc, 'max', KIND.person, [{ key: 'givenName', value: 'Erika' }])])).toThrow(NotYours)
  expect(isDeleted(t)).toBe(false)
  expect(propsOf(t, 'givenName')).toHaveLength(1)
  // their own entry, and an object that only they entered anything about
  removeProp(doc, 'max', t, phone)
  expect(propsOf(t, 'phone')).toHaveLength(0)
  const own = createThing(doc, 'max', KIND.person, [{ key: 'givenName', value: 'Sam' }])
  softDeleteThing(doc, 'max', own)
  expect(isDeleted(getThing(doc, own))).toBe(true)
  softDeleteThing(doc, 'max', own, false)
  expect(isDeleted(getThing(doc, own))).toBe(false)

  // who moderates takes out everything in the area
  viewAs(doc, { user: 'anna' })
  softDeleteThing(doc, 'anna', own)
  removeProp(doc, 'anna', t, given)
  expect(propsOf(t, 'givenName')).toHaveLength(0)
})

test('an area is called something in several languages, and has any colour', async () => {
  const doc = new Y.Doc()
  const id = createArea(doc, 'anna', { names: { 'de-DE': 'Stadtchor', 'en-GB': 'City Choir' }, lang: 'de-DE', color: '#AB12CD' })
  // the name that stands for it is the one everything else goes by; the others belong to the area, nowhere else
  expect(areaInfo(doc, id)).toMatchObject({ name: 'Stadtchor', names: { 'de-DE': 'Stadtchor', 'en-GB': 'City Choir' }, color: '#ab12cd' })
  expect(nameIn(areaInfo(doc, id))).toBe('Stadtchor')
  expect([...doc.store.clients.keys()].map((c) => scopeOfClient(doc, c))).toEqual([`${id}!`])
  viewAs(doc, { user: 'anna' })
  // a language more, the main one changed
  changeArea(doc, id, { names: { 'de-DE': 'Stadtchor Nord', 'en-GB': 'City Choir', 'fr-FR': 'Chorale' }, lang: 'en-GB' })
  expect(areaInfo(doc, id)).toMatchObject({ name: 'City Choir', names: { 'en-GB': 'City Choir', 'de-DE': 'Stadtchor Nord', 'fr-FR': 'Chorale' } })
  expect(Object.keys(areaInfo(doc, id).names)[0]).toBe('en-GB')
  // a new name alone: what it was called elsewhere said the old one
  changeArea(doc, id, { name: 'Chor' })
  expect(areaInfo(doc, id)).toMatchObject({ name: 'Chor', names: { 'en-GB': 'Chor' } })
  // nothing that is no colour
  changeArea(doc, id, { color: 'red' })
  expect(areaInfo(doc, id).color).toBe('#ab12cd')

  // over the API
  const c: Context = { doc, user: 'anna', library: {} as Library, may: () => true }
  const run = (name: string, input: unknown) => runAction(ACTIONS, c, name, input) as Promise<{ created: { id: string; name: string; names?: Record<string, string>; color: string }; changed: { name?: string; names?: Record<string, string>; color: string } }>
  const made = (await run('create_area', { name: 'Familie', names: [{ language: 'en-GB', text: 'Family' }], color: '#123456' })).created
  expect(made).toMatchObject({ name: 'Familie', names: { 'de-DE': 'Familie', 'en-GB': 'Family' }, color: '#123456' })
  expect((await run('change_area', { id: made.id, names: [{ language: 'it-IT', text: 'Famiglia' }] })).changed.names).toEqual({ 'de-DE': 'Familie', 'en-GB': 'Family', 'it-IT': 'Famiglia' })
  expect((await run('change_area', { id: made.id, color: '#00ff00' })).changed).toMatchObject({ names: { 'de-DE': 'Familie', 'en-GB': 'Family', 'it-IT': 'Famiglia' }, color: '#00ff00' })
  expect((await run('change_area', { id: made.id, name: 'Verwandte' })).changed).toEqual(expect.not.objectContaining({ names: expect.anything() }))
  await expect(run('change_area', { id: made.id, color: 'blue' })).rejects.toThrow()
})
