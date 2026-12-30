import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { createArea, setMember } from '@/model/areas/list'
import { viewAs } from '@/model/areas/rights'
import { intoArea } from '@/model/areas/route'
import { MAIN } from '@/model/areas/scope'
import { ACTIONS, runAction, type Library } from '@/api'
import { changeKind, whyNoChange } from '@/model/changeKind'
import { eventOf } from '@/model/events'
import { addLink, addProp, addToArea, areasOfEntry, createThing, displayName, getThing, linksOf, UNSET_CATEGORY, liveThings, propsOf, propValue, val } from '@/model/ops'
import { addressesAt, addressesByOrg, createPlace, linkedPlace, linkTo, linkToOrg, livePlaces, orgOf, placeInfo, placeTitle, setPlaceName, placeAddress, whereIs } from '@/model/places'
import { KIND } from '@/model/schema'
import { topicNames } from '@/model/topics'

const ME = 'ada'
const book = () => {
  const doc = new Y.Doc()
  createArea(doc, ME, {}, MAIN)
  return doc
}
const HOUSE = { street: 'Hauptstraße', houseNumber: '5a', postalCode: '50667', locality: 'Köln', country: 'Deutschland' }

test('an organisation becomes a place and back: nothing is lost, the name and what is there go along', () => {
  const doc = book()
  const cafe = createThing(doc, ME, KIND.org, [{ key: 'name', value: 'Café Mokka' }, { key: 'tel', value: '+49 30 23125001' }, { key: 'adr', extra: { ...HOUSE, geo: '50.93750,6.96030' } }, { key: 'orgCategory', value: 'org-category-cafes' }])
  const anna = createThing(doc, ME, KIND.person, [{ key: 'givenName', value: 'Anna' }])
  addLink(doc, ME, anna, cafe, UNSET_CATEGORY)
  const { value, ...extra } = linkToOrg(doc, cafe)
  addProp(doc, ME, getThing(doc, anna)!, 'adr', { value, label: 'Visited', extra })
  const t = getThing(doc, cafe)!, before = propsOf(t).length, visit = () => propsOf(getThing(doc, anna), 'adr')[0][1]
  // nobody has an entry less or an address elsewhere
  expect([orgOf(doc, visit()), linksOf(doc, anna).length]).toEqual([cafe, 1])

  changeKind(doc, ME, cafe, KIND.place)
  expect(liveThings(doc, KIND.org)).toEqual([])
  const p = placeInfo(doc, cafe)
  expect([displayName(t), placeTitle(p), p.parts.locality, p.geo]).toEqual(['Café Mokka', 'Café Mokka', 'Köln', [6.9603, 50.9375]])
  expect([orgOf(doc, visit()), linkedPlace(doc, visit())?.id, linksOf(doc, anna)]).toEqual([undefined, cafe, []])
  expect(addressesAt(doc, p).map((e) => e.id)).toEqual([anna])
  setPlaceName(doc, ME, t, placeAddress(t)![0], 'Café Mokka am Markt')

  changeKind(doc, ME, cafe, KIND.org)
  expect([displayName(t), val(t, 'tel'), propsOf(t).length]).toEqual(['Café Mokka am Markt', '+49 30 23125001', before])
  expect([orgOf(doc, visit()), linksOf(doc, anna).length, livePlaces(doc)]).toEqual([cafe, 1, []])
})

test('a place becomes an organisation: who has it as an address is there now, where it is stays', () => {
  const doc = book(), id = createPlace(doc, ME, { name: 'Alte Post', parts: HOUSE, geo: [6.96, 50.94] })
  const ben = createThing(doc, ME, KIND.person, [{ key: 'givenName', value: 'Ben' }])
  const { value, ...extra } = linkTo(placeInfo(doc, id))
  addProp(doc, ME, getThing(doc, ben)!, 'adr', { value, extra })
  changeKind(doc, ME, id, KIND.org)
  const adr = propsOf(getThing(doc, ben), 'adr')[0][1]
  expect([displayName(getThing(doc, id)), orgOf(doc, adr), whereIs(doc, adr).geo]).toEqual(['Alte Post', id, [6.96, 50.94]])
  expect(addressesByOrg(doc).get(id)?.map((e) => e.id)).toEqual([ben])
  changeKind(doc, ME, id, KIND.place)
  expect([placeTitle(placeInfo(doc, id)), whereIs(doc, adr).place?.id]).toEqual(['Alte Post', id])
})

