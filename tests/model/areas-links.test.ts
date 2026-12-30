import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { ACTIONS, runAction, type Context, type Library } from '@/api'
import { createArea, setMember } from '@/model/areas/list'
import { viewAs } from '@/model/areas/rights'
import { intoArea } from '@/model/areas/route'
import { MAIN } from '@/model/areas/scope'
import { ensureDefaults } from '@/model/migrate'
import { addLink, addProp, addThingToArea, areasOf, areasWithOwn, categoryOf, createCategory, fittingCategories, linkLabel, linksInto, linksOf, liveCategories, propsOf, softDeleteThing, takeOutOfArea, takeOutWithLinks, takeThingOutOfArea } from '@/model/ops'
import { org, person, seenIn, thing } from './book'

/* Connections and their categories in areas: what goes along, and what is seen of it (src/model/ops/links.ts, categories.ts). */

function book() {
  const doc = new Y.Doc()
  createArea(doc, 'anna', {}, MAIN)
  const choir = createArea(doc, 'anna', { name: 'Stadtchor' }, 'chor')
  viewAs(doc, { user: 'anna' })
  setMember(doc, choir, 'max', 'write')
  ensureDefaults(doc)
  for (const name of ['Selma Vogt', 'Yuki Tanaka', 'Laura Neumann']) person(doc, name)
  const secret = createCategory(doc, 'anna', { label: 'datet' })
  return { doc, choir, secret, known: addLink(doc, 'anna', 'selma', 'yuki', 'knows'), dates: addLink(doc, 'anna', 'yuki', 'laura', secret) }
}
const ids = (links: { id: string }[]) => links.map((l) => l.id).sort()

test('the connections among those put into an area go along, and those to who is there already', () => {
  const { doc, choir, known, dates } = book()
  // nobody is there yet: only between those that are chosen
  expect(ids(linksInto(doc, ['selma', 'yuki'])(choir))).toEqual([known])
  expect(linksInto(doc, ['selma'])(choir)).toEqual([])
  expect(ids(linksInto(doc, ['selma', 'yuki', 'laura'])(''))).toEqual([known, dates].sort())
  addThingToArea(doc, 'anna', thing(doc, 'yuki'), choir)
  expect(ids(linksInto(doc, ['laura'])(choir))).toEqual([dates])
  // what is there already does not go again
  addThingToArea(doc, 'anna', thing(doc, dates), choir)
  expect(linksInto(doc, ['laura'])(choir)).toEqual([])
})

test('who has a connection but not its category sees that there is one, not which; those of every address book are known to all', () => {
  const { doc, choir, secret, known, dates } = book()
  for (const id of ['selma', 'yuki', 'laura', known, dates]) addThingToArea(doc, 'anna', thing(doc, id), choir)
  const max = seenIn(doc, [choir], 'max'), says = (d: Y.Doc) => linksOf(d, 'yuki').map((l) => linkLabel(categoryOf(d, l.category), l).text).sort()
  expect(says(max)).toEqual(['ist verbunden mit', 'kennt'])
  expect(says(doc)).toEqual(['datet', 'kennt'])
  // the name is nowhere in what he has
  expect(JSON.stringify(max.toJSON())).not.toContain('datet')
  // he can choose from the usual ones, with everything they say, but not the one he does not know
  expect(liveCategories(max)).toEqual(liveCategories(doc).filter((c) => c.id !== secret))
  expect(categoryOf(max, 'parent')).toMatchObject({ directed: true, type: 'parent', reverse: { id: 'child' } })
  expect(fittingCategories(max, 'person', 'person')[0].id).toBe('knows')
  // in the area as well, he sees it
  addThingToArea(doc, 'anna', thing(doc, secret), choir)
  expect(says(seenIn(doc, [choir], 'max'))).toEqual(['datet', 'kennt'])
  // out of it again, he no longer does
  takeThingOutOfArea(doc, 'anna', thing(doc, secret), choir)
  expect(says(seenIn(doc, [choir], 'max'))).toEqual(['ist verbunden mit', 'kennt'])
  // a deleted one is gone for everybody, with its connections, as before
  softDeleteThing(doc, 'anna', secret)
  softDeleteThing(doc, 'anna', 'knows')
  for (const d of [doc, seenIn(doc, [choir], 'max')]) {
    expect(linksOf(d, 'yuki')).toEqual([])
    expect(liveCategories(d).some((c) => c.id === 'knows' || c.id === secret)).toBe(false)
  }
})

