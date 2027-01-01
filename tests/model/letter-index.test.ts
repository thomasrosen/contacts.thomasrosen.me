import { expect, test } from 'vitest'
import { collator } from '../../src/model/alphabet'
import { letterAt, lettersOf, MARK_H, marksIn } from '../../src/lib/letterIndex'

test('Mit genug Platz steht jeder Buchstabe da und wird dort getroffen', () => {
  const marks = marksIn(27, 27 * MARK_H)
  expect(marks).toEqual([...Array(27).keys()])
  for (const i of marks) expect(letterAt((i! + 0.5) / 27, 27, 27)).toBe(i)
})

test('Mit wenig Platz stehen Punkte dazwischen, und trotzdem ist jeder Buchstabe zu treffen', () => {
  const marks = marksIn(27, 16 * MARK_H)
  expect(marks).toHaveLength(15)
  expect([marks[0], marks[1], marks.at(-1)]).toEqual([0, undefined, 26])
  marks.forEach((m, i) => m !== undefined && expect(letterAt((i + 0.5) / 15, 15, 27)).toBe(m))
  const hit = new Set(Array.from({ length: 1000 }, (_, y) => letterAt(y / 1000, 15, 27)))
  expect(hit.size).toBe(27)
})

test('Über und unter der Leiste gilt der erste und der letzte, ohne Platz gibt es keine', () => {
  expect(letterAt(-3, 27, 27)).toBe(0)
  expect(letterAt(4, 27, 27)).toBe(26)
  expect(marksIn(27, 30)).toEqual([])
})

test('Jeder Buchstabe steht einmal da, wo er zuerst kommt; Akzente zählen nicht, ohne Namen gibt es keinen', () => {
  expect(lettersOf(['@zoe', '3 Dinge', 'Ärzte', 'Apfel', 'ostern', 'Öl', 'Яблоко', undefined, ''])).toEqual([{ letter: '#', at: 0 }, { letter: 'A', at: 2 }, { letter: 'O', at: 4 }])
})

test('Zahlen und Zeichen stehen nach Z, was keinen Namen hat zuletzt; Ł und Ø bleiben Buchstaben', () => {
  const names = ['', '3 Dinge', 'Zoo', '@zoe', 'Łódź', 'Markt', 'Ørsted', 'Apfel', '11-line', 'Ärzte'].sort(collator.compare)
  expect(names).toEqual(['Apfel', 'Ärzte', 'Łódź', 'Markt', 'Ørsted', 'Zoo', '@zoe', '11-line', '3 Dinge', ''])
  expect(lettersOf(names).map((x) => x.letter)).toEqual(['A', 'L', 'M', 'O', 'Z', '#'])
})
