import { describe, expect, test } from 'vitest'
import type { Media } from '@/model/media'
import { inOrder, monthOfFile, monthsInOrder, monthTitle, spread } from '@/model/gridOrder'
import { heap, type Pile } from '@/model/piles'

/* How the grid is grouped and sorted (src/model/gridOrder.ts). */

const at = (day: string) => new Date(`${day}T12:00`).getTime()
const pile = (id: string, items: (string | Pile)[]): Pile => ({ id, from: 0, to: 0, cover: [], items })

describe('Raster', () => {
  test('sortiert auf und ab; was fehlt, steht immer hinten', () => {
    const list = [{ name: 'Öl' }, { name: '' }, { name: 'Apfel' }, { name: 'zwei' }], names = (desc: boolean) => inOrder(list, { by: 'name', desc }, (x) => x).map((x) => x.name)
    expect(names(false)).toEqual(['Apfel', 'Öl', 'zwei', ''])
    expect(names(true)).toEqual(['zwei', 'Öl', 'Apfel', ''])
    // numbers after Z, also the other way round; without a name the closest to today first
    const mixed = [{ name: '11-line' }, { name: '', away: 9 }, { name: 'Zoo' }, { name: '', away: 2 }, { name: 'Apfel' }]
    expect(inOrder(mixed, { by: 'name', desc: false }, (x) => x).map((x) => x.name || x.away)).toEqual(['Apfel', 'Zoo', '11-line', 2, 9])
    expect(inOrder(mixed, { by: 'name', desc: true }, (x) => x).map((x) => x.name || x.away)).toEqual(['Zoo', 'Apfel', '11-line', 2, 9])
    expect(inOrder([1, 2, 3], { by: 'date', desc: true }, (n) => ({ at: n === 2 ? undefined : n }))).toEqual([3, 1, 2])
    // as relevant as another: what is closer to today
    const much = { far: [2, 300], soon: [2, 3], best: [9, 900], none: [0, 1] } as Record<string, [number, number]>
    expect(inOrder(Object.keys(much), { by: 'relevant', desc: true }, (x) => ({ relevant: much[x][0], away: much[x][1] }))).toEqual(['best', 'soon', 'far', 'none'])
  })

  test('die neuesten Monate zuerst, ein Jahr allein nach seinen Monaten, ohne Datum zuletzt', () => {
    const keys = ['', '2024', '2024-02', '2025-01', '2024-11']
    expect(monthsInOrder(keys)).toEqual(['2025-01', '2024-11', '2024-02', '2024', ''])
    expect(monthsInOrder(keys, true)).toEqual(['2024', '2024-02', '2024-11', '2025-01', ''])
    expect(monthTitle('2024')).toBe('2024')
    expect(monthTitle('2024-02')).toContain('2024')
    const only = (value: string) => monthOfFile({ createdAt: at('2026-03-01'), props: { dates: [{ id: 'd', label: 'Aufgenommen', value }] } } as Media)
    expect([only('2019'), only('2019-07'), only('2019-07-03'), only('')]).toEqual(['2019', '2019-07', '2019-07', '2026-03'])
  })

  test('ein Stapel bleibt ganz und steht im Monat seines neuesten Fotos; Jahre und Monate lösen sich auf', () => {
    const list = [['a', '2025-03-02'], ['b', '2025-03-01'], ['c', '2025-02-28'], ['d', '2025-02-10'], ['e', '2025-02-09']].map(([id, day]) => ({ id, at: at(day) }))
    const out = spread(list, [pile('year:e', [pile('trip:c', ['a', 'b', 'c']), pile('day:e', ['d', 'e'])])], monthOfFile)
    expect([...out].map(([key, g]) => [key, g.list.map((m) => m.id)])).toEqual([['2025-03', ['a', 'b', 'c']], ['2025-02', ['d', 'e']]])
    const march = out.get('2025-03')!, { heaps } = heap(march.list, march.items, new Map(), true)
    expect(heaps.get('a')?.list.map((m) => m.id)).toEqual(['a', 'b', 'c'])
    // two of a day are no stack
    expect(out.get('2025-02')!.items).toEqual([])
  })
})
