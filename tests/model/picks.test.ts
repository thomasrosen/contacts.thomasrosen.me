import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { propsOf, softDeleteThing } from '@/model/ops'
import { allPicked, contactsIn, entryPick, filePick, idOf, livePicks, restOf, sortPicks, toggled } from '@/model/picks'
import { addInvented, thing } from './book'

/* What is chosen: people, photos and single entries in one list (src/model/picks.ts). */

function book() {
  const doc = new Y.Doc(), { events } = addInvented(doc)
  return { doc, event: events.sommerfest, tel: entryPick('anna', idOf(propsOf(thing(doc, 'anna'), 'tel')[0][1])) }
}

test('one list holds people, files and entries, and says of each what it is', () => {
  const { doc, event, tel } = book(), picks = ['anna', filePick('foto'), tel, event, 'stadtchor']
  expect(sortPicks(picks)).toEqual({ things: ['anna', event, 'stadtchor'], files: ['foto'], entries: [{ thing: 'anna', prop: tel.split('/')[1] }] })
  // only these can be opened together
  expect(contactsIn(doc, picks)).toEqual(['anna', 'stadtchor'])
})

test('a stack is taken as a whole: added while something of it is missing, else taken out', () => {
  const stack = ['a', 'b', 'c'].map(filePick)
  const some = toggled(['anna', stack[1]], stack)
  expect(some).toEqual(['anna', stack[1], stack[0], stack[2]])
  expect(allPicked(some, stack)).toBe(true)
  expect(toggled(some, stack)).toEqual(['anna'])
  expect(allPicked(some, [])).toBe(false)
})

test('what was deleted meanwhile is chosen no longer', () => {
  const { doc, tel } = book(), picks = ['anna', 'clara', tel, filePick('foto'), filePick('weg'), entryPick('anna', 'nichts')]
  softDeleteThing(doc, 'anna', 'clara')
  expect(livePicks(doc, picks, (id) => id === 'weg')).toEqual(['anna', tel, filePick('foto')])
  softDeleteThing(doc, 'anna', 'anna')
  expect(livePicks(doc, picks, () => false)).toEqual([filePick('foto'), filePick('weg')])
})

test('the frame goes around what the list and the panel leave of a view', () => {
  const view = { l: 0, t: 0, r: 1200, b: 800 }
  expect(restOf(view, [{ l: 0, t: 0, r: 300, b: 800 }, { l: 900, t: 10, r: 1190, b: 790 }])).toEqual({ l: 300, t: 0, r: 900, b: 800 })
  expect(restOf(view, [{ l: 1300, t: 0, r: 1400, b: 800 }])).toEqual(view)
})
