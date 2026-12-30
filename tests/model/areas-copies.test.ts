import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { ACTIONS, runAction, type Context, type Library } from '@/api'
import { createArea, setMember } from '@/model/areas/list'
import { viewAs } from '@/model/areas/rights'
import { areaOfEntry, intoAreas, scopeOfClient, workIn, workingAreas } from '@/model/areas/route'
import { MAIN } from '@/model/areas/scope'
import { NotYours } from '@/model/areas/takeOut'
import { addLink, addProp, addThingToArea, addToArea, areasForNew, areasOf, areasOfEntry, createThing, getThing, meanAreas, mayLeaveArea, mayThingLeaveArea, propById, propsOf, propValue, removeProp, setProp, takeOutOfArea, takeThingOutOfArea } from '@/model/ops'
import { addSource, sourcesOf } from '@/model/sources'
import { KIND } from '@/model/schema'
import { person, thing } from './book'

/* An entry in several areas (src/model/areas/copies.ts): stored once in each, shown and changed as one. */

/** What a device has that is only in these areas: the shells, and what is in them. */
function seenIn(from: Y.Doc, areas: string[], user: string) {
  const doc = new Y.Doc(), wanted = new Set(['*', ...areas.flatMap((a) => [a, `${a}!`])])
  const skip = new Map([...from.store.clients.keys()].map((c) => [c, wanted.has(scopeOfClient(from, c) ?? '') ? 0 : Y.getState(from.store, c)]))
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(from, Y.encodeStateVector(skip)))
  viewAs(doc, { user })
  return doc
}
/** Brings what one device wrote to another. */
const send = (from: Y.Doc, to: Y.Doc) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)))
const values = (doc: Y.Doc, id: string, key: string) => propsOf(thing(doc, id), key).map(([, p]) => propValue(p))

function book() {
  const doc = new Y.Doc()
  createArea(doc, 'anna', {}, MAIN)
  const choir = createArea(doc, 'anna', { name: 'Stadtchor' }, 'chor')
  viewAs(doc, { user: 'anna' })
  setMember(doc, choir, 'max', 'write')
  person(doc, 'Selma Vogt')
  const tel = addProp(doc, 'anna', thing(doc, 'selma'), 'tel', { value: '+49 30 23125001', label: 'Privat' })
  return { doc, choir, tel, selma: thing(doc, 'selma') }
}

test('an entry in two areas is one entry with two areas, and whoever is in one of them has it', () => {
  const { doc, choir, tel, selma } = book()
  expect(areasOfEntry(selma, tel)).toEqual([MAIN])
  const copy = addToArea(doc, 'anna', selma, tel, choir)!
  expect(copy).not.toBe(tel)
  expect(areaOfEntry(propById(selma, copy)!)).toBe(choir)
  // a second time changes nothing
  expect(addToArea(doc, 'anna', selma, tel, choir)).toBe(copy)
  expect(propsOf(selma, 'tel').map(([id]) => id)).toEqual([tel])
  expect(areasOfEntry(selma, tel).sort()).toEqual([choir, MAIN].sort())
  expect(areasOfEntry(selma, copy).sort()).toEqual([choir, MAIN].sort())
  // Max is only in the choir: he has the number, but not her name
  const max = seenIn(doc, [choir], 'max')
  expect(values(max, 'selma', 'tel')).toEqual(['+49 30 23125001'])
  expect(values(max, 'selma', 'givenName')).toEqual([])
  expect(areasOfEntry(thing(max, 'selma'), copy)).toEqual([choir])
})

test('a change by who sees both goes to both, a change by who sees one makes two of it', () => {
  const { doc, choir, tel, selma } = book()
  const copy = addToArea(doc, 'anna', selma, tel, choir)!
  setProp(doc, 'anna', selma, tel, 'value', '+49 30 23125002')
  setProp(doc, 'anna', selma, copy, 'label', 'Arbeit')
  expect(propsOf(selma, 'tel')).toHaveLength(1)
  for (const id of [tel, copy]) expect([propValue(propById(selma, id)!), propById(selma, id)!.get('label')]).toEqual(['+49 30 23125002', 'Arbeit'])
  const max = seenIn(doc, [choir], 'max')
  expect(values(max, 'selma', 'tel')).toEqual(['+49 30 23125002'])
  // Max changes what he has
  setProp(max, 'max', thing(max, 'selma'), copy, 'value', '+49 89 99998001')
  send(max, doc)
  expect(values(doc, 'selma', 'tel').sort()).toEqual(['+49 30 23125002', '+49 89 99998001'])
  expect(areasOfEntry(selma, tel)).toEqual([MAIN])
  expect(areasOfEntry(selma, copy)).toEqual([choir])
  // and what Anna now changes in the one stays out of the other
  setProp(doc, 'anna', selma, tel, 'value', '+49 30 23125003')
  expect(propValue(propById(selma, copy)!)).toBe('+49 89 99998001')
  // until both say the same again
  setProp(doc, 'anna', selma, copy, 'value', '+49 30 23125003')
  expect(propsOf(selma, 'tel')).toHaveLength(1)
})

