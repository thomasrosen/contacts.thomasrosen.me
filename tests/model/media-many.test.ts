import { expect, test } from 'vitest'
import { EMPTY_FILTER } from '@/model/filter'
import type { Media } from '@/model/media'
import { before, joined } from '@/model/mediaMany'
import { idsOf } from '@/model/ops'
import { getRoots } from '@/model/schema'
import { newBook, person } from './book'

/* Photos of which only a part is in memory (src/model/mediaMany.ts). */

const photo = (id: string, at: number) => ({ id, createdAt: at, props: {}, links: [], name: 'a.jpg', mime: 'image/jpeg' }) as unknown as Media

test('what is in memory counts, the rest comes from the database, together in order', () => {
  const rows = [{ id: 'a', at: 50 }, { id: 'b', at: 40 }, { id: 'c', at: 30 }, { id: 'd', at: 20 }]
  // b is in memory but was thrown away, c got another date, x is new
  const here = [photo('x', 60), photo('c', 10)], known = new Set(['x', 'b', 'c'])
  expect(joined(rows, here, (id) => known.has(id)).map((m) => m.id)).toEqual(['x', 'a', 'd', 'c'])
})

test('the database never sorts out what the filter would leave', async () => {
  const doc = await newBook(), anna = person(doc, 'Anna'), old = person(doc, 'Anna B.', 'annab1')
  getRoots(doc).things.get(old)!.set('mergedInto', anna)
  expect(idsOf(doc, anna)).toEqual([anna, old])
  const find = (tokens: Parameters<typeof before>[1]['tokens']) => before(doc, { ...EMPTY_FILTER, tokens })
  expect(find([{ k: 'thing', id: anna, role: 'on' }])).toEqual({ tags: [[`on:${anna}`, `on:${old}`]] })
  expect(find([{ k: 'thing', id: anna }]).tags![0]).toContain(`by:${old}`)
  // what only the filter understands is left to it
  expect(find([{ k: 'text', id: 'Strand' }])).toEqual({})
  const { box } = find([{ k: 'area', id: '13.40000,52.50000,1000' }])
  expect(box![0]).toBeLessThan(13.4 - 0.0147)
  expect(box![3]).toBeGreaterThan(52.5 + 0.0089)
})
