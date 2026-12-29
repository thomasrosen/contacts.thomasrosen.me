import { expect, test } from 'vitest'
import { EMPTY_FILTER } from '@/model/filter'
import { possible } from '@/model/filterChoices'
import { aboutThing, facetsIn, findIn } from '@/model/listFind'
import { setCore, softDeleteThing } from '@/model/ops'
import { ME, membership, newBook, org, parent, person } from './book'

async function book() {
  const doc = await newBook()
  for (const name of ['Anna Becker', 'Bela Becker', 'Cora Lind']) person(doc, name)
  org(doc, 'Mokka')
  org(doc, 'Tresen')
  return doc
}

test('Angeboten wird nur, was etwas übrig lässt und etwas weglässt', async () => {
  const doc = await book()
  parent(doc, { parent: 'anna', child: 'bela' })
  membership(doc, 'cora', 'mokka')
  let now = possible(doc, EMPTY_FILTER)
  expect([now.persons, now.orgs, now.core]).toEqual([3, 2, 0])
  expect([...now.links]).toEqual([['parent', 2], ['member-of', 2]])

  setCore(doc, 'anna', true)
  expect(possible(doc, EMPTY_FILTER).core).toBe(1)
  // only people are left: that they are people says nothing any more
  now = possible(doc, { ...EMPTY_FILTER, tokens: [{ k: 'kind', id: 'person' }] })
  expect([now.persons, now.orgs]).toEqual([0, 0])
  // a second kind of connection would add to it, the chosen one is not offered again
  expect([...possible(doc, { ...EMPTY_FILTER, categories: ['parent'] }).links.keys()]).toEqual(['member-of'])
  softDeleteThing(doc, ME, 'cora')
  expect(possible(doc, EMPTY_FILTER, { trash: true }).links.size).toBe(0)
})

test('In einer Liste: Wörter und was die Einträge gemeinsam haben, und danach nur noch, was es dort gibt', async () => {
  const doc = await book()
  const labels = ['x', 'y'].map((key) => ({ of: 'labels', key, label: key })), kinds = ['Kind', 'Freund'].map((key) => ({ of: 'links', key, label: key }))
  const list = [
    { ...aboutThing(doc, 'anna'), facets: [labels[0], kinds[0]] },
    { ...aboutThing(doc, 'bela'), facets: [labels[1], kinds[0]] },
    { ...aboutThing(doc, 'cora'), facets: [kinds[1]] },
  ]
  expect(findIn(list, 'beck', [])).toEqual([0, 1])
  expect(findIn(list, 'beck bela', [])).toEqual([1])
  // either of the same kind, and each kind
  expect(findIn(list, '', labels)).toEqual([0, 1])
  expect(findIn(list, '', [labels[0], kinds[1]])).toEqual([])
  expect(facetsIn(list, '', []).map((f) => [f.key, f.n])).toEqual([['x', 1], ['y', 1], ['Kind', 2], ['Freund', 1]])
  expect(facetsIn(list, 'cora', [])).toEqual([])
  expect(facetsIn(list, '', [kinds[0]]).map((f) => f.key)).toEqual(['x', 'y', 'Freund'])
})