test('what is new goes into every area the object is in, a connection into those of both ends', () => {
  const { doc, choir, selma } = book()
  for (const [id] of propsOf(selma, 'givenName')) addToArea(doc, 'anna', selma, id, choir)
  expect(areasOf(selma).sort()).toEqual([choir, MAIN].sort())
  const mail = addProp(doc, 'anna', selma, 'email', { value: 'selma@example.org' })
  expect(areasOfEntry(selma, mail).sort()).toEqual([choir, MAIN].sort())
  expect(propsOf(selma, 'email')).toHaveLength(1)
  // Yuki is only in the choir, Laura only in the address book
  workIn(doc, choir)
  person(doc, 'Yuki Tanaka')
  workIn(doc, MAIN)
  person(doc, 'Laura Neumann')
  expect(areasOf(thing(doc, 'yuki'))).toEqual([choir])
  const link = getThing(doc, addLink(doc, 'anna', 'yuki', 'laura', 'knows'))!
  expect(areasOf(link).sort()).toEqual([choir, MAIN].sort())
  expect(propsOf(link, 'from').map(([, p]) => propValue(p))).toEqual(['yuki'])
  // who may not write in one of them enters it only where they may
  const max = seenIn(doc, [choir], 'max')
  const his = addProp(max, 'max', thing(max, 'selma'), 'note', { value: 'Singt Alt', text: true })
  expect(areasOfEntry(thing(max, 'selma'), his)).toEqual([choir])
})

test('taking out of one area leaves the others, and the last one is deleting', () => {
  const { doc, choir, tel, selma } = book()
  const copy = addToArea(doc, 'anna', selma, tel, choir)!
  expect(mayLeaveArea(selma, tel, choir)).toBe(true)
  // Max writes in the choir, but did not enter it
  const max = seenIn(doc, [choir], 'max')
  expect(mayLeaveArea(thing(max, 'selma'), copy, choir)).toBe(false)
  expect(() => removeProp(max, 'max', thing(max, 'selma'), copy)).toThrow(NotYours)
  takeOutOfArea(doc, 'anna', selma, tel, choir)
  expect(areasOfEntry(selma, tel)).toEqual([MAIN])
  expect(propsOf(selma, 'tel').map(([id]) => id)).toEqual([tel])
  // out of the only area it is in: nothing happens, that is what deleting is for
  expect(mayLeaveArea(selma, tel, MAIN)).toBe(false)
  takeOutOfArea(doc, 'anna', selma, tel, MAIN)
  expect(propsOf(selma, 'tel')).toHaveLength(1)
  // deleting takes it out everywhere
  addToArea(doc, 'anna', selma, tel, choir)
  removeProp(doc, 'anna', selma, tel)
  expect(propsOf(selma, 'tel')).toHaveLength(0)
  expect([...(selma.get('props') as Y.Map<Y.Map<unknown>>).values()].filter((p) => p.get('key') === 'tel' && !p.get('deletedAt'))).toHaveLength(0)
})

test('what is written into an entry directly reaches its copies, but not one that says something else', () => {
  const { doc, choir, tel, selma } = book()
  const copy = addToArea(doc, 'anna', selma, tel, choir)!
  addSource(doc, 'anna', propById(selma, tel)!, { text: 'Am Telefon erzählt' })
  expect(sourcesOf(propById(selma, copy)!).map((s) => s.text)).toEqual(['Am Telefon erzählt'])
  expect(propsOf(selma, 'tel')).toHaveLength(1)
  // a text that is typed into
  const note = addProp(doc, 'anna', selma, 'note', { value: 'Singt Alt', text: true })
  const other = addToArea(doc, 'anna', selma, note, choir)!
  ;(propById(selma, note)!.get('value') as Y.Text).insert(9, ' im Stadtchor')
  expect(propValue(propById(selma, other)!)).toBe('Singt Alt im Stadtchor')
  ;(propById(selma, other)!.get('value') as Y.Text).delete(0, 6)
  expect(propValue(propById(selma, note)!)).toBe('Alt im Stadtchor')
  // Max wrote something else into his meanwhile: it is another entry now, and stays what it is
  const max = seenIn(doc, [choir], 'max')
  setProp(max, 'max', thing(max, 'selma'), copy, 'value', '+49 89 99998001')
  send(max, doc)
  propById(selma, tel)!.set('comment', 'nur abends')
  expect(propById(selma, copy)!.get('comment')).toBeUndefined()
  expect(propValue(propById(selma, copy)!)).toBe('+49 89 99998001')
})

