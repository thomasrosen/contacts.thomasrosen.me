import { expect, test } from 'vitest'
import { SLIM, SPOT, type Counts, type Find, type Found, type More } from '@/model/mediaFar'
import type { MediaCreate, MediaProps } from '@/model/media'
import { memoryLibrary } from './library'

/*
 * Finding photos in the database instead of having all of them in memory (src/server/mediaFind.ts).
 */

const id = (n: number) => `photo${String(n).padStart(3, '0')}`
async function book() {
  const { ask, library, all } = memoryLibrary()
  const add = (n: number, props: MediaProps, things: string[] = [], name = `IMG_${n}.jpg`, mime = 'image/jpeg') =>
    ask('POST', `/media/${id(n)}`, JSON.stringify({ by: 'me', at: 1000 + n, name, mime, size: 1, hash: `h${n}`, w: 40, h: 30, props, links: things.map((thing, i) => ({ id: `l${n}x${i}`, thing })) } satisfies MediaCreate))
  const taken = (value: string) => ({ dates: [{ id: 'd', label: 'Aufgenommen', value }] })
  await add(1, { ...taken('2019-07-01T10:00'), geo: '52.5,13.4', title: 'Strandkörbe' }, ['anna'])
  await add(2, { ...taken('2020-07-01T10:00'), geo: '48.1,11.5', edits: { turn: 90 } as never }, ['anna', 'ben'])
  await add(3, { ...taken('2021-07-01T10:00'), labels: ['org-category-nature'], madeBy: ['ben'] })
  await add(4, {}, ['anna'], 'Vertrag.pdf', 'application/pdf')
  await add(5, { ...taken('2021-07-02') }, ['anna'])
  await ask('PATCH', `/media/${id(5)}`, JSON.stringify({ by: 'me', deleted: true }))
  const post = async <T,>(path: string, q: Find) => (await (await ask('POST', path, JSON.stringify(q))).json()) as T
  return { ask, library, all, add, taken, find: (q: Find) => post<Found>('/media/find', q), more: (q: Find) => post<More>('/media/find/more', q), slim: (q: Find) => post<(string | number)[]>('/media/find/slim', q), counts: async (of: string, q?: Find) => (await (await ask(q ? 'POST' : 'GET', `/media/find/counts?of=${of}`, q && JSON.stringify(q))).json()) as Counts }
}
const ids = (f: Found) => f.entries.map((m) => m.id)

test('photos are found by who is on them, when, where and by their words, the newest first', async () => {
  const { find } = await book()
  expect(ids(await find({}))).toEqual([id(3), id(2), id(1)])
  expect(ids(await find({ tags: [['on:anna']] }))).toEqual([id(2), id(1)])
  expect(ids(await find({ tags: [['on:anna', 'by:ben']] }))).toEqual([id(3), id(2), id(1)])
  expect(ids(await find({ tags: [['on:anna'], ['on:ben']] }))).toEqual([id(2)])
  expect(ids(await find({ without: ['on:anna'] }))).toEqual([id(3)])
  expect(ids(await find({ box: [13, 52, 14, 53] }))).toEqual([id(1)])
  expect(ids(await find({ words: ['strandk'] }))).toEqual([id(1)])
  expect(ids(await find({ from: new Date(2020, 0, 1).getTime(), to: new Date(2020, 11, 31).getTime() }))).toEqual([id(2)])
  expect(ids(await find({ trash: true }))).toEqual([id(5)])
  expect(ids(await find({ ids: [id(1), id(4)] }))).toEqual([id(1)])
})

test('what else a grid sorts and groups them by: name, when added, labels', async () => {
  const { more } = await book(), { rows, labels } = await more({ trash: false })
  expect(rows.map(([of, name, created]) => [of, name, created]).sort()).toEqual([[id(1), 'Strandkörbe', 1001], [id(2), 'IMG_2.jpg', 1002], [id(3), 'IMG_3.jpg', 1003]])
  expect(labels).toContainEqual(['org-category-nature', [id(3)], [id(3)]])
  expect((await more({ trash: true })).rows.map(([of]) => of)).toEqual([id(5)])
})

