import { describe, expect, test } from 'vitest'
import type { Media, MediaCreate, MediaProps } from '@/model/media'
import type { Piles } from '@/model/mediaFar'
import { findPile, flat, heap, pilesOf, type GuidePhotos, type Pile, type Span, type Taken } from '@/model/piles'
import { memoryLibrary } from './library'

/* Stacks in stacks (src/model/piles.ts): what lies together follows from events, guides, time and place. */

const at = (s: string) => new Date(s).getTime()
const HOME: [number, number] = [13.4, 52.5], AWAY: [number, number] = [121.5, 25.03]
/** `n` photos, `minutes` apart. */
const row = (name: string, start: string, n: number, minutes = 5, spot: [number, number] | undefined = HOME): Taken[] => Array.from({ length: n }, (_, i) => ({ id: `${name}${i}`, at: at(start) + i * minutes * 60_000, day: true, spot }))
const make = (photos: Taken[], { series = [], events = [], guides = [] }: { series?: string[][]; events?: Span[]; guides?: GuidePhotos[] } = {}) => pilesOf({ photos, series, events, guides, better: (a, b) => (a < b ? -1 : 1) })
/** "day:a0(3)", what lies in it behind it */
const say = (items: (string | Pile)[]): string[] => items.flatMap((x) => (typeof x === 'string' ? [] : [`${x.id}(${flat([x]).length})`, ...say(x.items).map((s) => `> ${s}`)]))
const span = (id: string, from: string, to: string, more: Partial<Span> = {}): Span => ({ id, from: at(from), to: at(to), ...more })

describe('Stapel in Stapeln', () => {
  test('ein Tag ist ein Stapel, auch über Mitternacht; zwei Fotos sind keiner', () => {
    const items = make([...row('a', '2025-05-03T21:00', 5, 60), ...row('b', '2025-05-06T10:00', 2)])
    expect(say(items)).toEqual(['day:a0(5)'])
    expect(items.slice(0, 2)).toEqual(['b1', 'b0'])
  })

  test('an einem Tag mit vielen Fotos liegt zusammen, was am Stück entstand', () => {
    expect(say(make([...row('a', '2025-05-03T10:00', 8), ...row('b', '2025-05-03T13:00', 8), ...row('c', '2025-05-03T16:00', 1)]))).toEqual(['day:a0(17)', '> part:b0(8)', '> part:a0(8)'])
  })

  test('fast gleiche Fotos zählen als eines und werden nie getrennt', () => {
    const photos = [...row('a', '2025-05-03T10:00', 3), { id: 'copy', at: at('2026-02-01T10:00'), day: true }]
    expect(say(make(photos, { series: [['a0', 'a1']] }))).toEqual([])
    // the copy was only saved later
    const [day] = make(photos, { series: [['copy', 'a2']] }) as Pile[]
    expect(day.id).toBe('day:a0')
    expect(flat([day])[0]).toBe('a2')
    expect(day.to).toBe(at('2025-05-03T10:10'))
  })

  test('mehrere Tage weit weg sind eine Reise mit Tagen darin', () => {
    const home = Array.from({ length: 12 }, (_, i) => row(`h${i}-`, `2025-0${1 + (i % 6)}-0${1 + (i % 9)}T10:00`, 1)).flat()
    const trip = ['04-10', '04-11', '04-12'].flatMap((d, i) => row(`t${i}-`, `2025-${d}T12:00`, 4, 30, AWAY))
    // nobody knows where it was taken, but it was in between
    const between = [{ id: 'x', at: at('2025-04-11T20:00'), day: true }]
    expect(say(make([...home, ...trip, ...between]))).toEqual(['trip:t0-0(13)', '> day:t2-0(4)', '> day:t1-0(4)', '> day:t0-0(4)'])
  })

  test('ein Ereignis ist ein Stapel, sein Teil liegt darin, das kürzere geht vor', () => {
    const photos = [...row('a', '2025-05-03T10:00', 4), ...row('b', '2025-05-03T20:00', 4), ...row('c', '2025-05-04T10:00', 4)]
    const events = [span('wochenende', '2025-05-03T00:00', '2025-05-05T05:00'), span('feier', '2025-05-03T19:00', '2025-05-04T02:00', { above: 'wochenende' })]
    expect(say(make(photos, { events }))).toEqual(['event:wochenende(12)', '> day:c0(4)', '> event:feier(4)', '> day:a0(4)'])
    // without being said a part of it
    expect(say(make(photos, { events: [events[0], { ...events[1], above: undefined }] }))[2]).toBe('> event:feier(4)')
    // two parts of each other
    expect(say(make(photos, { events: [{ ...events[0], above: 'feier' }, events[1]] })).length).toBeGreaterThan(1)
  })

  test('ein Foto von woanders gehört nicht zum Ereignis, ein verknüpftes immer', () => {
    const photos = [...row('a', '2025-05-03T20:00', 3), ...row('b', '2025-05-03T20:00', 1, 5, AWAY), ...row('c', '2025-08-03T20:00', 1)]
    const events = [span('feier', '2025-05-03T19:00', '2025-05-04T02:00', { area: { center: HOME, km: 5, box: [0, 0, 0, 0] }, ids: ['c0'] })]
    expect(flat([findPile(make(photos, { events }), 'event:feier')!]).sort()).toEqual(['a0', 'a1', 'a2', 'c0'])
  })

  test('die Fotos eines Rezepts liegen zusammen, wann auch immer sie entstanden', () => {
    const photos = [...row('a', '2025-05-03T10:00', 5), ...row('b', '2025-09-03T10:00', 1)]
    expect(say(make(photos, { guides: [{ id: 'brot', name: 'Brot', ids: ['a0', 'b0', 'gone'] }] }))).toEqual(['doc:brot(2)', 'day:a1(4)'])
  })

  test('was gezeigt wird: Stapel an der Stelle ihres neuesten Fotos, keiner um alles herum', () => {
    const photos = [...row('a', '2025-05-03T10:00', 4), ...row('b', '2025-05-06T10:00', 1), ...row('c', '2025-05-09T10:00', 4)], items = make(photos)
    const list = photos.toReversed().map(({ id }) => ({ id })), none = new Map<string, string[]>()
    const all = heap(list, items, none)
    expect(all.list.map((m) => m.id)).toEqual(['c0', 'b0', 'a0'])
    expect(all.heaps.get('a0')!.list.map((m) => m.id)).toEqual(['a3', 'a2', 'a1', 'a0'])
    // the front one is not shown, or too few are left
    expect(heap(list.filter((m) => m.id !== 'a0'), items, none).list.map((m) => m.id)).toEqual(['c0', 'b0', 'a1'])
    expect(heap(list.filter((m) => !['a0', 'a1'].includes(m.id)), items, none).list.map((m) => m.id)).toEqual(['c0', 'b0', 'a3', 'a2'])
    expect(heap(list.filter((m) => m.id.startsWith('a')), items, none).heaps.size).toBe(0)
  })

  test('ein Stapel wird auch gefunden, wenn ein älteres Foto dazukam', () => {
    const photos = row('a', '2025-05-03T10:00', 4), before = row('0', '2025-05-03T09:00', 1)
    expect(findPile(make([...before, ...photos]), 'day:a0')!.id).toBe('day:00')
  })

  test('200.000 Fotos in unter zwei Sekunden', () => {
    const photos = Array.from({ length: 200_000 }, (_, i): Taken => ({ id: `p${i}`, at: at('2010-01-01') + i * 2_500_000 + (i % 7) * 60_000, day: true, spot: i % 900 < 60 ? AWAY : HOME }))
    const start = performance.now(), items = make(photos)
    expect(performance.now() - start).toBeLessThan(2000)
    expect(flat(items)).toHaveLength(200_000)
  })
})

