import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { createArea, setMember } from '@/model/areas/list'
import { viewAs } from '@/model/areas/rights'
import { intoArea, intoAreas } from '@/model/areas/route'
import { MAIN } from '@/model/areas/scope'
import { createEvent } from '@/model/events'
import { createFact, newDraft } from '@/model/facts'
import { areasOf, createThing, getThing, nextTo } from '@/model/ops'
import { KIND } from '@/model/schema'
import { person } from './book'

/* What is made new out of the page of somebody or something goes where they are (`nextTo`, src/model/ops/things.ts). */

function book() {
  const doc = new Y.Doc()
  createArea(doc, 'anna', {}, MAIN)
  const family = createArea(doc, 'anna', { name: 'Familie' }, 'fam'), choir = createArea(doc, 'anna', { name: 'Stadtchor' }, 'chor')
  viewAs(doc, { user: 'anna' })
  person(doc, 'Laura Müller')
  intoArea(doc, family, () => person(doc, 'Clara Becker'))
  intoAreas(doc, [family, choir], () => person(doc, 'Selma Vogt'))
  return { doc, family, choir }
}
const areas = (doc: Y.Doc, id: string) => areasOf(getThing(doc, id)).sort()

test('an event and a fact made on somebody\'s page lie in the areas they are in, not where new things go otherwise', () => {
  const { doc, family, choir } = book()
  expect(areas(doc, createEvent(doc, 'anna'))).toEqual([MAIN])
  expect(areas(doc, createEvent(doc, 'anna', { id: 'clara', role: 'guest' }))).toEqual([family])
  expect(areas(doc, createEvent(doc, 'anna', { id: 'selma', role: 'guest' }))).toEqual([choir, family].sort())
  expect(areas(doc, createFact(doc, 'anna', { draft: newDraft('mag Marmelade', ['clara']) }))).toEqual([family])
})

test('somebody new made out of another page goes where that page is; what was said wins, and so does what is there already', () => {
  const { doc, family, choir } = book()
  const make = () => createThing(doc, 'anna', KIND.org, [{ key: 'name', value: 'Bäckerei Beispiel' }])
  expect(areas(doc, nextTo(doc, ['clara'], make))).toEqual([family])
  expect(areas(doc, nextTo(doc, ['clara', 'laura'], make))).toEqual([family, MAIN].sort())
  // nothing there, or nobody: as always
  expect(areas(doc, nextTo(doc, [undefined, 'nobody'], make))).toEqual([MAIN])
  // somebody chose the areas: those
  expect(areas(doc, intoAreas(doc, [choir], () => nextTo(doc, ['clara'], make)))).toEqual([choir])
})

test('only where whoever makes it may write: reading an area puts nothing there', () => {
  const { doc, family, choir } = book()
  setMember(doc, family, 'max', 'read')
  setMember(doc, choir, 'max', 'write')
  viewAs(doc, { user: 'max' })
  expect(areas(doc, createEvent(doc, 'max', { id: 'selma', role: 'guest' }))).toEqual([choir])
})