test('they come in parts, with how many there are', async () => {
  const { find } = await book(), first = await find({ limit: 2, count: true })
  expect(ids(first)).toEqual([id(3), id(2)])
  expect(first.total).toBe(3)
  const second = await find({ limit: 2, before: first.next })
  expect(ids(second)).toEqual([id(1)])
  expect(second.next).toBeUndefined()
})

test('photos that are still asked who made them are found until somebody answers', async () => {
  const { ask, add, find } = await book(), asked = async () => ids(await find({ tags: [['ask:maker']] }))
  await add(7, { maybeBy: ['ben'] })
  await add(8, { maybeBy: ['ben'] })
  expect(await asked()).toEqual([id(8), id(7)])
  await ask('PATCH', `/media/${id(7)}`, JSON.stringify({ by: 'me', props: { madeBy: ['ben'] } }))
  await ask('PATCH', `/media/${id(8)}`, JSON.stringify({ by: 'me', props: { maybeBy: null } }))
  expect(await asked()).toEqual([])
  expect(ids(await find({ tags: [['by:ben']] }))).toEqual([id(3), id(7)])
})

test('a change is found at once, and what is gone no longer', async () => {
  const { ask, library, find, counts, add } = await book()
  expect((await counts('on:')).map(([who, n, newest]) => [who, n, newest])).toEqual([['anna', 2, id(2)], ['ben', 1, id(2)]])
  await ask('PATCH', `/media/${id(2)}`, JSON.stringify({ by: 'me', links: [{ id: 'l2x0', gone: true }] }))
  expect(ids(await find({ tags: [['on:anna']] }))).toEqual([id(1)])
  await add(6, {}, ['anna'])
  expect(await counts('on:')).toEqual([['anna', 2, id(1)], ['ben', 1, id(2)]])
  library.forget(id(5))
  expect(ids(await find({ trash: true }))).toEqual([])
  expect(await counts('label:')).toContainEqual(['org-category-nature', 1, id(3)])
})

test('documents are always there, a grid only gets what it needs, and years are known', async () => {
  const { ask, slim } = await book()
  expect(((await (await ask('GET', '/media/find/rest')).json()) as Found).entries.map((m) => m.id)).toEqual([id(4)])
  const list = await slim({})
  expect(list).toHaveLength(3 * SLIM)
  expect(list.slice(0, SLIM)).toEqual([id(3), new Date(2021, 6, 1, 10).getTime(), 40, 30, 0])
  expect(await (await ask('GET', '/media/find/years')).json()).toEqual([2019, 2020, 2021])
})

test('a server nobody asks has none of these tables', async () => {
  const { all, ask, find } = await book(), tables = () => all(`SELECT name FROM sqlite_master WHERE name LIKE 'find_%' AND type = 'table'`)
  await ask('GET', '/media?since=0')
  expect(await (await ask('GET', '/media/many')).json()).toEqual({ entries: 5, until: 6, ids: 10 })
  expect(tables()).toEqual([])
  await find({})
  expect(tables()).toHaveLength(5)
})

test('who is on photos together, by which nickname, where and how many spots have no name is counted over all of them', async () => {
  const { ask, add, taken, counts, find, slim } = await book()
  await add(7, { ...taken('2022-07-01T10:00'), geo: '48.1,11.5', faces: [{ x: 10, y: 10, r: 5 }, { x: 50, y: 50, r: 5 }] as never }, ['anna', 'ben'])
  await ask('PATCH', `/media/${id(7)}`, JSON.stringify({ by: 'me', links: [{ id: 'l7x1', thing: 'ben', as: 'nick' }] }))
  expect(await counts('on:', { tags: [['on:anna']] })).toEqual([['anna', 3, id(7)], ['ben', 2, id(7)]])
  expect(await counts('as:', { tags: [['on:ben']] })).toEqual([['ben/nick', 1, id(7)]])
  expect(await find({ tags: [['unnamed']], count: true })).toMatchObject({ total: 1, unnamed: 2 })
  const list = await slim({ spots: true, tags: [['on:ben']] })
  expect(list).toHaveLength(2 * (SLIM + SPOT))
  expect(list.slice(SLIM, SLIM + SPOT)).toEqual([2, 11.5, 48.1])
})
