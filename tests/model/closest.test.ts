import { beforeEach, describe, expect, it } from 'vitest'
import type * as Y from 'yjs'
import { familyOrder, firstOf, firstOthers, tiesOf } from '@/model/closest'
import { addLink, createCategory, setDetail } from '@/model/ops'
import { addInvented, coupleCategory, ME, newBook, parent, person, thing } from './book'

let doc: Y.Doc, couple: string, friends: string
const connect = (a: string, b: string, category: string, details: { role?: string; start?: string; end?: string } = {}) => {
  const id = addLink(doc, ME, a, b, category)
  for (const key of ['role', 'start', 'end'] as const) if (details[key]) setDetail(doc, ME, thing(doc, id), key, details[key])
}
const noOrder = () => 0

beforeEach(async () => {
  doc = await newBook()
  addInvented(doc)
  couple = coupleCategory(doc)
  friends = createCategory(doc, ME, { label: 'ist befreundet mit', labelPast: 'war befreundet mit', fromKinds: ['person'], toKinds: ['person'] })
})

describe('Wen die Seite einer Person zuerst nennt', () => {
  it('trennt die Familie von allen anderen', () => {
    // Anna is Clara's parent already
    parent(doc, { parent: 'erika', child: 'anna' })
    connect('anna', 'max', couple)
    connect('anna', 'sam', couple, { end: '2015' })
    connect('anna', 'yuki', createCategory(doc, ME, { label: 'datet', labelPast: 'hat gedatet', type: 'couple', fromKinds: ['person'], toKinds: ['person'] }))
    connect('anna', 'nele', 'sibling')
    connect('anna', 'ada', friends)
    const { family, others } = tiesOf(doc, 'anna')
    expect(Object.fromEntries(family.map((t) => [t.other, t.kin]))).toEqual({ clara: 'child', erika: 'parent', max: 'partner', nele: 'sibling' })
    // an ex and a date are not family, like in the family tree
    expect(others.map((t) => t.other).sort()).toEqual(['ada', 'laura', 'sam', 'yuki'])
  })

  it('nennt in der Familie erst einen selbst, dann Paar, Eltern, Kinder und Geschwister', () => {
    parent(doc, { parent: 'erika', child: 'anna' })
    connect('anna', 'max', couple)
    connect('anna', 'nele', 'sibling')
    connect('anna', 'selma', 'sibling')
    const { family } = tiesOf(doc, 'anna')
    expect(familyOrder(family, 'selma', noOrder).map((t) => t.other)).toEqual(['selma', 'max', 'erika', 'clara', 'nele'])
    expect(firstOf(familyOrder(family, 'selma', noOrder), 3).map((t) => t.other)).toEqual(['selma', 'max', 'erika'])
    // nobody is left out alone
    expect(firstOf([1, 2, 3, 4], 3)).toEqual([1, 2, 3, 4])
  })

  it('nennt von den anderen einen selbst, beste und die neuesten und ältesten Freundschaften', () => {
    for (const [i, name] of ['Eins', 'Zwei', 'Drei', 'Vier', 'Fünf', 'Sechs'].entries()) {
      person(doc, `${name} Beispiel`)
      connect('anna', name.toLowerCase(), friends, i < 2 ? {} : { start: String(2000 + i) })
    }
    connect('anna', 'ada', friends, { start: '2024-03' })
    connect('anna', 'ömer', friends, { start: '1995' })
    connect('anna', 'selma', friends, { role: 'beste Freundin' })
    connect('anna', 'sam', friends, { start: '2025', end: '2026-01' })
    connect('anna', 'max', 'knows')
    const all = tiesOf(doc, 'anna').others.sort((a, b) => a.name.localeCompare(b.name))
    const first = firstOthers(doc, all, 'max')
    expect(first.map((x) => [x.tie.other, x.why])).toEqual([
      ['max', 'me'],
      ['selma', 'best'],
      // what is left over, in the order of the list
      ['drei', undefined],
      // Sam is newer, but that is over
      ['ada', 'newest'],
      ['sechs', 'newest'],
      ['ömer', 'oldest'],
    ])
  })

  it('zeigt alle, wenn es wenige sind', () => {
    connect('anna', 'ada', friends, { start: '2024' })
    connect('anna', 'max', 'knows')
    const all = tiesOf(doc, 'anna').others
    expect(firstOthers(doc, all, 'max').map((x) => [x.tie.other, x.why])).toEqual([['laura', undefined], ['ada', undefined], ['max', 'me']])
  })
})
