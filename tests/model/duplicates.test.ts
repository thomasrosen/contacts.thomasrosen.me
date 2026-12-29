import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { duplicates, keepApart, SURE_PAIR } from '../../src/model/duplicates'
import { addProp, createThing, getThing, mergeThings } from '../../src/model/ops'
import { KIND } from '../../src/model/schema'
import { ME } from './book'

const add = (d: Y.Doc, given: string, family: string, more: [key: string, value: string, label?: string][] = []) => {
  const id = createThing(d, ME, KIND.person, [{ key: 'givenName', value: given }, { key: 'familyName', value: family }])
  for (const [key, value, label] of more) addProp(d, ME, getThing(d, id)!, key, { value, label })
  return id
}
const found = (d: Y.Doc) => duplicates(d).found

test('Gleicher Name und gleiche Angaben sind ziemlich sicher dieselbe Person, auch drei', () => {
  const d = new Y.Doc()
  const all = [add(d, 'Anna', 'Becker', [['tel', '+49 170 1234567'], ['email', 'anna@example.org']]), add(d, 'Anna', 'Becker', [['tel', '0170 1234567']]), add(d, 'Anna', 'Becker', [['email', 'Anna@example.org'], ['tel', '0170/1234567']])]
  add(d, 'Ben', 'Wolf', [['tel', '030 555555']])
  const [one, ...rest] = found(d)
  expect(rest).toEqual([])
  expect([...one.ids].sort()).toEqual([...all].sort())
  expect(one.score).toBeGreaterThanOrEqual(SURE_PAIR)
  mergeThings(d, ME, one.ids)
  expect(found(d)).toEqual([])
})

test('Nur der Name: zum Überprüfen, wahrscheinlicher, wenn in einem fast nichts steht', () => {
  const d = new Y.Doc()
  add(d, 'Anna', 'Becker', [['tel', '0170 1234567'], ['email', 'a@example.org'], ['date', '1990-05-03', 'Geburtstag'], ['note', 'x']])
  add(d, 'Anna', 'Becker')
  const [{ score }] = found(d)
  expect(score).toBeCloseTo(0.8)
  const e = new Y.Doc()
  for (const n of [1, 2]) add(e, 'Anna', 'Becker', [['tel', `0170 123456${n}`], ['email', `a${n}@example.org`], ['note', 'x']])
  expect(found(e)[0].score).toBeLessThan(0.7)
})

test('Familien, andere Geburtstage und nur gleiche Vornamen sind keine Duplikate', () => {
  const d = new Y.Doc()
  add(d, 'Anna', 'Becker', [['tel', '030 1234567']])
  add(d, 'Ben', 'Becker', [['tel', '030 1234567']])
  add(d, 'Cem', '', [])
  add(d, 'Cem', '', [])
  add(d, 'Dora', 'Lind', [['date', '1950-01-01', 'Geburtstag']])
  add(d, 'Dora', 'Lind', [['date', '1980-01-01', 'Geburtstag']])
  expect(found(d)).toEqual([])
})

test('„Kein Duplikat“ gilt, auch nach dem Zusammenführen, bis man es zurücknimmt', () => {
  const d = new Y.Doc(), a = add(d, 'Anna', 'Becker'), b = add(d, 'Anna', 'Becker'), c = add(d, 'Anna', 'Becker')
  expect(found(d)[0].ids).toHaveLength(3)
  keepApart(d, [a, c])
  keepApart(d, [b, c])
  expect(found(d).map((x) => [...x.ids].sort())).toEqual([[a, b].sort()])
  mergeThings(d, ME, [a, b])
  expect(found(d)).toEqual([])
  const left = duplicates(d).apart
  expect(left).toHaveLength(1)
  keepApart(d, left[0].ids, false)
  expect(found(d)).toHaveLength(1)
})

test('Schnell genug für viele Tausend', () => {
  const d = new Y.Doc()
  d.transact(() => {
    for (let i = 0; i < 4000; i++) add(d, `Vor${i % 300}`, `Nach${i}`, [['tel', `0170 ${1_000_000 + i}`]])
  })
  const from = performance.now()
  expect(found(d)).toEqual([])
  expect(performance.now() - from).toBeLessThan(3000)
})
