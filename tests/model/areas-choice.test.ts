import { expect, test } from 'vitest'
import { clicked, tickOf, type Draft, type Item } from '@/model/areas/choice'
import { areasShown, areasToPick } from '@/model/areas/content'
import { createArea, setMember } from '@/model/areas/list'
import { viewAs } from '@/model/areas/rights'
import { MAIN } from '@/model/areas/scope'
import { addThingToArea, takeThingOutOfArea } from '@/model/ops'
import { newBook, person, seenIn, thing } from './book'

/* The ticks of the menu "Bereiche" (src/model/areas/choice.ts), and which areas stand in it (content.ts). */

const item = (areas: string[], more: Partial<Item> = {}): Item => ({ areas, mayTakeOut: () => true, ...more })
const AREAS = ['red', 'yellow', 'blue']
/** Clicks one after the other; gives how all areas stand after each. */
function clicks(items: Item[], ...at: string[]) {
  let drafts: Draft[] = []
  return at.map((area) => {
    drafts = clicked(items, drafts, area, AREAS) ?? drafts
    return AREAS.map((a) => tickOf(items, drafts, a)).join(' ')
  })
}

test('a click adds or takes out, the next one takes it back', () => {
  expect(clicks([item(['red'])], 'yellow', 'yellow')).toEqual(['all all none', 'all none none'])
  expect(clicks([item(['red', 'yellow'])], 'red', 'red')).toEqual(['none all none', 'all all none'])
})

test('nothing can be taken out of its last area; added to another one first, it can', () => {
  expect(clicked([item(['red'])], [], 'red', AREAS)).toBeUndefined()
  expect(clicks([item(['red'])], 'yellow', 'red')).toEqual(['all all none', 'none all none'])
  // then the new one is the last
  expect(clicks([item(['red'])], 'yellow', 'red', 'yellow')).toEqual(['all all none', 'none all none', 'none all none'])
})

test('where only some are in, they are all added, then all taken out, then it is as it was', () => {
  const two = [item(['red']), item(['red', 'yellow'])]
  expect(clicks(two, 'yellow', 'yellow', 'yellow')).toEqual(['all all none', 'all none none', 'all some none'])
  // the one that is nowhere else stays
  expect(clicks(two, 'red')).toEqual(['some some none'])
})

test('what somebody may not do can not be clicked', () => {
  expect(clicked([item(['red', 'yellow'], { mayTakeOut: (a) => a === 'red' })], [], 'yellow', AREAS)).toBeUndefined()
  expect(clicked([item(['red'], { mayAdd: false })], [], 'blue', AREAS)).toBeUndefined()
  // something of it is there, not its name
  expect(tickOf([item(['red'], { part: ['yellow'] })], [], 'yellow')).toBe('some')
  // not all of them are known: nobody can say that all are in
  expect(tickOf([item(['red'])], [], 'red', false)).toBe('some')
})

test('an area without anything in it is only there to choose, and only for who was put into it', async () => {
  const doc = await newBook()
  createArea(doc, 'anna', {}, MAIN)
  const choir = createArea(doc, 'anna', { name: 'Stadtchor' }, 'chor'), empty = createArea(doc, 'max', {}, 'own-max')
  setMember(doc, choir, 'max', 'write')
  viewAs(doc, { user: 'anna', admin: true })
  person(doc, 'Selma Vogt')
  const names = (list: { id: string }[]) => list.map((a) => a.id)
  expect([names(areasShown(doc)), names(areasToPick(doc))]).toEqual([[MAIN], [MAIN, choir]])
  addThingToArea(doc, 'anna', thing(doc, 'selma'), choir)
  expect(names(areasShown(doc))).toEqual([MAIN, choir])
  const max = seenIn(doc, [choir, empty], 'max')
  expect([names(areasShown(max)), names(areasToPick(max)).sort()]).toEqual([[choir], [choir, empty].sort()])
  takeThingOutOfArea(doc, 'anna', thing(doc, 'selma'), choir)
  expect(names(areasShown(doc))).toEqual([MAIN])
  // a photo is something, too
  expect(names(areasShown(doc, new Set([choir])))).toEqual([MAIN, choir])
})
