import { expect, test } from 'vitest'
import { sentTogether } from '@/model/sentTogether'

const waiting = (ids: string, failed = '') => new Map([...ids].map((id) => [id, failed.includes(id)]))

test('Was zusammen hochgeladen wird, bleibt zusammen, bis das Letzte da ist', () => {
  const all = sentTogether([], waiting('abc'), false)
  expect(all).toEqual(['a', 'b', 'c'])
  // dieselbe Liste, damit niemand neu zeichnet
  expect(sentTogether(all, waiting('bc'), false)).toBe(all)
  expect(sentTogether(all, waiting('cd'), false)).toEqual(['a', 'b', 'c', 'd'])
  expect(sentTogether(all, waiting(''), false)).toEqual([])
})

test('Zwischen zwei Dateien, die noch gelesen werden, fällt nichts auseinander', () => {
  expect(sentTogether(['a'], waiting(''), true)).toEqual(['a'])
})

test('Was hängen bleibt, hält die anderen nicht fest', () => {
  const all = ['a', 'b', 'c']
  expect(sentTogether(all, waiting('bc', 'b'), false)).toBe(all)
  expect(sentTogether(all, waiting('b', 'b'), false)).toEqual(['b'])
})