test('who leaves an area takes their connections there along; one that is nowhere else stays', () => {
  const { doc, choir, known, dates } = book()
  for (const id of ['yuki', 'laura', known, dates]) addThingToArea(doc, 'anna', thing(doc, id), choir)
  takeThingOutOfArea(doc, 'anna', thing(doc, dates), MAIN)
  takeOutWithLinks(doc, 'anna', ['yuki'], choir)
  expect([areasOf(thing(doc, 'yuki')), areasOf(thing(doc, known)), areasOf(thing(doc, dates))]).toEqual([[MAIN], [MAIN], [choir]])
})

test('over the API connections go along unless told otherwise, and only with a key that may change them', async () => {
  const { doc, choir, known } = book()
  org(doc, 'Stadtchor')
  const run = (input: object, may: Context['may'] = () => true, name = 'add_to_area') => runAction(ACTIONS, { doc, user: 'anna', may, library: {} as Library }, name, { area: choir, ...input }) as Promise<{ connections?: { id: string; says: string }[] }>
  expect((await run({ id: 'selma' })).connections).toBeUndefined()
  expect((await run({ id: 'yuki', connections: false })).connections).toBeUndefined()
  expect((await run({ id: 'yuki' }, (p) => !p.startsWith('links.'))).connections).toBeUndefined()
  await expect(run({ id: 'yuki', connections: true }, (p) => p !== 'links.write')).rejects.toThrow(/links\.write/)
  expect(areasOf(thing(doc, known))).toEqual([MAIN])
  expect((await run({ id: 'yuki' })).connections).toEqual([{ id: known, says: 'Selma Vogt kennt Yuki Tanaka' }])
  expect(areasOf(thing(doc, known)).sort()).toEqual([choir, MAIN].sort())
  await run({ id: 'yuki' }, undefined, 'take_out_of_area')
  expect(areasOf(thing(doc, known))).toEqual([MAIN])
})

test('several are taken out at once, each with its connections; whoever is nowhere else stays', () => {
  const { doc, choir, known, dates } = book()
  for (const id of ['selma', 'yuki', 'laura', known, dates]) addThingToArea(doc, 'anna', thing(doc, id), choir)
  takeThingOutOfArea(doc, 'anna', thing(doc, 'laura'), MAIN)
  takeOutWithLinks(doc, 'anna', ['selma', 'yuki', 'laura'], choir)
  expect(['selma', 'yuki', 'laura', known, dates].map((id) => areasOf(thing(doc, id)))).toEqual([[MAIN], [MAIN], [choir], [MAIN], [MAIN]])
  // nobody of them can leave: that is said, nothing is changed
  expect(() => takeOutWithLinks(doc, 'anna', ['laura'], choir)).toThrow(/take out/)
  expect(areasOf(thing(doc, 'laura'))).toEqual([choir])
})

test('an area knows whether it has something of somebody that is in no other one', () => {
  const { doc, choir } = book(), selma = thing(doc, 'selma')
  addThingToArea(doc, 'anna', selma, choir)
  expect(areasWithOwn(selma)).toEqual([])
  intoArea(doc, choir, () => addProp(doc, 'anna', selma, 'tel', { value: '+49 30 23125001' }))
  takeOutOfArea(doc, 'anna', selma, propsOf(selma, 'tel')[0][0], MAIN)
  expect(areasWithOwn(selma)).toEqual([choir])
})