test('der Server gibt sie, Rezepte erkennt er am Label', async () => {
  const { ask } = memoryLibrary()
  const add = async (id: string, props: MediaProps, more: Partial<MediaCreate> = {}) => ((await (await ask('POST', `/media/${id}`, JSON.stringify({ by: 'me', at: 1000, name: `${id}.jpg`, mime: 'image/jpeg', size: 4, hash: id.padEnd(64, '0'), w: 40, h: 30, links: [], props, ...more } satisfies MediaCreate))).json()) as { entry: Media }).entry
  const taken = (value: string): MediaProps => ({ dates: [{ id: 'd', label: 'Aufgenommen', value }] })
  for (const n of ['0', '1', '2', '3']) await add(`ph0tosa${n}`, taken(`2025-05-03T10:0${n}`))
  await add('ph0tosb0', taken('2025-09-03T10:00'))
  // only the year is known: that is no day
  for (const n of ['0', '1', '2']) await add(`ph0tosy${n}`, taken('1987'))
  await add('ph0tosd0', { title: 'Brot', written: true, labels: ['org-category-recipe'] }, { name: 'Brot.md', mime: 'text/markdown', text: 'So sieht es aus: @{ph0tosb0}\n\nQuelle: @{ph0tosa0}\n' })
  // a text like any other
  await add('ph0tosd1', { title: 'Zettel', written: true }, { name: 'Zettel.md', mime: 'text/markdown', text: '@{ph0tosa2} und @{ph0tosa3}' })
  const piles = async (q: object = {}) => (await (await ask('POST', '/media/find/piles', JSON.stringify({ events: [], front: [], ...q }))).json()) as Piles
  const first = await piles()
  expect(say(first.items!)).toEqual(['doc:ph0tosd0(2)', 'day:ph0tosa1(3)'])
  expect((first.items![0] as Pile).name).toBe('Brot')
  expect(await piles({ known: first.of })).toEqual({ of: first.of })
  expect(say((await piles({ events: [span('feier', '2025-05-03T09:00', '2025-05-03T12:00')] })).items!)).toContain('event:feier(3)')
})
