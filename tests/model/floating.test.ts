import { expect, test } from 'vitest'
import { LABEL_H, rowAt, stopAt, stopsOf } from '../../src/lib/floating'
import { marksOf } from '../../src/lib/letterIndex'

test('In der Liste schwebt der Buchstabe, der zuletzt oben ankam, und wird kleiner, wenn der nächste kommt', () => {
  const { marks } = stopsOf([{ start: 0 }, { start: 54, mark: 'A' }, { start: 82 }, { start: 136, mark: 'B' }, { start: 164 }])
  expect(stopAt(marks, 0)).toBeUndefined()
  expect(stopAt(marks, 54)).toMatchObject({ stop: { text: 'A' }, size: 1 })
  expect(stopAt(marks, 136 - LABEL_H / 2)).toMatchObject({ stop: { text: 'A' }, size: 0.5 })
  expect(stopAt(marks, 136)).toMatchObject({ stop: { text: 'B' }, size: 1 })
  expect(stopAt(marks, 9999)).toMatchObject({ stop: { text: 'B' }, size: 1 })
})

test('Eine Überschrift schwebt, sobald sie oben ankommt, und macht der nächsten Platz', () => {
  const { heads, marks } = stopsOf([{ start: 0, head: 'Personen' }, { start: 28, mark: 'A' }, { start: 56 }, { start: 300, head: 'Orte' }, { start: 328, mark: 'A' }, { start: 356 }])
  expect(stopAt(heads, -5)).toBeUndefined()
  expect(stopAt(heads, 0)).toMatchObject({ stop: { text: 'Personen' }, size: 1 })
  // both shrink as the next heading comes, and the letter from before does not stay beside it
  expect([stopAt(heads, 300 - LABEL_H / 2)?.size, stopAt(marks, 300 - LABEL_H / 2)?.size]).toEqual([0.5, 0.5])
  expect([stopAt(heads, 300)?.stop.text, stopAt(marks, 300)]).toEqual(['Orte', undefined])
  expect([stopAt(heads, 328)?.stop.text, stopAt(marks, 328)?.stop.text]).toEqual(['Orte', 'A'])
})

test('Zwischen Kacheln wechselt nur, was schwebt, kleiner wird es erst vor einer Überschrift', () => {
  const { marks } = stopsOf([{ start: 0, under: 'Mai 2026' }, { start: 100, under: 'Mai 2026' }, { start: 200, under: 'April 2026' }, { start: 300, head: 'Orte' }])
  expect(marks.map((m) => m.text)).toEqual(['Mai 2026', 'April 2026'])
  expect(stopAt(marks, 199)).toMatchObject({ stop: { text: 'Mai 2026' }, size: 1 })
  expect(stopAt(marks, 300 - LABEL_H / 2)).toMatchObject({ stop: { text: 'April 2026' }, size: 0.5 })
})

test('Die Zeile oben stimmt auch, wenn der Browser die Stelle rundet', () => {
  expect([rowAt([0, 60, 88.4], -5), rowAt([0, 60, 88.4], 59.6), rowAt([0, 60, 88.4], 88)]).toEqual([-1, 1, 2])
})

test('Nach Datum oder Art sortiert steht überall eine Beschriftung, wo sie wechselt', () => {
  expect(marksOf(['Mai 2026', 'Mai 2026', 'April 2026'])).toEqual([{ label: 'Mai 2026', at: 0, wide: true }, { label: 'April 2026', at: 2, wide: true }])
})