test('through every type and back: called the same everywhere, and each has its own fields again', () => {
  const doc = book(), id = createThing(doc, ME, KIND.person, [{ key: 'givenName', value: 'Anna' }, { key: 'additionalName', value: 'Maria' }, { key: 'familyName', value: 'Becker' }]), t = getThing(doc, id)!
  const named = () => displayName(t)
  for (const kind of [KIND.org, KIND.event, KIND.place, KIND.topic]) {
    changeKind(doc, ME, id, kind)
    expect([kind, named()]).toEqual([kind, 'Anna Maria Becker'])
    if (kind === KIND.event) expect(eventOf(id, t).title).toBe('Anna Maria Becker')
    if (kind === KIND.topic) expect(topicNames(t)).toEqual(['Anna Maria Becker'])
  }
  changeKind(doc, ME, id, KIND.person)
  // the title of an event is no job of a person
  expect([val(t, 'additionalName'), val(t, 'title'), named()]).toEqual(['Maria', '', 'Anna Maria Becker'])
  changeKind(doc, ME, id, KIND.org)
  setPlaceName(doc, ME, t, '', 'Becker und Töchter')
  changeKind(doc, ME, id, KIND.person)
  expect([val(t, 'givenName'), val(t, 'additionalName'), named()]).toEqual(['Becker', '', 'Becker und Töchter'])
})

test('the name goes only where it was known, and only who may write changes a type', () => {
  const doc = book()
  createArea(doc, ME, { name: 'Chor' }, 'chor')
  setMember(doc, 'chor', 'max', 'write')
  setMember(doc, MAIN, 'max', 'read')
  const id = intoArea(doc, 'chor', () => createThing(doc, ME, KIND.topic, [{ key: 'label', value: 'Oliven' }])), t = getThing(doc, id)!
  addToArea(doc, ME, t, addProp(doc, ME, t, 'note', { value: 'grün', text: true }), MAIN)
  viewAs(doc, { user: 'max' })
  changeKind(doc, 'max', id, KIND.org)
  expect(propsOf(t, 'name').map(([x, p]) => [propValue(p), areasOfEntry(t, x)])).toEqual([['Oliven', ['chor']]])
  viewAs(doc, { user: 'clara' })
  expect(() => changeKind(doc, 'clara', id, KIND.place)).toThrow('not change it')
  viewAs(doc, undefined)
  // who has an account stays a person, and a town is there because addresses lie in it
  const max = createThing(doc, ME, KIND.person, [{ key: 'givenName', value: 'Max' }], 'max'), town = createThing(doc, ME, KIND.place, [{ key: 'adr', extra: { locality: 'Köln' } }, { key: 'part', value: 'locality' }])
  expect([max, town].map((x) => whyNoChange(getThing(doc, x)))).toEqual(['account', 'part'])
})

test('the API says why something can not be another type, and asks for the right to both', async () => {
  const doc = book(), id = createThing(doc, ME, KIND.org, [{ key: 'name', value: 'Café Mokka' }])
  const as = (may: (p: string) => boolean = () => true) => ({ doc, user: ME, library: { all: () => [] } as unknown as Library, may })
  const run = (type: string, may?: (p: string) => boolean, x = id) => runAction(ACTIONS, as(may), 'change_type', { id: x, type })
  await expect(run('place', (p) => !p.startsWith('places.'))).rejects.toThrow('places.write')
  await expect(run('fact')).rejects.toThrow()
  const town = createThing(doc, ME, KIND.place, [{ key: 'adr', extra: { locality: 'Köln' } }, { key: 'part', value: 'locality' }])
  await expect(run('org', undefined, town)).rejects.toThrow('stays a place')
  expect(await run('place')).toMatchObject({ id, kind: 'place', name: 'Café Mokka' })
})
