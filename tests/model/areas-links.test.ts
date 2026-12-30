import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { ACTIONS, runAction, type Context, type Library } from '@/api'
import { createArea, setMember } from '@/model/areas/list'
import { viewAs } from '@/model/areas/rights'
import { intoArea, workIn } from '@/model/areas/route'
import { MAIN } from '@/model/areas/scope'
import { mayTakeOutThing } from '@/model/areas/takeOut'
import { EMPTY_FILTER } from '@/model/filter'
import { ensureDefaults } from '@/model/migrate'
import { addLink, addProp, addThingToArea, areasOf, areasOfEntry, areasOfName, categoryOf, createCategory, detailVal, fittingCategories, initials, isSeen, isShell, linkLabel, linksInto, linksOf, liveCategories, liveLinks, liveThings, mayThingLeaveArea, onlyIn, propsOf, setDetail, softDeleteThing, takeOutWithLinks, takeThingOutOfArea } from '@/model/ops'
import type { YProp } from '@/model/schema'
import { graphData } from '@/components/graphData'
import type { GraphView } from '@/components/graphView'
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

test('all connections of those put into an area go along, whether or not the other end is there', () => {
  const { doc, choir, known, dates } = book()
  expect(ids(linksInto(doc, ['selma'])(choir))).toEqual([known])
  expect(ids(linksInto(doc, ['selma', 'yuki'])(choir))).toEqual([known, dates].sort())
  // what is there already does not go again
  addThingToArea(doc, 'anna', thing(doc, dates), choir)
  expect(ids(linksInto(doc, ['yuki'])(choir))).toEqual([known])
  expect(linksInto(doc, ['laura'])(choir)).toEqual([])
})

test('a connection leads to an empty object for who is not in the areas of its other end', () => {
  const { doc, choir, known } = book()
  setDetail(doc, 'anna', thing(doc, known), 'role', 'Tandem')
  for (const id of ['selma', known]) addThingToArea(doc, 'anna', thing(doc, id), choir)
  const max = seenIn(doc, [choir], 'max'), yuki = thing(max, 'yuki')
  // all of the connection, nothing of who is at its other end
  expect(linksOf(max, 'selma', true).map((l) => [l.id, detailVal(l.t, 'role')])).toEqual([[known, 'Tandem']])
  expect([isShell(yuki), isSeen(yuki), propsOf(yuki), initials(yuki)]).toEqual([true, false, [], ''])
  // it is in no list, and nothing that compares or counts has to do with it
  expect(liveThings(max, 'person').map(([id]) => id)).toEqual(['selma'])
  expect([linksOf(max, 'selma'), liveLinks(max)]).toEqual([[], []])
  expect(mayTakeOutThing(yuki)).toBe(false)
  // the graph shows it without a word, tied to who is known
  const g = graphData(max, EMPTY_FILTER, { cats: {} } as GraphView, [choir])
  expect([g.nodeIds, g.label.name('yuki'), g.label.hint('yuki'), g.label.initials('yuki')]).toEqual([['selma', 'yuki'], '', '', ''])
  expect([[...g.pairs.keys()], g.frames!.of]).toEqual([['selma|yuki'], [[choir], []]])
  // nobody is shown who only belongs to somebody searched for
  expect(graphData(max, { ...EMPTY_FILTER, query: 'Selma' }, { cats: {} } as GraphView, [choir]).nodeIds).toEqual(['selma'])
  // who fills it again has somebody in their own area
  workIn(max, choir)
  addProp(max, 'max', yuki, 'givenName', { value: 'Yuki' })
  expect([isShell(yuki), areasOf(yuki), linksOf(max, 'selma').length]).toEqual([false, [choir], 1])
})