test('a whole object goes into a further area and out of it again', () => {
  const { doc, choir, selma } = book()
  expect(mayThingLeaveArea(selma, MAIN)).toBe(false)
  addThingToArea(doc, 'anna', selma, choir)
  expect(areasOf(selma).sort()).toEqual([choir, MAIN].sort())
  expect(propsOf(selma).map(([, p]) => p.get('key'))).toEqual(['givenName', 'familyName', 'tel'])
  const max = seenIn(doc, [choir], 'max')
  expect(values(max, 'selma', 'familyName')).toEqual(['Vogt'])
  // what is only in the choir goes with it
  workIn(doc, choir)
  const only = addProp(doc, 'anna', selma, 'note', { value: 'Singt Alt', text: true })
  takeOutOfArea(doc, 'anna', selma, only, MAIN)
  expect(mayThingLeaveArea(selma, choir)).toBe(true)
  takeThingOutOfArea(doc, 'anna', selma, choir)
  expect(areasOf(selma)).toEqual([MAIN])
  expect(propsOf(selma).map(([, p]) => p.get('key'))).toEqual(['givenName', 'familyName', 'tel'])
})

test('over the API: the areas of an entry, into a further one and out again, never what is not theirs', async () => {
  const { doc, choir, tel } = book()
  const as = (who: Y.Doc, user: string) => {
    const c: Context = { doc: who, user, library: {} as Library, may: () => true }
    return (name: string, input: unknown) => runAction(ACTIONS, c, name, input) as Promise<{ areas: string[]; changed: { areas: string[]; fields: { id: string; areas: string[] }[] } }>
  }
  const anna = as(doc, 'anna')
  expect((await anna('get_areas_of', { id: 'selma' })).areas).toEqual([MAIN])
  const one = await anna('add_to_area', { id: 'selma', area: choir, field: tel })
  expect(one.changed.fields.map((f) => f.areas.length)).toEqual([1, 1, 2])
  const all = await anna('add_to_area', { id: 'selma', area: choir })
  expect(all.changed.fields.every((f) => f.areas.length === 2)).toBe(true)
  // Max writes in the choir: he adds what is his, but takes out nothing of Anna's
  const max = seenIn(doc, [choir], 'max'), his = as(max, 'max')
  // he has the number under the id it has in the choir, and for him it is in no other area
  await expect(his('take_out_of_area', { id: 'selma', area: choir, field: tel })).rejects.toThrow(/no field/)
  const mine = (await his('get_areas_of', { id: 'selma' })).changed
  expect(mine).toBeUndefined()
  const fields = ((await his('get_areas_of', { id: 'selma' })) as unknown as { fields: { id: string; key: string }[] }).fields
  await expect(his('take_out_of_area', { id: 'selma', area: choir, field: fields.find((f) => f.key === 'tel')!.id })).rejects.toThrow(/no other area/)
  await expect(his('add_to_area', { id: 'selma', area: MAIN })).rejects.toThrow(/No area/)
  const back = await anna('take_out_of_area', { id: 'selma', area: choir })
  expect(back.changed.areas).toEqual([MAIN])
  await expect(anna('take_out_of_area', { id: 'selma', area: MAIN })).rejects.toThrow(/no other area/)
})

test('working in several areas: what is new is one entry in each of them', () => {
  const { doc, choir } = book()
  workIn(doc, [MAIN, choir])
  expect(workingAreas(doc)).toEqual([MAIN, choir])
  person(doc, 'Yuki Tanaka')
  expect(areasOf(thing(doc, 'yuki')).sort()).toEqual([choir, MAIN].sort())
  expect(values(doc, 'yuki', 'givenName')).toEqual(['Yuki'])
  // an area that is not theirs to write in is left out
  const max = seenIn(doc, [choir], 'max')
  workIn(max, [MAIN, choir])
  expect(workingAreas(max)).toEqual([choir])
  workIn(doc, undefined)
  expect(workingAreas(doc)).toEqual([MAIN])
})

test('something made empty for certain areas gets its first entries there, and that can still be changed', () => {
  const { doc, choir } = book()
  const family = createArea(doc, 'anna', { name: 'Familie' }, 'familie')
  const id = intoAreas(doc, [choir], () => createThing(doc, 'anna', KIND.person)), t = thing(doc, id)
  expect(areasOf(t)).toEqual([])
  expect(areasForNew(t)).toEqual([choir])
  // chosen at its sign before anything is typed
  meanAreas(t, [choir, family])
  addProp(doc, 'anna', t, 'givenName', { value: 'Nele' })
  expect(areasOf(t).sort()).toEqual([choir, family].sort())
  expect(values(doc, id, 'givenName')).toEqual(['Nele'])
  // once it is somewhere, what is new follows where it is
  meanAreas(t, [MAIN])
  expect(areasForNew(t).sort()).toEqual([choir, family].sort())
})

test('a new connection goes where it is said, else where its two ends are', () => {
  const { doc, choir } = book()
  workIn(doc, choir)
  person(doc, 'Yuki Tanaka')
  const said = getThing(doc, intoAreas(doc, [choir], () => addLink(doc, 'anna', 'yuki', 'selma', 'knows')))!
  expect(areasOf(said)).toEqual([choir])
  const usual = getThing(doc, addLink(doc, 'anna', 'selma', 'yuki', 'knows'))!
  expect(areasOf(usual).sort()).toEqual([choir, MAIN].sort())
})