test('who was taken out of an area is empty for its people, also when they had them before', () => {
  const { doc, choir, known } = book()
  for (const id of ['selma', 'yuki', known]) addThingToArea(doc, 'anna', thing(doc, id), choir)
  const max = seenIn(doc, [choir], 'max'), before = Y.encodeStateVector(doc)
  expect(liveThings(max, 'person').length).toBe(2)
  takeOutWithLinks(doc, 'anna', ['yuki'], choir)
  // Selma is there: the connection stays with all it says
  expect(areasOf(thing(doc, known)).sort()).toEqual([choir, MAIN].sort())
  Y.applyUpdate(max, Y.encodeStateAsUpdate(doc, before))
  viewAs(max, { user: 'max' })
  for (const p of (thing(max, 'yuki').get('props') as Y.Map<YProp>).values()) expect(p.get('deletedAt')).toBeTruthy()
  expect([liveThings(max, 'person').map(([id]) => id), linksOf(max, 'selma', true).map((l) => l.id)]).toEqual([['selma'], [known]])
  // the other end leaves as well: then nothing of it is there any more
  takeOutWithLinks(doc, 'anna', ['selma'], choir)
  expect(areasOf(thing(doc, known))).toEqual([MAIN])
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

test('a connection leaves an area with the last of its ends there; one that is nowhere else stays', () => {
  const { doc, choir, known, dates } = book()
  for (const id of ['yuki', known, dates]) addThingToArea(doc, 'anna', thing(doc, id), choir)
  takeThingOutOfArea(doc, 'anna', thing(doc, dates), MAIN)
  takeOutWithLinks(doc, 'anna', ['yuki'], choir)
  expect([areasOf(thing(doc, 'yuki')), areasOf(thing(doc, known)), areasOf(thing(doc, dates))]).toEqual([[MAIN], [MAIN], [choir]])
})

test('over the API connections go along unless told otherwise, and only with a key that may change them', async () => {
  const { doc, choir, known } = book()
  org(doc, 'Stadtchor')
  const run = (input: object, may: Context['may'] = () => true, name = 'add_to_area') => runAction(ACTIONS, { doc, user: 'anna', may, library: {} as Library }, name, { area: choir, ...input }) as Promise<{ connections?: { id: string; says: string }[] }>
  expect((await run({ id: 'yuki', connections: false })).connections).toBeUndefined()
  expect((await run({ id: 'yuki' }, (p) => !p.startsWith('links.'))).connections).toBeUndefined()
  await expect(run({ id: 'yuki', connections: true }, (p) => p !== 'links.write')).rejects.toThrow(/links\.write/)
  expect(areasOf(thing(doc, known))).toEqual([MAIN])
  expect((await run({ id: 'selma' })).connections).toEqual([{ id: known, says: 'Selma Vogt kennt Yuki Tanaka' }])
  expect(areasOf(thing(doc, known)).sort()).toEqual([choir, MAIN].sort())
  await run({ id: 'yuki' }, undefined, 'take_out_of_area')
  expect(areasOf(thing(doc, known)).sort()).toEqual([choir, MAIN].sort())
  await run({ id: 'selma' }, undefined, 'take_out_of_area')
  expect(areasOf(thing(doc, known))).toEqual([MAIN])
})

test('several are taken out at once, each with its connections; whoever is nowhere else stays', () => {
  const { doc, choir, known, dates } = book()
  for (const id of ['selma', 'yuki', 'laura', known, dates]) addThingToArea(doc, 'anna', thing(doc, id), choir)
  takeThingOutOfArea(doc, 'anna', thing(doc, 'laura'), MAIN)
  takeOutWithLinks(doc, 'anna', ['selma', 'yuki', 'laura'], choir)
  expect(['selma', 'yuki', 'laura', known, dates].map((id) => areasOf(thing(doc, id)).sort())).toEqual([[MAIN], [MAIN], [choir], [MAIN], [MAIN, choir]])
  // nobody of them can leave: that is said, nothing is changed
  expect(() => takeOutWithLinks(doc, 'anna', ['laura'], choir)).toThrow(/take out/)
  expect(areasOf(thing(doc, 'laura'))).toEqual([choir])
})

test('what is entered in one area only stays there: neither gone nor shown to others', () => {
  const { doc, choir } = book(), selma = thing(doc, 'selma')
  addThingToArea(doc, 'anna', selma, choir)
  intoArea(doc, choir, () => addProp(doc, 'anna', selma, 'tel', { value: '+49 30 23125001' }))
  expect(onlyIn(selma, choir)).toEqual([propsOf(selma, 'tel')[0][0]])
  takeThingOutOfArea(doc, 'anna', selma, choir)
  expect([areasOfName(selma), areasOfEntry(selma, propsOf(selma, 'tel')[0][0])]).toEqual([[MAIN], [choir]])
  // its name is in one area only: then it can not leave
  expect([mayThingLeaveArea(selma, MAIN), mayThingLeaveArea(selma, choir)]).toEqual([false, false])
})
